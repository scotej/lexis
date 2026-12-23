/**
 * The typing test view.
 *
 * Self-installing, the way the statistics view is: it adds its own sidebar link,
 * its own section, and its own stylesheet, so the feature is one import in
 * main.js rather than a hundred lines of markup nobody else needs.
 *
 * The logic it needs is all in the core — the engine, the corpus, the filters,
 * the record book, the prefetch queue. What lives here is the part that has to
 * touch a DOM: painting one word per keystroke instead of the whole passage,
 * keeping a caret on the right character, and making sure the keyboard belongs
 * to the test while a test is running and to the rest of lexis when it isn't.
 */

import { aiQuotes, normalizeModel } from "./core/ai.js";
import { createPrefetcher } from "./core/prefetch.js";
import {
  attribution,
  bankWordsIn,
  createBankMatcher,
  createQuotePool,
  filterQuotes,
  loadCorpus,
  quoteLength,
} from "./core/quotes.js";
import { createRun } from "./core/typing.js";
import {
  bankWordTotals,
  emptyRecords,
  normalizeRecords,
  recordResult,
  summarize,
} from "./core/typing-records.js";
import {
  DEFAULT_TYPING_SETTINGS,
  SETTINGS_ITEMS,
  SETTINGS_SCHEMA,
  TIME_PRESETS,
  WORD_PRESETS,
  describeTest,
  engineSettings,
  normalizeTypingSettings,
  settingApplies,
  testKey,
} from "./core/typing-settings.js";
import { TIMED_CHUNK, generateWords } from "./core/word-runs.js";
import { menuButton } from "./dropdown.js";
import { describe, placeCursor, point, redraw, refreshHelp, say, sentence, setSwitch, showCommands } from "./menu.js";

/* ---- small helpers, in the house style ---- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text) {
  const node = el("button", className, text);
  node.type = "button";
  return node;
}

const plural = (count, noun) => `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

/** A message from a provider, as a sentence of ours. */
function fullStop(text) {
  const value = sentence(String(text ?? "").trim());
  return /[.!?…]$/.test(value) ? value : `${value}.`;
}

/** Marks the open one of a few tabs or filters. */
function markCurrent(node, on) {
  if (on) node.setAttribute("aria-current", "true");
  else node.removeAttribute("aria-current");
}

/** A number over its name, for what can be read but not changed. */
function fact(value, name) {
  const node = el("div", "fact");
  node.append(el("dd", null, value), el("dt", null, name));
  return node;
}

/**
 * getElementById, remembered.
 *
 * The chrome below is built once and then lives for the life of the page, but
 * the hot paths ask for it by name — the caret, the words, the scroller, four
 * or five lookups per keystroke. Holding the node costs one liveness check
 * instead of a document-wide search, and the check is what keeps this honest
 * if the view is ever rebuilt.
 */
const nodes = new Map();

function $(id) {
  const held = nodes.get(id);
  if (held?.isConnected) return held;
  const found = document.getElementById(id);
  if (found) nodes.set(id, found);
  else nodes.delete(id);
  return found;
}

const SETTINGS_KEY = "lexis-typing-settings";
const RECORDS_KEY = "lexis-typing-records";

/**
 * Preferences and personal bests stay on the device.
 *
 * They are not bank data: a speed is a fact about a keyboard as much as about
 * a typist, and a caret style chosen on a desktop has no business travelling
 * to a school laptop. Nothing here is sensitive, so unlike the bank it is
 * stored as it stands — but it is also never synced, never uploaded, and
 * never sent to a model.
 */
function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* a full or blocked storage costs a preference, not the feature */
  }
}

/* ---- state ---- */

let context = null; // { app, getAiSettings, aiReady }
let settings = { ...DEFAULT_TYPING_SETTINGS };
let records = emptyRecords();

let corpus = null;
let corpusError = null;
let pool = createQuotePool([]);
let matchCount = null; // how many passages the current filters allow

let run = null;
let scored = false; // has this run's result been filed in the record book
let current = null; // the passage being typed: { text, title, author, origin, bankWords }
let repeatOf = null; // a passage held back so "repeat" can serve it again

let wordNodes = [];
let ticker = null;
let lineOffset = 0;
let installed = false;
let active = false; // is this the view on screen
let byPointer = false; // was the last thing somebody used a mouse or a finger
let waiting = false; // does the typist have nothing to type yet, and nothing else to do

let bankSignature = null; // what rebuildPool last filtered against
let aiQueue = null;
let aiQueueKey = "";
let aiState = { ready: 0, size: 0, filling: false, error: null, retryingAt: 0 };
const recentAiOpenings = [];

/* ---- installation ---- */

export function installTypingView() {
  if (installed) return;
  installed = true;

  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "typing.css";
  style.dataset.lexisTyping = "";
  document.head.append(style);

  // Beside review rather than beside essay: bank, today, review and type are
  // the four ways of practising, and statistics reports on all of them.
  const link = el("button", "px-nav");
  link.type = "button";
  link.dataset.view = "typing";
  const icon = el("img");
  icon.src = "icons/typing.svg";
  icon.alt = "";
  link.append(icon, el("span", null, "Type"));
  const links = document.querySelector(".sidebar-nav");
  links.insertBefore(
    link,
    links.querySelector('[data-view="stats"]') ?? links.querySelector('[data-view="essay"]')
  );

  const view = el("section", "view");
  view.id = "view-typing";
  view.setAttribute("aria-labelledby", "tt-title");
  view.append(buildInput(), buildTestPage(), buildSettingsPage());
  const anchor = $("view-stats") ?? $("view-essay");
  anchor.parentNode.insertBefore(view, anchor);
}

/**
 * The input the keyboard actually talks to.
 *
 * A real focused input rather than a document-level key listener, for three
 * reasons: a phone shows its keyboard, lexis's own `/` and `1`–`7` shortcuts
 * already stand aside for a focused field, and "does the test have the
 * keyboard" becomes a thing the browser tracks rather than a flag this module
 * has to keep in step with reality.
 */
function buildInput() {
  const input = el("input", "tt-input");
  input.id = "tt-input";
  input.setAttribute("aria-label", "Typing test");
  input.autocomplete = "off";
  input.autocapitalize = "off";
  input.spellcheck = false;
  input.tabIndex = -1;
  return input;
}

/**
 * The title row, the tabs, and what scrolls under them.
 *
 * This view has two of these, the test and its settings, and shows one at a
 * time. The settings take the place of the test rather than opening below it,
 * where a short window hid them.
 */
function buildPage({ id, title, tabs, tools, content }) {
  const page = el("div", "tt-page");
  page.id = id;
  const bar = el("header", "top-bar");
  const heading = el("h2", "page-title", title);
  heading.id = `${id === "tt-test" ? "tt" : id}-title`;
  const toolbox = el("div", "top-tools");
  toolbox.append(...tools);
  bar.append(heading, el("p", "page-note"), toolbox);
  const scroll = el("div", "content-scroll");
  content.classList.add("page-content");
  scroll.append(content);
  page.append(bar, tabs, scroll);
  return page;
}

function buildTabs(id, label, entries) {
  const nav = el("nav", "page-tabs");
  nav.id = id;
  nav.setAttribute("aria-label", label);
  for (const { key, text, onOpen } of entries) {
    const tab = button("px-tab", text);
    tab.dataset.tab = key;
    tab.addEventListener("click", onOpen);
    nav.append(tab);
  }
  return nav;
}

function buildTestPage() {
  const mode = itemOf("mode");
  const tabs = buildTabs(
    "tt-modes",
    "Kinds of test",
    mode.options.map(({ value, label }) => ({
      key: value,
      text: label,
      onOpen: () => update({ mode: value }),
    }))
  );
  tabs.append(el("span", "px-badge tt-caps-badge", "Caps Lock"));

  const open = button("px-button jagged", "All settings");
  open.id = "tt-open-settings";
  open.addEventListener("click", () => showSettings(true));

  const bar = el("div", "tt-bar");
  bar.id = "tt-bar";
  // Choosing a mode or a filter with the mouse is part of starting a test, so
  // the test keeps the keyboard. Without this the passage would step back and
  // return on every click.
  for (const node of [tabs, bar]) node.addEventListener("mousedown", (event) => event.preventDefault());

  const meter = el("dl", "tt-meter");
  meter.id = "tt-meter";

  const scroller = el("div", "tt-scroller");
  scroller.id = "tt-scroller";
  const words = el("div", "tt-words");
  words.id = "tt-words";
  const caret = el("span", "tt-caret");
  caret.id = "tt-caret";
  // A real button, so that the arrow keys can find the passage too. It covers the
  // whole passage: they go to whatever is closest straight ahead, and from the
  // filters at the edge a small one in the middle lost to the keys below it.
  const resume = button("stop");
  resume.id = "tt-resume";
  resume.append(el("span", "px-field", "Click here to type"));
  scroller.append(words, caret, resume);

  const source = el("p", "tt-source");
  source.id = "tt-source";

  const column = el("div", "tt-column");
  column.append(meter, scroller, source);

  const empty = el("div", "empty-state");
  empty.id = "tt-empty";
  empty.tabIndex = -1; // it keeps the place of a button that is gone for a while
  empty.hidden = true;

  const foot = el("div", "tt-foot");
  foot.id = "tt-foot";
  foot.addEventListener("mousedown", (event) => event.preventDefault());

  const stage = el("div", "tt-stage");
  stage.id = "tt-stage";
  stage.append(column, empty, foot);

  const result = el("div", "tt-result");
  result.id = "tt-result";
  result.hidden = true;

  const content = el("div");
  content.append(bar, stage, result);
  // Going back to the passage, or typing in it, brings back what the dialogue
  // box said about it.
  describe(content, () => told);

  return buildPage({ id: "tt-test", title: "Type", tabs, tools: [open], content });
}

function buildSettingsPage() {
  const tabs = buildTabs(
    "tt-sections",
    "Sections",
    SETTINGS_SCHEMA.map(({ group, title }) => ({
      key: group,
      text: title,
      onOpen: () => openSection(group),
    }))
  );

  const reset = describe(button("px-button danger", "Reset to defaults"), {
    text: "Put every typing setting back to how it was at first.",
    detail: "Your personal bests stay.",
    icon: "settings",
  });
  reset.addEventListener("click", resetSettings);
  const done = button("px-button primary", "Done");
  done.addEventListener("click", () => showSettings(false));

  const list = el("div");
  list.id = "tt-settings-list";
  const page = buildPage({
    id: "tt-settings",
    title: "Typing settings",
    tabs,
    tools: [reset, done],
    content: list,
  });
  page.hidden = true;
  return page;
}

/* ---- wiring ---- */

export function initTypingView(ctx) {
  context = ctx;
  settings = normalizeTypingSettings(readStore(SETTINGS_KEY, {}));
  records = normalizeRecords(readStore(RECORDS_KEY, emptyRecords()));

  // Told apart because somebody who picks a filter with the mouse wants to type
  // next, and somebody who picks it with the keyboard is still on the filters.
  document.addEventListener("pointerdown", () => { byPointer = true; }, true);
  document.addEventListener("keydown", () => {
    byPointer = false;
    waiting = false;
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !active || !settingsOpen()) return;
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();
    showSettings(false);
  });

  const input = describe($("tt-input"), () => told);
  input.addEventListener("keydown", onKeyDown);
  // A composed character (a phone's autocorrect, an IME) arrives as input
  // rather than as keydown. Feed each character through and clear the field.
  input.addEventListener("input", () => {
    const text = input.value;
    input.value = "";
    for (const char of text) {
      if (char === " ") run?.space();
      else if (char !== "\n") typeChar(char);
    }
    if (text) afterInput();
  });
  input.addEventListener("blur", () => {
    const view = $("view-typing");
    view?.classList.remove("tt-engaged");
    // The badge is only ever cleared by the next keystroke, and there is no
    // next keystroke once the field has been left — it sat over the passage
    // long after the key was pressed again elsewhere.
    view?.classList.remove("tt-caps");
    stopTicker();
  });
  input.addEventListener("focus", () => {
    document.getElementById("view-typing")?.classList.add("tt-engaged");
    if (run?.status === "running") startTicker();
  });

  $("tt-scroller").addEventListener("mousedown", (e) => {
    e.preventDefault();
    focusInput({ force: true });
  });
  $("tt-resume").addEventListener("click", () => focusInput({ force: true }));

  watchForRewraps();
  renderBar();
}

/**
 * The two things that move a passage without anybody typing.
 *
 * A narrower window rewraps the lines; a font that finishes loading after the
 * first paint reflows them. Both leave the caret sitting where a character
 * used to be — visibly wrong until the next keystroke, which on the result
 * screen or a paused test may be a long time coming. Neither is worth a
 * measurement per frame, so both are events.
 */
function watchForRewraps() {
  const scroller = $("tt-scroller");
  if (globalThis.ResizeObserver && scroller) {
    new ResizeObserver(() => {
      if (active) remeasure();
    }).observe(scroller);
  } else {
    globalThis.addEventListener?.("resize", () => {
      if (active) remeasure();
    });
  }
  // The typeface is a webfont, not a system face, so the swap is asynchronous
  // — and the accents live in a second one, whose `unicode-range` brings it in
  // pieces, a subset at a time, as the first character in each is painted. `fonts.ready` is a single
  // promise for the loads outstanding when it was read; a subset that starts
  // loading afterwards — a zen typist reaching for an accent, or an accented
  // character echoed back by "indicate typos: replace" — resolves nothing and
  // leaves the caret measured against the fallback's metrics. `.tt-scroller`
  // is a fixed height and a full-width box, so the ResizeObserver above never
  // notices either.
  // `ready` is kept behind the event for the one case the event cannot cover:
  // a load that finished before this listener was attached. Both firing costs
  // a second measurement of a passage that is already right.
  document.fonts?.addEventListener?.("loadingdone", () => {
    if (active) remeasure();
  });
  document.fonts?.ready?.then(() => {
    if (active) remeasure();
  });
}

/**
 * The view came on screen.
 *
 * It takes the keyboard, because typing is what it is for — unless somebody is
 * going along the sidebar with the arrow keys, who would be stuck here.
 */
export function renderTypingView({ takeFocus = true } = {}) {
  active = true;
  // The dialogue box and the commands belonged to the view before this one.
  told = SILENT;
  offered = "";
  // Nothing has to have changed for the answer to have: a word becomes due
  // because a day passed, which no mutation announces.
  forgetBankWords();
  applyAppearance();
  Promise.all([ensureCorpus(), ensureWords()]).then(() => {
    if (!current) nextTest({ takeFocus });
    else renderPassage();
    if (takeFocus && run) focusInput();
    renderFoot();
  });
  refreshAiQueue();
  renderBar();
}

/** The view went off screen: give the keyboard back and stop the clock. */
export function suspendTypingView() {
  active = false;
  stopTicker();
  stopCountdown();
  cancelCaret();
  $("tt-input")?.blur();
  // A visit starts at the test, whatever was open at the end of the last one.
  if (settingsOpen()) {
    $("tt-settings").hidden = true;
    $("tt-test").hidden = false;
  }
}

/**
 * The bank changed — a word added, a sync landed, a review ticked.
 *
 * The filters read from it, and so does every AI passage waiting in the queue,
 * so both are rebuilt. The test in progress is deliberately left alone: having
 * the passage change under your fingers mid-sentence would be worse than
 * finishing one test against a slightly stale filter.
 */
export function notifyTypingBankChanged() {
  if (!installed || !context) return;
  forgetBankWords();
  // Called after *every* bank mutation, including a tick on today's list, so
  // it earns its keep by noticing when nothing the filters care about actually
  // moved. Re-tokenizing four thousand passages because a review was graded
  // would be a lot of work to arrive back where we started.
  const signature = bankFingerprint();
  if (signature === bankSignature) return;
  bankSignature = signature;
  rebuildPool();
  refreshAiQueue();
  if (active) renderBar();
}

/**
 * The OpenRouter key or model changed — saved, replaced, or removed.
 *
 * Without this the queue only noticed on the next visit to this view, which is
 * exactly the visit a student does not make: they paste a key *because* they
 * want AI passages, come back, and find the queue still reporting that there
 * is no key. Removing one was worse — the queue kept asking, failing, and
 * backing off against a key that no longer existed.
 */
export function notifyTypingAiChanged() {
  if (!installed || !context) return;
  refreshAiQueue();
  if (active) renderBar();
}

/* ---- where the words come from ---- */

async function ensureCorpus() {
  if (corpus) return corpus;
  try {
    corpus = await loadCorpus();
    corpusError = null;
    rebuildPool();
  } catch (err) {
    corpusError = err; // renderEmptyPool says so
  }
  return corpus;
}

/** The bank words the "my words" filter is currently about. */
function filterWords() {
  if (filterWordsCache?.filter === settings.bankFilter) return filterWordsCache.words;
  const app = context?.app;
  let words = [];
  try {
    switch (settings.bankFilter) {
      case "bank":
        words = app ? allBankWords() : [];
        break;
      case "today":
        words = app?.getBank()?.today?.words ?? [];
        break;
      case "due":
        words = app ? app.dueWords().map((word) => word.word) : [];
        break;
      default:
        words = [];
    }
  } catch {
    words = [];
  }
  filterWordsCache = { filter: settings.bankFilter, words };
  return words;
}

/** Every bank word, for marking matches even when the filter is off. */
function allBankWords() {
  if (bankWordsCache) return bankWordsCache;
  try {
    bankWordsCache = context?.app?.listWords().map((word) => word.word) ?? [];
  } catch {
    bankWordsCache = [];
  }
  return bankWordsCache;
}

/**
 * The bank, asked for once per change rather than once per question.
 *
 * Painting the bar asks what is in the bank half a dozen times over — the
 * fingerprint, the filter, the pool, the status line, the word pool — and each
 * ask sorted and copied every word in it. None of those answers can differ
 * from each other, because nothing between them can change the bank; the only
 * thing that can is a mutation, and a mutation already tells this view.
 */
let bankWordsCache = null;
let filterWordsCache = null;

function forgetBankWords() {
  bankWordsCache = null;
  filterWordsCache = null;
}

/**
 * The words a passage should be built or chosen around.
 *
 * With the filter off that is the whole bank — an AI passage may as well use
 * words you are learning even when you have not asked it to. One definition,
 * because the prefetch key and the request itself must agree about it: if they
 * drift, the queue stops noticing that the words it was filled for have changed.
 */
function targetWords() {
  return settings.bankFilter === "off" ? allBankWords() : filterWords();
}

function bankFingerprint() {
  return `${settings.bankFilter}|${[...targetWords()].sort().join(",")}|${allBankWords().length}`;
}

function rebuildPool() {
  if (!corpus) return;
  bankSignature = bankFingerprint();
  const filtering = settings.bankFilter !== "off";
  const words = filtering ? filterWords() : allBankWords();
  const matcher = createBankMatcher(words);
  const kept = filterQuotes(corpus, {
    lengths: settings.quoteLengths,
    kinds: settings.quoteKinds,
    bankMatcher: matcher,
    minBankWords: filtering ? settings.minBankWords : 0,
  });
  matchCount = kept.length;
  pool.replace(kept);
}

/* ---- the AI queue ---- */

/**
 * How many AI passages are held ready at once.
 *
 * Three is enough that the next test always starts instantly and few enough
 * that a bank word changed, or a length unticked, throws away almost nothing:
 * the queue is emptied whenever the settings behind it move, and everything
 * in it was paid for. It is also the ceiling on how many can exist — batches
 * are sized to the room left, so nothing is written that the queue cannot keep.
 */
const AI_QUEUE_SIZE = 3;

/**
 * One string describing everything a queued passage was built for.
 *
 * When it changes the queue is thrown away, because a passage written around
 * last week's bank words is stale in a way the typist cannot see — it would
 * simply keep arriving, quietly practising the wrong vocabulary.
 */
function prefetchKey() {
  const ai = context?.getAiSettings?.();
  return [
    settings.quoteSource,
    [...settings.quoteLengths].sort().join("+"),
    settings.bankFilter,
    [...targetWords()].sort().join(","),
    ai?.model ?? "",
    // The *identity* of the key, not merely whether there is one. Swapping one
    // account's key for another's left the queue holding passages the new key
    // never paid for — and, worse, left it convinced nothing had changed.
    keyFingerprint(ai?.key),
  ].join("|");
}

/**
 * A short, stable stand-in for a key. Never the key: this string is only ever
 * compared with itself, so the last few characters — which OpenRouter itself
 * shows in its dashboard — are identity enough.
 */
function keyFingerprint(key) {
  const value = String(key ?? "");
  return value ? `key:${value.length}:${value.slice(-6)}` : "none";
}

function wantsAi() {
  return settings.mode === "quote" && (settings.quoteSource === "ai" || settings.quoteSource === "both");
}

function refreshAiQueue() {
  if (!wantsAi() || !context?.aiReady?.()) {
    aiQueue?.stop();
    aiQueue = null;
    aiQueueKey = "";
    aiState = { ready: 0, size: 0, filling: false, error: null, retryingAt: 0 };
    return;
  }

  const key = prefetchKey();
  if (aiQueue && key === aiQueueKey) {
    aiQueue.prime();
    return;
  }
  aiQueue?.stop();
  aiQueueKey = key;
  aiQueue = createPrefetcher({
    produce: produceAiPassages,
    size: AI_QUEUE_SIZE,
    lowWater: AI_QUEUE_SIZE - 1,
    onChange: (state) => {
      const wasEmpty = aiState.ready === 0;
      aiState = state;
      if (!active) return;
      renderBar();
      if (run || !corpusSettled()) return;
      // The first passage arriving on a screen that had nothing to offer is
      // the one moment the queue should start the test itself, rather than
      // leaving "writing…" sitting there beside a full queue.
      if (wasEmpty && state.ready > 0) nextTest({ takeFocus: waiting });
      else renderEmptyPool();
    },
  });
  aiQueue.prime();
}

async function produceAiPassages(want) {
  const ai = context?.getAiSettings?.();
  if (!ai?.key) throw new Error("Add an OpenAI or OpenRouter key in Settings → AI assist.");

  const lengths = settings.quoteLengths.length ? settings.quoteLengths : ["medium"];
  const length = lengths[Math.floor(Math.random() * lengths.length)];
  const { passages } = await aiQuotes(ai, {
    bankWords: targetWords(),
    length,
    // Written for one class, but kept if it lands in any of them. A model that
    // overshoots medium has still written a long passage, and the typist who
    // ticked both asked for exactly that.
    accept: lengths,
    // Exactly the room there is, and no more. Asking for two when the queue
    // could hold one was meant to save round trips and saved none — a top-up
    // runs once per passage taken either way — so the surplus was written,
    // paid for, and dropped on the floor by the queue's own cap.
    count: want,
    avoid: recentAiOpenings,
  });

  const matcher = createBankMatcher(allBankWords());
  return passages.map((passage, i) => {
    recentAiOpenings.unshift(passage.text.slice(0, 40));
    recentAiOpenings.length = Math.min(recentAiOpenings.length, 8);
    return {
      id: `ai:${Date.now()}:${i}`,
      text: passage.text,
      speaker: "",
      work: "",
      author: modelName(ai.model),
      kind: "ai",
      origin: "ai",
      length: quoteLength(passage.text),
      bankWords: [...matcher.match(passage.text)],
    };
  });
}

function modelName(model) {
  // Through the same normalizer the request itself uses, so a model pasted as
  // an openrouter.ai URL is credited under the name it was actually called by
  // rather than as a link.
  const id = normalizeModel(model, context?.getAiSettings?.());
  if (!id || id === "openrouter/auto") return "OpenRouter, automatic routing";
  return id;
}

/* ---- starting a test ---- */

function pickPassage() {
  if (settings.mode !== "quote") return null;

  const fromAi = () => (aiQueue ? aiQueue.take() : null);
  if (settings.quoteSource === "ai") return fromAi();
  if (settings.quoteSource === "both") {
    // Prefer whichever is ready, leaning on the library so a slow queue never
    // becomes a wait. The AI passages are the treat, not the staple.
    if (aiState.ready > 0 && Math.random() < 0.5) return fromAi() ?? pool.next();
    return pool.next() ?? fromAi();
  }
  return pool.next();
}

function buildRun() {
  const engine = engineSettings(settings);

  if (settings.mode === "zen") {
    // A blank page: no passage, no end, nothing to get wrong. The engine grows
    // the target to match what is typed, so the only thing being measured is
    // the rhythm — which is the whole point of zen.
    current = { text: "", work: "", author: "", origin: "zen", bankWords: [] };
    return createRun({ words: [""], zen: true, settings: engine });
  }

  if (settings.mode === "quote") {
    const passage = repeatOf ?? pickPassage();
    repeatOf = null;
    if (!passage) {
      current = null;
      return null;
    }
    current = passage;
    // Worked out here, for this one passage. The corpus filter deliberately
    // leaves it unanswered when the bank filter is off, because answering it
    // for every quote in the library costs a second to serve one line.
    current.bankWords = bankWordsIn(passage, createBankMatcher(allBankWords()));
    return createRun({ text: passage.text, settings: engine });
  }

  const words = generateWords(wordPool(), settings.mode === "time" ? TIMED_CHUNK : settings.wordCount, {
    punctuation: settings.punctuation,
    numbers: settings.numbers,
  });
  current = {
    text: words.join(" "),
    work: settings.wordSource === "bank" ? "Your bank" : "",
    author: "",
    kind: "words",
    origin: "words",
    // Only the bank's own words count towards "words met at speed" — a mixed
    // run is mostly common words, and crediting those would make the total
    // a measure of how long you typed rather than of what you practised.
    bankWords: settings.wordSource === "common" ? [] : allBankWords(),
  };
  return createRun({
    words,
    duration: settings.mode === "time" ? settings.time : null,
    settings: engine,
  });
}

function wordPool() {
  const bank = allBankWords().filter((word) => /^[a-z'-]+$/i.test(word));
  if (settings.wordSource === "bank") return bank.length ? bank : common();
  if (settings.wordSource === "mixed") return bank.length ? [...common().slice(0, 300), ...bank] : common();
  return common();
}

let commonWords = null;
function common() {
  return commonWords ?? ["the", "of", "and", "to", "in", "that", "it", "was", "for", "with"];
}

/** The word list, loaded beside the corpus. */
async function ensureWords() {
  if (commonWords) return commonWords;
  try {
    ({ COMMON_WORDS: commonWords } = await import("./data/words.js"));
  } catch {
    /* the fallback above keeps words mode usable */
  }
  return commonWords;
}

/**
 * Puts a new test on the stage.
 *
 * @param takeFocus whether the typist asked for it, and so gets the keyboard
 */
function nextTest({ takeFocus = true } = {}) {
  stopTicker();
  // Whoever is still on the empty stage was waiting for exactly this, and the
  // button they are on goes away with it.
  takeFocus ||= $("tt-empty").contains(document.activeElement);
  $("tt-result").hidden = true;
  $("tt-stage").hidden = false;

  run = buildRun();
  scored = false;
  waiting = takeFocus && !run;
  if (!run) {
    renderEmptyPool();
    renderBar();
    return;
  }
  lineOffset = 0;
  resetMeter();
  renderPassage();
  renderMeter();
  renderKeys();
  renderBar();
  if (takeFocus) focusInput();
}

/** Same passage again — the one you were halfway through. */
function repeatTest() {
  repeatOf = settings.mode === "quote" ? current : null;
  nextTest();
}

/**
 * What the restart key does, which is two things depending on where you are.
 *
 * Mid-test it repeats the passage, because a restart there means "let me have
 * another go at *that*". On the result screen it moves on, because the
 * passage is finished and asking for it again is what the *repeat* button is
 * for. Shift always means "a different one", from either place.
 */
function quickRestart(wantsNew) {
  const finished = run && (run.status === "done" || run.status === "failed");
  if (wantsNew || finished) {
    repeatOf = null;
    nextTest();
  } else {
    repeatTest();
  }
}

/* ---- input ---- */

function typeChar(char) {
  run?.type(char);
}

/**
 * The key that always means "a different passage".
 *
 * Shift+tab was meant to be that, and on the desktop build it never arrives.
 * Plain tab reaches this handler and shift+tab does not, and nothing in lexis
 * looks at either — so something upstream of the page is taking it, the
 * webview or the window manager claiming it for backwards focus navigation.
 * Whatever holds it, the page cannot have it back, and the one shortcut for
 * skipping a passage you did not want was unreachable.
 *
 * A backtick has no such owner, and — unlike every other key on
 * the board — it is never something the typist is being asked to type: there
 * is not one in the whole corpus, and `typeable()` folds the model's into
 * apostrophes before a passage ever reaches the test.
 *
 * Zen is left out. There is no passage to skip there, and its whole promise is
 * that the page takes whatever you type.
 */
const SKIP_KEY = "`";

function onKeyDown(e) {
  if (!run) {
    if (e.key === "Escape") leaveKeyboard();
    return;
  }
  const quick = settings.quickRestart;

  if (e.key === SKIP_KEY && settings.mode !== "zen" && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    repeatOf = null;
    nextTest();
    return;
  }

  if (e.key === "Tab") {
    if (quick === "tab") {
      e.preventDefault();
      quickRestart(e.shiftKey);
    }
    return; // otherwise Tab does what Tab does: leave the field
  }
  if (e.key === "Escape") {
    if (quick === "esc") {
      e.preventDefault();
      quickRestart(e.shiftKey);
      return;
    }
    e.preventDefault();
    leaveKeyboard();
    return;
  }
  if (e.key === "Enter") {
    // Zen has no end of its own, so it needs one keystroke that means "done".
    // Shift+enter, because it is the one combination no restart setting claims.
    if (settings.mode === "zen" && (e.shiftKey || quick !== "enter")) {
      e.preventDefault();
      finishZen();
      return;
    }
    if (quick === "enter") {
      e.preventDefault();
      quickRestart(e.shiftKey);
    }
    return;
  }

  if (settings.capsLockWarning) {
    const caps = e.getModifierState?.("CapsLock");
    $("view-typing")?.classList.toggle("tt-caps", Boolean(caps));
  }

  if (e.key === "Backspace") {
    e.preventDefault();
    run.backspace(e.ctrlKey || e.altKey || e.metaKey);
    afterInput();
    return;
  }
  if (e.key === " ") {
    e.preventDefault();
    run.space();
    afterInput();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key.length !== 1) return;

  e.preventDefault();
  typeChar(e.key);
  afterInput();
}

function finishZen() {
  if (run?.status !== "running") return;
  run.stop();
  finishTest();
}

/**
 * Hands the keyboard back to lexis, so `/`, `1`–`8` and the arrow keys work again.
 *
 * The cursor goes to where the test can be picked up, or a key press would make
 * it look as if nothing had happened.
 */
function leaveKeyboard() {
  $("tt-input").blur();
  if (byPointer) return;
  const commands = document.querySelector("#commands:not([hidden]) .px-name");
  placeCursor(scored ? commands : run ? $("tt-resume") : emptyStop());
}

/**
 * Moves the dialogue box's attention to the test.
 *
 * It explains what the mouse points at, and the mouse often still lies on the
 * filter that was clicked last. Whoever types is looking at the passage, and
 * after it at the result.
 */
function pointAtTest() {
  point($("tt-input"));
}

/**
 * Everything that has to happen after the run's state moved.
 *
 * Repainting only the words that could have changed is what keeps a thicc
 * quote — two hundred words, six hundred character spans — responsive at
 * speed. Repainting the passage on every keystroke does not survive a fast
 * typist on a laptop; this does.
 */
function afterInput() {
  // Nothing to do for a run that is over, and the result screen keeps the
  // keyboard on purpose — it is where the next test is started from — so keys
  // keep arriving here long after the last one that counted. The engine
  // already declines to move a finished run, but everything below moves the
  // *view*: without this the finished passage is repainted behind the result,
  // the caret is remeasured against it, `finishTest` is asked to file the same
  // test a second time, and — with sound on — every key clicks, because an
  // empty word reads as correctly typed.
  if (!run || scored) return;
  if (!ticker && run.status === "running") pointAtTest(); // the first key
  const i = run.index;
  paintWord(i - 1);
  paintWord(i);
  paintWord(i + 1);
  topUpTimedWords();
  syncWordNodes();
  scheduleCaret();
  playSound();
  startTicker();
  if (run.status === "done" || run.status === "failed") finishTest();
}

/**
 * A timed run has no natural end, so its text is grown in chunks well before
 * the typist can reach the end of what exists. Nobody types a hundred words in
 * the time it takes to generate the next hundred.
 */
function topUpTimedWords() {
  if (settings.mode !== "time" || !run) return;
  if (run.words.length - run.index > TIMED_CHUNK / 2) return;
  run.appendWords(
    generateWords(wordPool(), TIMED_CHUNK, {
      punctuation: settings.punctuation,
      numbers: settings.numbers,
    })
  );
}

/** Gives every target word a node, however it came to exist (zen, or a top-up). */
function syncWordNodes() {
  if (!run) return;
  for (let i = wordNodes.length; i < run.words.length; i++) addWordNode(i);
}

/**
 * Hands the keyboard to the test — unless the settings panel has it.
 *
 * The panel is a form the student is clicking through, and half the settings
 * in it start a new test, which used to call this and take the keyboard back
 * on every click. The passage came forward, the caret began blinking, and the
 * controls being pressed were behind a running test. `update()` already declined
 * to focus while the panel was open; the new test it started did not, which is
 * the whole of the bug.
 *
 * `force` is the one exception, and it has exactly one caller: a click on the
 * passage itself. Every other call here is the view helping itself to the
 * keyboard; that one is a person asking for it, and the panel standing open
 * behind them is no reason to refuse.
 */
function focusInput({ force = false } = {}) {
  if (!active) return;
  if (!force && $("tt-settings")?.hidden === false) return;
  // Nor from a list of filters that is still open: it closes when it loses the
  // focus, and several lengths can be chosen before it does.
  if (!force && $("tt-bar")?.querySelector('[aria-expanded="true"]')) return;
  const input = $("tt-input");
  if (input && document.activeElement !== input) input.focus({ preventScroll: true });
}

/* ---- painting ---- */

function renderPassage() {
  const container = $("tt-words");
  container.replaceChildren();
  wordNodes = [];
  if (!run) return;
  // Before the first paint, not after it: paintWord reads this set, and a
  // passage painted against the previous one's words underlines the wrong ones.
  refreshBankWordSet();
  $("view-typing")?.classList.remove("tt-nothing");
  $("tt-empty").hidden = true;
  // One insertion rather than one per word. A thicc passage is two hundred of
  // them, and appending each on its own asks the browser to reckon with a
  // growing document two hundred times to arrive at the same paragraph.
  const batch = document.createDocumentFragment();
  for (let i = 0; i < run.words.length; i++) addWordNode(i, batch);
  container.append(batch);
  lineOffset = 0;
  // Not animated: this is a different passage, not a later line of this one.
  withoutScrollAnimation(() => {
    container.style.transform = "translateY(0)";
  });
  renderSource();
  scheduleCaret();
}

function addWordNode(i, into = $("tt-words")) {
  const node = el("span", "tt-word");
  wordNodes[i] = node;
  into.append(node);
  paintWord(i);
  return node;
}

function paintWord(i) {
  if (!run || i < 0 || i >= run.words.length) return;
  const node = wordNodes[i];
  if (!node) return;

  const view = run.wordView(i);
  const blind = settings.blindMode;
  const parts = [];

  const input = run.typed[i] ?? "";
  view.chars.forEach((char, at) => {
    const span = el("span", "tt-c", char.char);
    // Blind mode paints nothing: no feedback at all until the result screen.
    const state = blind ? "pending" : char.state;
    if (state !== "pending") span.classList.add(`tt-${state}`);
    if (state === "incorrect" && settings.indicateTypos === "replace" && input[at]) {
      // Show what was actually typed in place of what should have been.
      span.textContent = input[at];
    }
    parts.push(span);
  });

  if (!settings.hideExtraLetters) {
    for (const char of view.extra) {
      const span = el("span", "tt-c tt-extra", char);
      if (blind) span.className = "tt-c";
      parts.push(span);
    }
  }

  // A word nobody has started has no letter to put the caret on. Zen's always
  // begin like that, and the caret hung below the line until the first key.
  if (!parts.length) parts.push(el("span", "tt-c", "\u200b"));

  node.replaceChildren(...parts);
  node.classList.toggle("tt-word-active", view.active);
  node.classList.toggle("tt-word-error", !blind && view.submitted && !view.correct);

  if (settings.indicateTypos === "below" && !blind) {
    const typedText = run.typed[i] ?? "";
    const wrong = view.submitted && typedText !== run.words[i];
    node.dataset.typed = wrong ? typedText : "";
    node.classList.toggle("tt-word-typo", wrong && Boolean(typedText));
  } else {
    node.classList.remove("tt-word-typo");
  }

  // Underlining a bank word is the quiet reminder that this is a vocabulary
  // app: you are not just typing, you are meeting *demise* in a sentence.
  // Toggled rather than only ever added: the setting can go off, and the mark
  // has to be able to come off with it on a node that already exists. The two
  // cheap tests come first, so a passage with no bank words in it — or a
  // typist who turned the marks off — is not paying for a lowercase and a
  // regex per word per keystroke.
  const marked =
    settings.markBankWords && bankWordSet.size > 0 && bankWordSet.has(bareWord(run.words[i]));
  node.classList.toggle("tt-word-bank", marked);
}

let bankWordSet = new Set();

/** A passage word reduced to the letters a bank headword could match. */
function bareWord(word) {
  return word?.toLowerCase().replace(/[^a-z'-]/g, "") ?? "";
}

function refreshBankWordSet() {
  const words = current?.bankWords ?? [];
  const matcher = createBankMatcher(words);
  bankWordSet = new Set();
  if (!words.length || !run) return;
  for (const word of run.words) {
    const bare = bareWord(word);
    if (bare && matcher.match(bare).size) bankWordSet.add(bare);
  }
}

/**
 * The caret, at most once a frame.
 *
 * Measuring it reads the layout; painting the words wrote to it. Doing both in
 * the same keystroke makes the browser lay the passage out again before the
 * frame it was going to lay it out in anyway — once per key, and a fast typist
 * presses a lot of keys. Deferred to the frame, the reads happen after every
 * write, which is the one order that costs nothing; a burst of pasted or
 * IME-composed characters collapses into a single measurement as well.
 */
let caretFrame = 0;

function scheduleCaret() {
  if (caretFrame) return;
  caretFrame = requestAnimationFrame(() => {
    caretFrame = 0;
    moveCaret();
  });
}

function cancelCaret() {
  if (caretFrame) cancelAnimationFrame(caretFrame);
  caretFrame = 0;
}

/**
 * The caret, and the line the passage is scrolled to.
 *
 * Both are measured from the DOM rather than computed, because the answer
 * depends on where the browser actually broke the lines — which depends on the
 * font, the window width, and the font-size setting.
 */
function moveCaret() {
  const caret = $("tt-caret");
  const scroller = $("tt-scroller");
  const container = $("tt-words");
  if (!caret || !run) return;

  if (settings.caretStyle === "off") {
    caret.hidden = true;
  } else {
    caret.hidden = false;
  }

  const node = wordNodes[run.index];
  if (!node) return;
  const view = run.wordView(run.index);
  const chars = node.children;
  const target = chars[Math.min(view.caret, chars.length - 1)] ?? node;
  const atEnd = view.caret >= chars.length;

  const base = container.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  const x = box.left - base.left + (atEnd ? box.width : 0);
  const y = box.top - base.top;

  caret.style.setProperty("--tt-caret-x", `${x}px`);
  caret.style.setProperty("--tt-caret-y", `${y + lineOffset}px`);
  caret.style.setProperty("--tt-caret-w", `${box.width || 10}px`);
  caret.style.setProperty("--tt-caret-h", `${box.height || 20}px`);

  if (settings.tapeMode !== "off") {
    // Tape mode: the caret stays put and the passage slides under it. The
    // caret is a sibling of the words, not a child, so it does not inherit
    // that slide — it has to be pinned to the anchor itself.
    const anchor = scroller.clientWidth * 0.3;
    container.style.transform = `translateX(${anchor - x}px)`;
    caret.style.setProperty("--tt-caret-x", `${anchor}px`);
    caret.style.setProperty("--tt-caret-y", `${y}px`);
    return;
  }

  // Otherwise keep the active line as the second of the three on screen.
  const lineHeight = lineHeightOf(container);
  const line = lineOf(y, box.height, lineHeight);
  const wanted = -Math.max(0, line - 1) * lineHeight;
  if (wanted !== lineOffset) {
    lineOffset = wanted;
    container.style.transform = `translateY(${lineOffset}px)`;
    caret.style.setProperty("--tt-caret-y", `${y + lineOffset}px`);
  }
}

/**
 * Which line of the passage a character sits on.
 *
 * Measured from the middle of the character rather than its top, and against
 * the line's height rather than the character's own. A character box is the
 * height of the *glyph* — roughly three quarters of the line it sits in — so
 * dividing its top by its own height counted the second line as the third and
 * the third as the fourth, and then scrolled the passage by three quarters of
 * a line to correct for it: the caret drifted off its own text, a line at a
 * time, the further into a passage you typed. The middle of a glyph is always
 * inside its own line box; neither its top nor its own height is.
 *
 * @param top        the character's top edge, relative to the passage
 * @param height     the character's own height, which may be unmeasurable (0)
 * @param lineHeight the passage's resolved line-height
 */
export function lineOf(top, height, lineHeight) {
  if (!(lineHeight > 0)) return 0;
  const middle = top + (height > 0 ? height : lineHeight) / 2;
  return Math.max(0, Math.floor(middle / lineHeight));
}

/**
 * The height of one line of the passage, in pixels.
 *
 * Read from the browser rather than computed from the font-size setting,
 * because the passage's line-height is a stylesheet decision and this is the
 * only place that has to agree with it exactly. Cached against the two things
 * that can change it — a font-size setting and a window that got narrower —
 * so it is one style read per resize rather than one per keystroke.
 */
let lineHeightCache = { key: "", value: 0 };

function lineHeightOf(container) {
  const key = `${settings.fontSize}|${container.clientWidth}`;
  if (lineHeightCache.key === key && lineHeightCache.value > 0) return lineHeightCache.value;
  const resolved = Number.parseFloat(getComputedStyle(container).lineHeight);
  // "normal" resolves to the string, not a number, on a container with no
  // explicit line-height. The stylesheet sets one, but a stylesheet that
  // failed to load should still leave a caret roughly where it belongs.
  // The 1.85 is `.tt-words`' own line-height, and `--tt-line` in typing.css is
  // the same number a third time. Change all three or none.
  const value = Number.isFinite(resolved) && resolved > 0 ? resolved : settings.fontSize * 16 * 1.85;
  lineHeightCache = { key, value };
  return value;
}

/** The measurements above are stale — the window, the font, or the size moved. */
function remeasure() {
  lineHeightCache = { key: "", value: 0 };
  if (!run) return;
  // The passage has rewrapped, so the line the caret was on is not the line it
  // is on now. Reset the scroll and let moveCaret find the line again — both
  // inside the same held transition, or the passage flashes back to line one
  // and slides down to where it already was.
  lineOffset = 0;
  withoutScrollAnimation(() => {
    $("tt-words").style.transform = "translateY(0)";
    moveCaret();
  });
}

/**
 * Moves the passage without animating the move.
 *
 * A new passage, or a rewrap, starts at line one — but `.tt-words` carries a
 * transition, so writing the reset straight in made every new test slide up
 * from wherever the last one finished. The transition is for following a
 * typist down a passage; it has no business animating a passage that is not
 * the same passage.
 */
function withoutScrollAnimation(write) {
  const container = $("tt-words");
  const previous = container.style.transition;
  container.style.transition = "none";
  write();
  void container.offsetHeight; // flush, so the write cannot be coalesced with the restore
  container.style.transition = previous;
}

/**
 * The credit under the passage.
 *
 * Built from core's attribution() rather than from an if-ladder here, so the
 * result screen and this line can never disagree about who said something.
 */
function creditNodes(quote) {
  if (!quote) return [];
  if (quote.origin === "ai") {
    return [el("span", null, `Written for you by ${quote.author}`)];
  }
  const segments = attribution(quote);
  if (!segments.length) return quote.work ? [el("span", null, quote.work)] : [];

  const nodes = [];
  segments.forEach((segment, i) => {
    if (i) nodes.push(el("span", null, ", "));
    nodes.push(el("span", segment.style === "work" ? "tt-work" : null, segment.text));
  });
  return nodes;
}

/** The line keeps its height when there is nobody to credit, so the passage stays put. */
function renderSource() {
  const node = $("tt-source");
  node.replaceChildren(...creditNodes(current));
  if (settings.mode === "quote" && current?.bankWords?.length && settings.markBankWords) {
    node.append(el("span", null, ` · Your words: ${current.bankWords.join(", ")}`));
  }
}

/* ---- the live readouts ---- */

function startTicker() {
  if (ticker != null) return;
  if (!run || run.status !== "running") return;
  ticker = setInterval(() => {
    if (!run) return stopTicker();
    if (run.tick() !== "running") {
      finishTest();
      return;
    }
    renderMeter();
  }, 100);
  renderMeter();
}

function stopTicker() {
  if (ticker != null) clearInterval(ticker);
  ticker = null;
}

function fmt(value, decimals = settings.showDecimals ? 2 : 0) {
  return Number(value).toFixed(decimals);
}

/**
 * The live readouts, ten times a second.
 *
 * Which readouts are shown is a settings question and changes rarely; what
 * they say changes constantly. So the row is *built* when the settings behind
 * it move and only *written to* on the tick — a handful of text assignments
 * against four nodes, rather than four fresh elements and a fresh progress bar
 * discarded and rebuilt six hundred times a minute, every one of them a node
 * for the collector to clear up while somebody is trying to type.
 */
let meterFields = null; // { signature, values: Map<key, node>, level }

function meterSignature() {
  return [
    settings.timerStyle,
    settings.mode,
    settings.liveWpm,
    settings.liveAccuracy && !settings.blindMode,
    settings.liveBurst,
    settings.showDecimals,
  ].join("|");
}

function buildMeter(meter) {
  const values = new Map();
  const parts = [];
  const add = (key, label) => {
    const node = fact("", label);
    values.set(key, node.firstChild);
    parts.push(node);
  };

  if (settings.timerStyle !== "off" && settings.timerStyle !== "bar") {
    if (settings.mode === "time") add("clock", "Seconds");
    else add("words", "Words");
  }
  if (settings.liveWpm) add("wpm", "WPM");
  if (settings.liveAccuracy && !settings.blindMode) add("acc", "Accuracy");
  // Zen has no words to be quick at: what is typed is the target.
  if (settings.liveBurst && settings.mode !== "zen") add("burst", "Burst");

  // The track only exists where something runs along it. With the timer set
  // to "text" or "off" the bar was still drawn — an empty two-pixel hairline
  // ruled across the page above the passage, measuring nothing. Zen has no end
  // to be on the way to, so its track is only there to keep the space, or the
  // passage would jump on the way past.
  let level = null;
  if (settings.timerStyle === "bar" || settings.timerStyle === "mini") {
    level = el("i", settings.mode === "zen" ? "px-meter tt-endless" : "px-meter");
    parts.push(level);
  }

  meter.replaceChildren(...parts);
  meterFields = { signature: meterSignature(), values, level };
}

function renderMeter() {
  const meter = $("tt-meter");
  if (!meter || !run) return;
  if (!meterFields || meterFields.signature !== meterSignature()) buildMeter(meter);

  const { values, level } = meterFields;
  const snapshot = run.status === "idle" ? null : run.live();
  const write = (key, text) => {
    const node = values.get(key);
    if (node && node.textContent !== text) node.textContent = text;
  };

  if (values.has("clock")) write("clock", String(Math.ceil(run.remaining() ?? settings.time)));
  if (values.has("words")) {
    const at = Math.min(run.index + 1, run.words.length);
    write("words", run.zen ? String(run.index) : `${at} of ${run.words.length}`);
  }
  // Before the first keystroke there is no speed to report — and a nought is
  // not "no speed", it is a bad one. The row keeps its shape either way, so
  // starting to type no longer shuffles the passage sideways.
  if (values.has("wpm")) write("wpm", snapshot ? fmt(snapshot.wpm) : "–");
  if (values.has("acc")) write("acc", snapshot ? `${fmt(snapshot.accuracy)}%` : "–");
  if (values.has("burst")) write("burst", snapshot ? fmt(snapshot.burst) : "–");
  if (level) {
    const at = `${(run.progress() * 100).toFixed(1)}%`;
    if (level.style.getPropertyValue("--level") !== at) level.style.setProperty("--level", at);
  }
}

/** Forces the next renderMeter to rebuild — the run, not the settings, changed. */
function resetMeter() {
  meterFields = null;
}

/* ---- the result ---- */

function finishTest() {
  stopTicker();
  // Once per run, whatever asks — the keyboard, the ticker, or zen's own
  // "done". A result is a thing that happened once; filing it is too, and
  // filing it twice puts a duplicate in the record book, a duplicate in the
  // last-ten average, and a second test's worth of credit on every bank word
  // in the passage.
  if (!run || scored) return;
  scored = true;
  const result = run.result();
  const key = testKey(settings);
  const label = describeTest(settings);

  const typedBankWords = wordsActuallyTyped();
  const outcome = recordResult(records, { key, label, result, bankWords: typedBankWords });
  records = outcome.records;
  writeStore(RECORDS_KEY, records);

  renderResult(result, outcome, typedBankWords);
  $("tt-stage").hidden = true;
  $("tt-result").hidden = false;
  $("tt-result").closest(".content-scroll").scrollTop = 0;
  refreshAiQueue(); // the next passage should already be on its way
  focusInput();
  renderFoot();
  pointAtTest();
}

/**
 * Which bank words the typist actually got through.
 *
 * Not the same as the passage's bank words: a timed test that stopped halfway
 * only met the ones before the caret, and crediting the rest would make the
 * "words met at speed" total a measure of what you were shown.
 */
function wordsActuallyTyped() {
  if (!run || !current?.bankWords?.length) return [];
  const reached = run.words.slice(0, run.index).join(" ");
  const matcher = createBankMatcher(current.bankWords);
  return [...matcher.match(reached)];
}

function renderResult(result, outcome, typedBankWords) {
  const best = records.bests[testKey(settings)];
  verdict = describeOutcome(result, outcome, best);

  const wpm = big(fmt(result.wpm), "WPM");
  if (result.status === "failed") wpm.firstChild.append(el("span", "px-tag", "Failed"));
  else if (outcome.best) wpm.firstChild.append(el("span", "px-tag on", "New best"));
  const head = el("dl", "tt-headline");
  head.append(
    wpm,
    big(`${fmt(result.accuracy)}%`, "Accuracy")
  );

  const facts = el("dl", "facts");
  // Only the names that are typists' words need explaining.
  const add = (value, name, text, detail) => {
    const node = fact(value, name);
    facts.append(text ? describe(node, { text, detail, icon: "stats" }) : node);
  };
  add(fmt(result.raw), "Raw", "Your speed with the mistakes counted too.", "In words per minute.");
  add(`${fmt(result.consistency)}%`, "Consistency", "How even your speed was from second to second.");
  add(`${fmt(result.seconds, 1)} s`, "Time");
  const summary = summarize(records, testKey(settings));
  if (summary.tests > 1) {
    add(
      `${fmt(summary.averageWpm)} · ${fmt(summary.averageAccuracy)}%`,
      `Last ${summary.tests}`,
      "Your average speed and accuracy in recent tests of this kind."
    );
  }
  if (best) add(fmt(best.wpm), "Best", "Tests under 75% accuracy don’t count.");

  const charts = el("div", "tt-charts");
  if (result.timeline.length > 1) charts.append(chart(result.timeline));
  charts.append(characters(result.chars));

  const figures = el("div", "tt-figures");
  figures.append(head, facts);
  $("tt-result").replaceChildren(figures, charts);

  const notes = el("div", "tt-notes");
  if (typedBankWords.length) {
    const totals = bankWordTotals(records);
    const line = el("p", null, "Your words in this test: ");
    typedBankWords.forEach((word, i) => {
      if (i) line.append(", ");
      const count = totals.get(word) ?? 1;
      line.append(el("b", null, word));
      if (count > 1) line.append(` ×${count}`);
    });
    if (line.textContent.includes("×")) {
      describe(line, { text: "The number is how many tests you met a word in.", icon: "bank" });
    }
    notes.append(line);
  }
  const credit = creditNodes(current);
  if (credit.length) {
    const source = el("p");
    source.append(...credit);
    notes.append(source);
  }
  if (notes.childNodes.length) $("tt-result").append(notes);
}

function big(value, name) {
  const node = fact(value, name);
  node.classList.add("tt-big");
  return node;
}

/** What the dialogue box says about a finished test. */
function describeOutcome(result, outcome, best) {
  // Zen takes the skip key as text, so without a restart key there is none to name.
  const key =
    { tab: "Tab", esc: "Esc", enter: "Enter" }[settings.quickRestart] ?? (settings.mode === "zen" ? "" : SKIP_KEY);
  const next = `What next? ${key ? `Press ${key} for another test.` : "Choose Next test. Esc takes you to it."}`;
  const kind = describeTest(settings);
  const name = kind.charAt(0).toLowerCase() + kind.slice(1);
  if (result.status === "failed") {
    return { text: `The test failed. ${whyItFailed(result.failure)}`, detail: next, icon: "typing" };
  }
  if (outcome.best) {
    return {
      text: `A personal best for ${name}!`,
      detail: `${outcome.previous ? `It was ${fmt(outcome.previous.wpm)} WPM before. ` : ""}${next}`,
      icon: "best",
    };
  }
  const short = best ? best.wpm - result.wpm : 0;
  return {
    text:
      short > 0
        ? `${fmt(short, settings.showDecimals ? 2 : 0)} WPM short of your best for ${name}.`
        : `That was ${name}.`,
    detail: next,
    icon: "typing",
  };
}

/** The engine names the limit it stopped at. This says it to the typist. */
function whyItFailed(failure) {
  const reason = String(failure ?? "");
  const limit = /^below (.+)$/.exec(reason)?.[1];
  if (limit?.endsWith("burst")) return `One word was slower than ${limit.replace(/ wpm burst$/, " WPM")}.`;
  if (limit) return `You dropped below ${limit.replace("wpm", "WPM")}.`;
  if (/key/.test(reason)) return "You pressed a wrong key.";
  if (/word/.test(reason)) return "You finished a word with a mistake in it.";
  return fullStop(reason);
}

/**
 * Speed over the run, second by second.
 *
 * Drawn as an inline SVG rather than with a chart library: it is a few paths,
 * and lexis ships no bundler to hide a dependency behind. A step for each
 * second and not a curve, because a second is what was measured. The drawing
 * is one unit wide for each second and stretches to the space there is, while
 * its lines stay two pixels.
 */
function chart(timeline) {
  const height = 100;
  const peak = Math.max(...timeline.map((sample) => sample.raw));
  const max = Math.max(40, peak);
  const y = (value) => (height - (value / max) * height).toFixed(1);

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${timeline.length} ${height}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "tt-chart");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    `Speed per second, peaking at ${Math.round(peak)} words per minute over ${timeline.length} seconds`
  );
  const path = (name, d) => {
    const node = document.createElementNS(svg.namespaceURI, "path");
    node.setAttribute("class", name);
    node.setAttribute("d", d);
    svg.append(node);
  };

  const steps = timeline.map((sample, i) => `V${y(sample.raw)}H${i + 1}`).join("");
  const wrong = timeline.map((sample, i) => ({ ...sample, i })).filter((sample) => sample.errors);
  path("tt-chart-fill", `M0 ${height}${steps}V${height}Z`);
  path("tt-chart-fill tt-chart-error", wrong.map(({ i, raw }) => `M${i} ${height}V${y(raw)}H${i + 1}V${height}Z`).join(""));
  path("tt-chart-line", `M0 ${y(timeline[0].raw)}${steps}`);
  path("tt-chart-line tt-chart-error", wrong.map(({ i, raw }) => `M${i} ${y(raw)}H${i + 1}`).join(""));

  const section = el("section");
  const heading = el("h3", "px-section", "Speed");
  heading.append(el("span", null, `Fastest second: ${Math.round(peak)} WPM`));
  const ends = el("p", "tt-chart-ends");
  ends.setAttribute("aria-hidden", "true");
  ends.append(el("span", null, "Start"), el("span", null, `${timeline.length} s`));
  section.append(heading, svg, ends);
  return wrong.length ? describe(section, { text: "The red seconds have a mistake in them.", icon: "stats" }) : section;
}

/** Every letter of the test, by what became of it. */
function characters(chars) {
  const kinds = [
    ["Correct", chars.correct, "--accent-blue"],
    ["Wrong", chars.incorrect, "--danger"],
    ["Extra", chars.extra, "--line-hover"],
    ["Missed", chars.missed, null],
  ];
  const mark = (color) => {
    const part = el("i", color ? null : "off");
    if (color) part.style.setProperty("--fill", `var(${color})`);
    return part;
  };
  const bar = el("div", "px-bar");
  bar.setAttribute("aria-hidden", "true");
  const list = el("dl", "tt-characters");
  for (const [name, count, color] of kinds) {
    if (count) {
      const part = mark(color);
      part.style.setProperty("--part", count);
      bar.append(part);
    }
    const row = el("div");
    const swatch = el("span", "px-bar");
    swatch.append(mark(color));
    row.append(swatch, el("dt", null, name), el("dd", null, count.toLocaleString()));
    list.append(row);
  }
  const section = el("section");
  section.append(el("h3", "px-section", "Characters"), bar, list);
  return describe(section, {
    text: "Extra letters went past the end of a word. Missed ones were skipped.",
    icon: "stats",
  });
}

/* ---- the filters above the test ---- */

const itemOf = (key) => SETTINGS_ITEMS.find((item) => item.key === key);
const sectionOf = (item) => SETTINGS_SCHEMA.find((section) => section.items.includes(item));

/** What a setting is for, and what the chosen option does. */
function explain(item) {
  const chosen = item.kind === "choice" && item.options.find((option) => option.value === settings[item.key]);
  return { text: item.help, detail: chosen?.help ?? item.detail, icon: sectionOf(item).icon };
}

/** Above the test there is no name beside a choice, so it has to say more. */
const BAR_LABELS = {
  wordSource: { bank: "From my bank", mixed: "Mixed words" },
  quoteSource: { library: "From the library", ai: "Written by AI", both: "Library and AI" },
};

/** What a closed dropdown shows for a choice of several. */
function describeSet(item, chosen) {
  if (chosen.length === item.options.length) return item.key === "quoteKinds" ? "All shelves" : "Any length";
  if (chosen.length === 1) return item.options.find((option) => option.value === chosen[0]).label;
  return `${chosen.length} ${item.key === "quoteKinds" ? "shelves" : "lengths"}`;
}

/**
 * A setting as a dropdown, and how to bring it up to date.
 *
 * It is told about a change rather than built again, because its list can still
 * be open: several lengths and shelves can be on at once, and a list whose
 * button has been replaced belongs to nothing.
 */
function dropdown(item, { labels = {}, panel = false } = {}) {
  const multiple = item.kind === "set";
  const list = item.options.map(({ value, label }) => ({ value, label: labels[value] ?? label }));
  const node = menuButton({
    label: item.label,
    text: "",
    options: list,
    multiple,
    onPick(value) {
      update({ [item.key]: multiple ? toggled(settings[item.key], value) : value }, { panel });
      return settings[item.key];
    },
  });
  const sync = () => {
    const chosen = settings[item.key];
    for (const option of list) option.selected = multiple ? chosen.includes(option.value) : option.value === chosen;
    const text = multiple ? describeSet(item, chosen) : list.find((option) => option.selected).label;
    node.firstChild.textContent = text;
    node.setAttribute("aria-label", `${item.label}: ${text}`);
  };
  return { node, sync };
}

/**
 * Lengths are a set, not a choice: "short or medium" is a perfectly ordinary
 * thing to want, and it is also how the corpus filter is shaped.
 */
function toggled(chosen, value) {
  const next = chosen.includes(value) ? chosen.filter((entry) => entry !== value) : [...chosen, value];
  // Turning the last one off would leave nothing to draw from; read it as
  // "only this one" instead of as an error message.
  return next.length ? next : [value];
}

let filters = { mode: "", sync: [] }; // what the line was built for, and how to update it

/** One line of filters: what this kind of test is most often changed by. */
function renderBar() {
  const bar = $("tt-bar");
  if (!bar) return;
  for (const tab of $("tt-modes").children) markCurrent(tab, tab.dataset.tab === settings.mode);
  if (filters.mode !== settings.mode) {
    filters = { mode: settings.mode, sync: [] };
    bar.dataset.mode = settings.mode;
    bar.replaceChildren(...buildFilters());
  }
  filters.sync.forEach((sync) => sync());
  renderFoot();
}

function buildFilters() {
  const select = (key) => {
    const item = itemOf(key);
    const { node, sync } = dropdown(item, { labels: BAR_LABELS[key] });
    filters.sync.push(sync);
    return describe(node, () => explain(item));
  };
  if (settings.mode === "quote") {
    return ["quoteLengths", "quoteKinds", "quoteSource", "bankFilter"].map(select);
  }
  if (settings.mode === "zen") return [];

  const timed = settings.mode === "time";
  const key = timed ? "time" : "wordCount";
  const presets = el("div", "tt-presets");
  presets.setAttribute("role", "group");
  presets.setAttribute("aria-label", itemOf(key).label);
  for (const value of timed ? TIME_PRESETS : WORD_PRESETS) {
    const preset = button("px-button", String(value));
    preset.setAttribute("aria-label", timed ? `${value} seconds` : `${value} words`);
    preset.addEventListener("click", () => update({ [key]: value }));
    filters.sync.push(() => markCurrent(preset, settings[key] === value));
    presets.append(preset);
  }

  const tile = (name) => {
    const item = itemOf(name);
    const node = button("px-tile px-switch", item.label);
    node.setAttribute("aria-pressed", "false");
    node.addEventListener("click", () => update({ [name]: !settings[name] }));
    filters.sync.push(() => setSwitch(node, settings[name]));
    return node;
  };
  return [presets, select("wordSource"), tile("punctuation"), tile("numbers")];
}

/* ---- the dialogue box ---- */

const SILENT = { text: "", detail: "", icon: "typing" };
let told = SILENT; // what the dialogue box was last told about this view
let offered = ""; // which commands are beside it: "", "retry" or "result"
let verdict = SILENT; // how the last test went

const settingsOpen = () => $("tt-settings")?.hidden === false;
const canAskAi = () => wantsAi() && Boolean(context?.aiReady?.());

/** Is it known yet what there is to type. */
const corpusSettled = () => Boolean(corpus || corpusError) || settings.quoteSource === "ai";

/**
 * The dialogue box and the battle menu beside it, for whatever is on screen.
 *
 * Called after anything that could change what they say, which is often, so both
 * are left alone when it didn't: the box is read out by screen readers.
 */
function renderFoot() {
  stopCountdown();
  if (!active) return;
  if (settingsOpen()) {
    const { blurb, icon } = SETTINGS_SCHEMA.find((section) => section.group === openGroup);
    offer("");
    tell({ text: blurb, detail: "Point at a setting to see what it does.", icon });
  } else if (!$("tt-result").hidden) {
    offer("result");
    tell(verdict);
  } else {
    // Without a passage the button is on the empty stage itself.
    offer(run && canAskAi() && aiState.error ? "retry" : "");
    tell(describeStage());
  }
}

function tell(message) {
  const same = ["text", "detail", "icon"].every((part) => (message[part] ?? "") === (told[part] ?? ""));
  if (same) return;
  told = message;
  say(message.text, message.detail, message.icon);
}

function offer(kind) {
  if (kind === offered) return;
  offered = kind;
  if (kind === "retry") {
    showCommands([
      { label: "Try again now", run: retryAi },
    ]);
  } else if (kind === "result") {
    showCommands([
      {
        label: "Next test",
        run() {
          repeatOf = null;
          nextTest();
        },
      },
      {
        label: "Repeat this one",
        run: () => repeatTest(),
      },
    ]);
  } else {
    showCommands(null);
  }
}

/** What the test will be made of, and what to do about it. */
function describeStage() {
  const start = "The clock starts with your first key.";
  if (settings.mode === "zen") {
    const key = settings.quickRestart === "enter" ? "Shift and Enter" : "Enter";
    return { text: "A blank page takes whatever you type.", detail: `Press ${key} when you are done.`, icon: "typing" };
  }
  if (settings.mode !== "quote") {
    const amount = settings.mode === "time" ? `${settings.time} seconds` : `${settings.wordCount} words`;
    if (settings.wordSource !== "common" && !allBankWords().length) {
      return {
        text: "Your bank is empty, so these are common words.",
        detail: "Add words to your bank to practise them here.",
        icon: "bank",
      };
    }
    const from = { common: "common words", bank: "words from your bank", mixed: "common words and yours" };
    const text =
      settings.mode === "time"
        ? `${amount} of ${from[settings.wordSource]}.`
        : { common: `${settings.wordCount} common words.`, bank: `${amount} from your bank.` }[settings.wordSource] ??
          `${amount}, common ones and yours.`;
    return { text, detail: start, icon: "typing" };
  }

  if (wantsAi()) {
    if (!canAskAi()) {
      return {
        text: "AI passages need an OpenAI or OpenRouter key.",
        detail: `Add one in Settings → AI assist.${settings.quoteSource === "both" ? " Until then, you get the library." : ""}`,
        icon: "key",
      };
    }
    if (aiState.error) {
      const paused = "AI passages are paused.";
      if (!run) return { text: paused, detail: retryNote(), icon: "ai" }; // the stage says why
      return {
        text: fullStop(aiState.error.message ?? aiState.error),
        detail: retryNote() || paused, // both would not fit under a long reason
        icon: "ai",
      };
    }
    if (settings.quoteSource === "ai") {
      return aiState.ready || run
        ? {
            text: targetWords().length ? "A passage written around your words." : "A passage written for you.",
            detail: aiState.ready ? `${aiState.ready} more ${aiState.ready === 1 ? "is" : "are"} ready.` : start,
            icon: "ai",
          }
        : { text: "The AI is writing your first passages…", detail: "The test starts when one is ready.", icon: "ai" };
    }
    const ready = `${plural(aiState.ready, "AI passage")} ${aiState.ready === 1 ? "is" : "are"} ready too.`;
    return describeLibrary(aiState.ready ? ready : "The AI is writing some too.");
  }
  return describeLibrary(start);
}

function describeLibrary(start) {
  if (corpusError) return { text: "The quote library didn’t load.", detail: "Check the connection.", icon: "typing" };
  if (matchCount == null) return { text: "Opening the quote library…", icon: "typing" };
  if (settings.bankFilter === "off") {
    if (!matchCount) return { text: "No passage fits these filters.", detail: "Choose more lengths or shelves.", icon: "typing" };
    return { text: `${plural(matchCount, "passage")} to draw from.`, detail: start, icon: "typing" };
  }
  const words = filterWords();
  if (!words.length) {
    // A filter without words lets everything through, so there is still a passage.
    return {
      text: {
        bank: "Your bank is empty, so any passage can come up.",
        today: "Today’s list is empty, so any passage can come up.",
        due: "No word is due for review, so any passage can come up.",
      }[settings.bankFilter],
      detail: settings.bankFilter === "due" ? start : "Add words to your bank to meet them here.",
      icon: "bank",
    };
  }
  if (!matchCount) {
    return {
      text: `No passage in the library uses ${words.length === 1 ? "that word" : "those words"} at this length.`,
      detail: "Choose more lengths, or let the AI write some.",
      icon: "bank",
    };
  }
  return {
    text: `${matchCount.toLocaleString()} ${matchCount === 1 ? "passage uses" : "passages use"} your words.`,
    // A bag this small starts to repeat itself within a sitting.
    detail: matchCount < 25 ? "The AI can write more of them." : start,
    icon: "bank",
  };
}

/**
 * How long the queue intends to wait before trying again on its own.
 *
 * The prefetcher has always known this — it backs off up to two minutes — and
 * never said so, which left an error sitting on screen looking permanent while
 * a retry was already scheduled. Saying it turns "it broke" into "it is
 * waiting", which are different things to read.
 *
 * It counts down rather than being written once: a number that stops at "in
 * 90 s" and stays there for a minute and a half is a worse lie than no number.
 * In steps of five until the end is near, because the box is also read out.
 */
let countdown = null;

function retryNote() {
  const seconds = Math.ceil((aiState.retryingAt - Date.now()) / 1000);
  if (seconds <= 0) return "";
  if (countdown == null && active) {
    countdown = setTimeout(() => {
      countdown = null;
      if (active) renderFoot();
    }, 1000);
  }
  return `Trying again in ${plural(seconds > 10 ? Math.ceil(seconds / 5) * 5 : seconds, "second")}.`;
}

function stopCountdown() {
  if (countdown != null) clearTimeout(countdown);
  countdown = null;
}

/** Skips the backoff. The queue has always offered this; nothing asked for it. */
function retryAi() {
  aiQueue?.retry();
  waiting = !run;
  // Until there is something to type, the field would only swallow the arrow keys.
  // With a finger it still has to be now, or a phone keeps its keyboard shut.
  if (run || byPointer) focusInput();
}

/* ---- the settings page ---- */

let openGroup = SETTINGS_SCHEMA[0].group;
let rows = { signature: "", sync: [] }; // which rows are drawn, and how to update them

/** Swaps the test for its settings, and back. */
function showSettings(open) {
  $("tt-settings").hidden = !open;
  $("tt-test").hidden = open;
  if (open) {
    $("tt-input").blur();
    renderSettingsPanel();
    renderFoot();
    // The button that had the cursor went away with the test.
    if (!byPointer) placeCursor($("tt-sections").querySelector('[aria-current="true"]'));
    return;
  }
  renderBar();
  // The passage could not be measured while it was hidden.
  remeasure();
  if (run) focusInput();
  else if (!byPointer) placeCursor($("tt-open-settings"));
}

function openSection(group) {
  openGroup = group;
  renderSettingsPanel();
  $("tt-settings").querySelector(".content-scroll").scrollTop = 0;
  renderFoot();
}

function renderSettingsPanel() {
  const panel = $("tt-settings");
  if (!panel || panel.hidden) return;
  for (const tab of $("tt-sections").children) markCurrent(tab, tab.dataset.tab === openGroup);

  const section = SETTINGS_SCHEMA.find(({ group }) => group === openGroup);
  const items = section.items.filter((item) => settingApplies(item, settings));
  // Only a change that brings or hides a row draws them again. The others are
  // written into the rows that are there, so that a slider can be dragged and a
  // click that ends the typing of a number still lands on what it was aimed at.
  const signature = [openGroup, ...items.map((item) => item.key)].join("|");
  if (rows.signature !== signature) {
    rows = { signature, sync: [] };
    const list = $("tt-settings-list");
    redraw(list, () => {
      list.replaceChildren();
      items.forEach((item, i) => {
        if (item.part && item.part !== items[i - 1]?.part) {
          list.append(el("h4", "px-heading row-heading", item.part));
        }
        list.append(settingRow(item));
      });
    });
  }
  rows.sync.forEach((sync) => sync());
}

function settingRow(item) {
  const { node, sync } = controlFor(item);
  rows.sync.push(sync);
  const row = el("div", "px-row");
  row.dataset.key = item.key;
  const info = el("div", "info");
  info.append(button("px-name", item.label));
  const control = el("div", "control");
  control.append(...[node].flat());
  row.append(info, control);
  return describe(row, () => explain(item));
}

/** A setting's control, and how to bring it up to date. */
function controlFor(item) {
  const change = (value) => update({ [item.key]: value }, { panel: true });
  const value = () => settings[item.key];

  if (item.kind === "set") return dropdown(item, { panel: true });

  if (item.kind === "toggle") {
    const node = button("px-switch");
    node.setAttribute("role", "switch");
    node.setAttribute("aria-checked", "false");
    node.setAttribute("aria-label", item.label);
    node.append(el("span"));
    node.addEventListener("click", () => change(!value()));
    return { node, sync: () => setSwitch(node, value()) };
  }

  if (item.kind === "choice") {
    const select = el("select");
    select.setAttribute("aria-label", item.label);
    for (const option of item.options) {
      const choice = el("option", null, option.label);
      choice.value = String(option.value);
      select.append(choice);
    }
    select.addEventListener("change", () => change(select.value));
    const sync = () => { select.value = String(value()); };
    // Arrows are for a few short names. More, or longer ones, get a list.
    const short = item.options.length <= 4 && item.options.every((option) => option.label.length <= 14);
    if (!short) {
      select.className = "px-field";
      return { node: select, sync };
    }
    const arrow = (way) => {
      const node = button(`px-arrow ${way}`);
      node.tabIndex = -1;
      node.setAttribute("aria-label", `${sentence(way)} ${item.label.toLowerCase()}`);
      return node;
    };
    const stepper = el("div", "px-stepper");
    stepper.append(arrow("previous"), select, arrow("next"));
    return { node: stepper, sync };
  }

  const input = el("input", item.slider ? "px-slider" : "px-field numeric");
  input.type = item.slider ? "range" : "number";
  input.min = String(item.min);
  input.max = String(item.max);
  input.step = String(item.step);
  input.setAttribute("aria-label", item.label);
  if (!item.slider) {
    input.inputMode = item.step < 1 ? "decimal" : "numeric";
    input.addEventListener("change", () => change(input.value));
    return { node: input, sync: () => { input.value = String(value()); } };
  }
  const number = el("output");
  input.addEventListener("input", () => change(input.value));
  const sync = () => {
    input.value = String(value());
    input.style.setProperty("--level", `${((value() - item.min) / (item.max - item.min)) * 100}%`);
    number.textContent = `${value()}%`;
  };
  return { node: [input, number], sync };
}

function resetSettings() {
  settings = { ...DEFAULT_TYPING_SETTINGS };
  writeStore(SETTINGS_KEY, settings);
  applyAppearance();
  rebuildPool();
  refreshAiQueue();
  renderSettingsPanel();
  refreshHelp();
  nextTest({ takeFocus: false });
}

/* ---- applying a change ---- */

/**
 * One place where a setting takes effect.
 *
 * Which of the four things has to happen — repaint, refilter, re-queue, or
 * start a different test — depends on what changed, and getting that wrong is
 * how a settings panel ends up either ignoring you or restarting your test
 * because you nudged the font size.
 */
function update(patch, { panel = false } = {}) {
  // Somebody going along the filters with the keyboard is not done with them,
  // and neither is somebody on the settings page.
  const takeFocus = byPointer && !panel;
  const before = settings;
  settings = normalizeTypingSettings({ ...settings, ...patch });
  writeStore(SETTINGS_KEY, settings);

  const changed = (key) => JSON.stringify(before[key]) !== JSON.stringify(settings[key]);

  applyAppearance();

  const poolChanged =
    changed("quoteLengths") || changed("quoteKinds") || changed("bankFilter") || changed("minBankWords");
  if (poolChanged) rebuildPool();
  if (poolChanged || changed("quoteSource") || changed("mode")) refreshAiQueue();

  const needsNewTest =
    changed("mode") ||
    changed("time") ||
    changed("wordCount") ||
    changed("wordSource") ||
    changed("punctuation") ||
    changed("numbers") ||
    changed("quoteSource") ||
    poolChanged ||
    changed("difficulty") ||
    changed("stopOnError") ||
    changed("confidenceMode") ||
    changed("freedomMode") ||
    changed("strictSpace") ||
    changed("quickEnd") ||
    changed("hideExtraLetters") ||
    changed("lazyMode") ||
    changed("minWpm") ||
    changed("minAccuracy") ||
    changed("minBurst");

  if (panel) renderSettingsPanel();
  renderBar();
  refreshHelp();

  if (needsNewTest) {
    repeatOf = null;
    ensureWords().then(() => nextTest({ takeFocus }));
  } else {
    // Appearance only: repaint what is already on screen, keep the run.
    if (run) {
      renderPassage();
      scheduleCaret();
    }
    renderMeter();
    renderKeys();
    if (takeFocus) focusInput();
  }
}

/** Everything that is a CSS variable or a class, rather than a rerun. */
function applyAppearance() {
  const view = $("view-typing");
  if (!view) return;
  view.style.setProperty("--tt-font-size", `${settings.fontSize}rem`);
  view.style.setProperty(
    "--tt-line-width",
    settings.maxLineWidth > 0 ? `${settings.maxLineWidth}ch` : "100%"
  );
  view.style.setProperty(
    "--tt-caret-speed",
    { off: "0ms", slow: "220ms", medium: "120ms", fast: "60ms" }[settings.smoothCaret] ?? "120ms"
  );
  view.style.setProperty("--tt-scroll-speed", settings.smoothLineScroll ? "180ms" : "0ms");
  // Turning the warning off must take down a badge that is already showing.
  if (!settings.capsLockWarning) view.classList.remove("tt-caps");
  view.dataset.caret = settings.caretStyle;
  view.dataset.highlight = settings.highlightMode;
  view.dataset.tape = settings.tapeMode;
  view.classList.toggle("tt-blind", settings.blindMode);
}

/* ---- when the pool is empty ---- */

let emptyReason = ""; // what the empty stage was last drawn for

/** Where the cursor belongs while there is nothing to type: on the way out, if there is one. */
const emptyStop = () => $("tt-empty").querySelector(".px-button") ?? $("tt-empty");

/**
 * The reason there is nothing to type, in the place of the passage.
 *
 * The queue reports every attempt, and most of them end like the one before. The
 * stage is left alone then: drawing it again took "Try again now" from under
 * whoever had the cursor on it, every few seconds.
 */
function renderEmptyPool() {
  const focused = document.activeElement;
  const held = $("tt-stage").contains(focused);
  // The stage has nothing to say about a passage that isn't there. The reason
  // takes its place.
  $("view-typing")?.classList.add("tt-nothing");
  resetMeter();
  $("tt-words").replaceChildren();
  wordNodes = [];

  const empty = $("tt-empty");
  empty.hidden = false;
  const { icon, title, text, retry } = emptyPoolReason();
  const reason = [icon, title, text, Boolean(retry)].join("|");
  if (reason !== emptyReason) {
    emptyReason = reason;
    const image = el("img");
    image.src = `icons/${icon}.svg`;
    image.alt = "";
    const parts = [image, el("h3", null, title), el("p", null, text)];
    // A blank screen whose only escape is a backoff nobody can see is worse
    // than an error: the way out belongs on the screen that has the problem.
    if (retry) {
      const again = button("px-button primary", "Try again now");
      again.addEventListener("click", retry);
      parts.push(again);
    }
    empty.replaceChildren(...parts);
  }

  // The cursor goes from a button that is gone to the one that took its place. In
  // between, the stage itself holds the place, so that the arrow keys go on from
  // there. The field keeps the keyboard until there is something to press.
  const stop = emptyStop();
  if (held || (focused === $("tt-input") && stop !== empty)) placeCursor(stop);
  refreshHelp();
}

/**
 * Why there is nothing to type — which is a few different problems wearing the
 * same blank screen, and only some of them are the typist's to fix.
 */
function emptyPoolReason() {
  const retry = canAskAi() && aiState.error ? retryAi : null;
  if (settings.quoteSource === "ai") {
    if (!canAskAi()) {
      return {
        icon: "key",
        title: "AI passages need a key",
        text: "Add an OpenAI or OpenRouter key in Settings → AI assist, or go back to the library.",
      };
    }
    if (retry) {
      return {
        icon: "ai",
        title: "The AI couldn’t write a passage",
        text: fullStop(aiState.error.message ?? aiState.error),
        retry,
      };
    }
    return {
      icon: "ai",
      title: "Writing your first passages…",
      text: "This only happens once. After it, there is always one waiting.",
    };
  }
  if (corpusError) {
    return {
      icon: "typing",
      title: "The quote library didn’t load",
      text: fullStop(corpusError.message ?? corpusError),
      retry() {
        const takeFocus = byPointer;
        ensureCorpus().then(() => nextTest({ takeFocus }));
      },
    };
  }
  if (settings.bankFilter !== "off" && !filterWords().length) {
    return {
      icon: "bank",
      title: "There are no words to look for",
      text: "Add words to your bank, or choose any passage.",
      retry,
    };
  }
  return {
    icon: "typing",
    title: "No passage fits these filters",
    text:
      settings.bankFilter === "off"
        ? "Choose more lengths or shelves."
        : "Choose more lengths or shelves, or any passage instead of one with your words.",
    retry,
  };
}

/* ---- the keys under the passage ---- */

/** The keys that work the test. Each is a button too, for somebody without them. */
function renderKeys() {
  const foot = $("tt-foot");
  const quick = { tab: "Tab", esc: "Esc", enter: "Enter" }[settings.quickRestart];
  const key = (cap, name, run) => {
    const node = button("px-tile");
    if (cap) node.append(el("kbd", "px-field", cap));
    node.append(el("span", null, name));
    node.addEventListener("click", run);
    return node;
  };

  const keys = [];
  if (settings.mode === "zen") {
    keys.push(key(quick === "Enter" ? "Shift Enter" : "Enter", "Finish", finishZen));
  }
  if (settings.mode === "quote") {
    keys.push(
      key(quick, "Restart", () => repeatTest()),
      key(SKIP_KEY, "New passage", () => { repeatOf = null; nextTest(); })
    );
  } else {
    keys.push(key(quick ?? (settings.mode === "zen" ? "" : SKIP_KEY), "Restart", () => repeatTest()));
  }
  if (quick !== "Esc") {
    keys.push(key("Esc", "Stop typing", leaveKeyboard));
  }
  foot.replaceChildren(...keys);
}

/* ---- sound ---- */

let audio = null;

/**
 * A click, synthesised.
 *
 * No audio files: lexis ships no assets it does not need, and a typing click
 * is a very short burst of filtered noise, which an oscillator and a gain ramp
 * do perfectly well. Created on the first keystroke, because a browser will
 * not let a page make noise before it has been touched.
 */
function playSound() {
  if (!settings.soundOnClick && !settings.soundOnError) return;
  if (!run) return;
  const input = run.typed[run.index] ?? "";
  const expected = run.words[run.index] ?? "";
  // The character just typed, judged on its own: the word may still be wrong
  // from three letters ago, and thudding at every key after one typo is how a
  // sound setting gets turned off within a minute.
  const at = input.length - 1;
  const wrong = at >= 0 && input[at] !== expected[at];
  if (wrong && !settings.soundOnError) return;
  if (!wrong && !settings.soundOnClick) return;

  try {
    audio ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = wrong ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(wrong ? 110 : 660, now);
    const peak = (settings.soundVolume / 100) * (wrong ? 0.16 : 0.06);
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (wrong ? 0.12 : 0.04));
    osc.connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + (wrong ? 0.13 : 0.05));
  } catch {
    /* no audio here; the test is unaffected */
  }
}
