/**
 * The interface. Platform-agnostic: it talks to the shared core through the
 * app service, and to the host (desktop or browser) through a small adapter.
 */

import { aiProvider, aiProviderName, defaultAiModel } from "./core/ai-provider.js";
import { createApp } from "./core/app.js";
import { installBankTools } from "./bank-tools.js";
import { installBankSearch } from "./bank-search.js";
import { preloadBankPdf } from "./core/pdf.js";
import { fetchDefinition } from "./core/dict.js";
import { installWordUpgrades } from "./word-upgrades.js";
import { createSyncController } from "./core/sync-controller.js";
import { absorbImports } from "./core/reconcile.js";
import { isDesktop, createDesktopPlatform } from "./platform/desktop.js";
import { createWebPlatform } from "./platform/web.js";
import { hasVault, unlockVault, createVault, clearVault, updateVault } from "./core/vault.js";
import { cryptoAvailable } from "./core/crypto.js";
import { createMirror, newDeviceId, peerFileName, sealMirror } from "./core/mirror.js";
import {
  foldConflicts,
  loadConflictLog,
  planResolution,
  resolvableConflicts,
  saveConflictLog,
  clearConflictLog,
} from "./core/conflict.js";
import {
  describe,
  forgetHelp,
  installMenu,
  isOn,
  redraw,
  refreshHelp,
  releaseNotice,
  resetMenu,
  resumeNotice,
  say,
  sentence,
  setSwitch,
  showCommands,
} from "./menu.js";
import { closeMenu, installDropdowns, suggest } from "./dropdown.js";
import { installTitleMenu } from "./title-menu.js";
import { installStatsView, renderStatsView } from "./stats-view.js";
import {
  initTypingView,
  installTypingView,
  notifyTypingAiChanged,
  notifyTypingBankChanged,
  renderTypingView,
  suspendTypingView,
} from "./typing-view.js";
import {
  aiEssayReview,
  aiExampleSentences,
  aiNuance,
  aiResolveConflicts,
  aiRootMeaning,
  aiSessionUsage,
  aiSimilarWords,
  aiSpellFix,
  exampleContext,
  fetchKeyInfo,
  fetchModels,
  normalizeModel,
  resetAiSessionUsage,
} from "./core/ai.js";
import {
  clearAiSettings,
  emptyAiSettings,
  loadAiSettings,
  saveAiSettings,
} from "./core/ai-settings.js";

/* ---- tiny DOM helper: everything is textContent, never innerHTML ---- */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const $ = (id) => document.getElementById(id);

/** A button in the house style. `kind` is primary, danger, small or a mix. */
function button(label, onClick, kind = "") {
  const node = el("button", `px-button ${kind}`.trim(), label);
  node.type = "button";
  if (onClick) node.addEventListener("click", onClick);
  return node;
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function isEditingTarget(target = document.activeElement) {
  return Boolean(
    target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName)
  );
}

let platform = null;
let app = null;
let sync = null;
// Held for as long as the app is unlocked: the mirror is sealed with it, and
// so is the conflict log. Never persisted anywhere in this form.
let sessionKey = null;

/**
 * Runs a bank mutation, surfacing failures instead of swallowing them.
 *
 * Every one of these writes to storage, and a write can fail — a full disk, a
 * revoked permission, a locked web platform. Without this the promise rejects
 * into nothing and the interface simply stops responding, which is the worst
 * possible way to tell someone their work isn't being saved.
 */
async function mutate(action) {
  const status = $("save-status");
  try {
    await action();
    status.hidden = true;
  } catch (err) {
    console.error(err);
    // In the dialogue box, where the result of every action is.
    status.textContent = `Couldn’t save that (${String(err.message ?? err)})`;
    status.hidden = false;
  }
}

/* ---- navigation ---- */

installStatsView();
installTypingView();
installDropdowns();
installMenu();
installTitleMenu({ onOpenPlace: (name) => switchView(name) });

const placeLinks = document.querySelectorAll(".sidebar-nav .px-nav");
placeLinks.forEach((link, i) => {
  // Going along the sidebar with the arrow keys clicks each link in turn. That
  // must not hand the keyboard to the typing test on the way past.
  link.addEventListener("click", (event) => switchView(link.dataset.view, { takeFocus: event.isTrusted }));
  link.setAttribute("aria-keyshortcuts", String(i + 1));
});

const aboutDialog = $("about-dialog");
$("about-open").addEventListener("click", () => aboutDialog.showModal());
$("ai-data-open").addEventListener("click", () => $("ai-data-dialog").showModal());
document.querySelectorAll("dialog.pop-up").forEach((dialog) => {
  // The dialog fills the window so that the page dims evenly. A click beside the
  // card is a click on the page behind it.
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const cancelled = dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    if (cancelled) dialog.close();
  });
});

const appFrame = document.querySelector(".app");
const activeView = () => document.querySelector(".view.active")?.id.replace(/^view-/, "");

function switchView(name, { takeFocus = true } = {}) {
  // The gate overlays the app but the keyboard shortcuts still arrive before the
  // app exists.
  if (!app) return;
  // The typing test holds the keyboard while it is on screen. Leaving must
  // hand it back, or “/” and the digit shortcuts stay swallowed by a field
  // nobody can see.
  if (name !== "typing") suspendTypingView();
  placeLinks.forEach((link) => {
    if (link.dataset.view === name) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  });
  document.querySelectorAll(".view").forEach((v) => {
    v.classList.toggle("active", v.id === `view-${name}`);
  });
  // Safari/WKWebView does not always focus clicked buttons on macOS. The
  // field from the previous view must not keep swallowing keyboard shortcuts
  // after its view disappears.
  if (document.activeElement?.closest?.(".view:not(.active), #commands")) {
    document.activeElement.blur();
  }
  // Every place opens at its top, without a cursor and without the last place's
  // commands beside the dialogue box.
  resetMenu();
  $("commands").hidden = true;
  resumeNotice($(`view-${name}`));
  document.querySelectorAll(".view.active .content-scroll").forEach((list) => { list.scrollTop = 0; });
  paintSyncStatus();
  if (name === "bank") renderBank();
  if (name === "today") renderToday();
  if (name === "review") startReview();
  if (name === "stats") renderStatsView(app.getBank());
  if (name === "typing") renderTypingView({ takeFocus });
  if (name === "essay") renderEssay();
  if (name === "sync") renderSync();
  if (name === "settings") {
    renderSettings();
    // Only a deliberate visit opens the AI panel. renderSettings() is also
    // called when a background sync lands, and repainting the panel there
    // would wipe a key the student was halfway through typing.
    openAiPanel();
  }
}

/* ---- the tabs above a page ---- */

function showPanel(id) {
  const panel = $(id);
  const view = panel.closest(".view");
  for (const tab of view.querySelectorAll(".px-tab[data-panel]")) {
    const open = tab.dataset.panel === id;
    if (open) tab.setAttribute("aria-current", "true");
    else tab.removeAttribute("aria-current");
    $(tab.dataset.panel).hidden = !open;
  }
  view.querySelectorAll("[data-tools]").forEach((tools) => { tools.hidden = tools.dataset.tools !== id; });
  view.querySelector(".content-scroll").scrollTop = 0;
}

document.querySelectorAll(".px-tab[data-panel]").forEach((tab) => {
  tab.addEventListener("click", () => {
    showPanel(tab.dataset.panel);
    forgetHelp();
    releaseNotice();
    const view = activeView();
    if (view === "bank") sayBank();
    if (view === "essay") sayEssay();
    if (view === "sync") saySync();
    if (view === "settings") saySettings();
  });
});

// 1–8 jump straight to a view, top to bottom, matching the sidebar. Bare digits
// rather than modifier chords — browsers keep ⌘/Ctrl+digit for their own
// tabs, and bare Space already works this way during review. While the typing
// test has the keyboard these stand aside on their own: isEditingTarget() is
// true of its input, exactly as it is of the essay box.
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.querySelector("dialog[open]")) return;
  if (isEditingTarget()) return;
  if (!$("lookup").hidden) return;
  const digit = /^Digit([1-8])$/.exec(e.code);
  if (!digit) return;
  switchView(placeLinks[Number(digit[1]) - 1].dataset.view);
});

async function refreshCounts() {
  try {
    const words = app.listWords();
    const due = app.dueWords();
    const today = await app.todayList();
    $("count-bank").textContent = words.length || "";
    $("count-review").textContent = due.length || "";
    $("count-today").textContent = today.remaining || "";
    for (const id of ["review-alert", "nav-alert"]) {
      $(id).hidden = !due.length;
      $(id).setAttribute("aria-label", `${plural(due.length, "review")} waiting`);
    }
    if (activeView() === "bank") sayBank();
  } catch {
    /* counts are decorative */
  }
}

/* ---- bank ---- */

/** A word's part of speech is its type, with the color of one. */
const TYPES = {
  noun: "noun", "proper noun": "noun", verb: "verb", adjective: "adjective", adverb: "adverb",
  pronoun: "pronoun", preposition: "preposition", postposition: "preposition", particle: "preposition",
  conjunction: "conjunction", determiner: "determiner", article: "determiner", numeral: "determiner",
  interjection: "interjection", exclamation: "interjection", phrase: "phrase", idiom: "phrase",
  proverb: "phrase", "prepositional phrase": "phrase", prefix: "phrase", suffix: "phrase",
};

function typeNode(pos) {
  const node = el("span", "px-type", sentence(pos));
  node.style.setProperty("--type", `var(--type-${TYPES[String(pos).toLowerCase()] ?? "other"})`);
  return node;
}

const typesOf = (senses) => [...new Set(senses.map((sense) => sense.pos).filter(Boolean))];

/**
 * The numbered meanings. The types head their own meanings only when there is
 * more than one, because the word's row already shows them.
 */
function sensesNode(senses) {
  const list = el("div", "senses");
  const labelled = typesOf(senses).length > 1;
  let last = null;
  senses.forEach((sense, i) => {
    if (labelled && sense.pos !== last) list.append(typeNode(sense.pos));
    last = sense.pos;
    const node = el("div", "sense");
    const text = el("div", "readable");
    text.append(el("p", "sense-def", sense.def));
    if (sense.example) text.append(el("p", "sense-example", `“${sense.example}”`));
    node.append(el("span", "sense-num", `${i + 1}`), text);
    list.append(node);
  });
  return list;
}

function synonymsNode(word) {
  const node = el("div", "synonyms");
  node.append(
    el("h4", "px-heading", "Suggested for essays"),
    el("p", "readable", word.synonyms.map((s) => s.word).join(" · "))
  );
  return node;
}

/** A link that opens the browser, for the dictionary's own page. */
function sourceLink(label, url) {
  const node = el("button", "px-link out", label);
  node.type = "button";
  node.addEventListener("click", () => platform.openUrl(url));
  return node;
}

function dueLabel(word) {
  const due = new Date(`${word.srs.due}T00:00:00`);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const days = Math.round((due - now) / 86400000);
  if (days <= 0) return { text: "Due now", urgent: true };
  if (days === 1) return { text: "Due tomorrow", urgent: false };
  return { text: `Due in ${days} days`, urgent: false };
}

const expandedWords = new Set();

function practiceFacts(word) {
  const practised = word.times_used ? `Practised ${plural(word.times_used, "time")}` : "Not practised yet";
  const used = word.essay_uses
    ? `used in essays ${plural(word.essay_uses, "time")}`
    : "not used in an essay yet";
  return `${practised}, ${used}.`;
}

function entryNode(word) {
  const wrap = el("article", "entry");
  wrap.dataset.key = word.word;
  const head = el("button", "entry-head px-row");
  head.type = "button";
  const info = el("span", "info");
  const name = el("span", "px-name headword", word.word);
  name.dataset.word = word.word; // keeps room for the bold the cursor brings
  info.append(name);
  if (word.phonetic) info.append(el("span", "phonetic", word.phonetic));
  const types = typesOf(word.senses);
  types.slice(0, 3).forEach((pos) => info.append(typeNode(pos)));
  // Open, a word with several types shows each over its own meanings instead.
  wrap.classList.toggle("mixed", types.length > 1);
  const due = dueLabel(word);
  head.append(info, el("span", `entry-due${due.urgent ? " due-now" : ""}`, due.text));
  // Pointing at a word reads it, like the entry of a Pokémon in the Ankidex. An open
  // one can be read where it is.
  describe(head, () => (expandedWords.has(word.word) ? null : {
    text: word.senses[0]?.def ?? "",
    detail: practiceFacts(word),
    icon: "bank",
  }));
  wrap.append(head);

  const body = el("div", "entry-body");
  body.hidden = !expandedWords.has(word.word);
  head.setAttribute("aria-expanded", String(!body.hidden));
  // A collapsed bank needs only its headwords. Definitions, synonyms, source
  // links and AI drawers can be thousands of hidden nodes in a mature bank;
  // build them together on first expansion instead of at startup/every sort.
  let bodyBuilt = false;
  const ensureBody = () => {
    if (bodyBuilt) return;
    bodyBuilt = true;
    body.append(sensesNode(word.senses));
    if (word.synonyms.length) body.append(synonymsNode(word));

    const foot = el("div", "entry-foot");
    const links = el("div", "entry-links");
    links.append(el("span", "muted", word.source), sourceLink("View definition", word.source_url));
    if (word.clarification_url) links.append(sourceLink("View clarification", word.clarification_url));
    const actions = el("div", "entry-actions");
    actions.append(
      describe(
        button("Remove", () =>
          mutate(async () => {
            await app.deleteWord(word.word);
            expandedWords.delete(word.word);
            renderBank();
            refreshCounts();
          }), "danger small"),
        {
          text: `Take “${word.word}” out of your bank.`,
          detail: "What you did with it stays in your stats.",
          icon: "bank",
        }
      )
    );
    foot.append(links, actions);
    body.append(foot);
    attachWordTools(word.word, foot, actions);
  };
  if (!body.hidden) ensureBody();
  wrap.append(body);

  head.addEventListener("click", () => {
    body.hidden = !body.hidden;
    head.setAttribute("aria-expanded", String(!body.hidden));
    if (body.hidden) {
      expandedWords.delete(word.word);
    } else {
      expandedWords.add(word.word);
      ensureBody();
    }
    refreshHelp();
  });
  return wrap;
}

/** What the dialogue box says in the bank while nothing has the cursor. */
function sayBank() {
  if (!$("bank-upgrades").hidden) {
    say(
      "Type a simple word to find stronger ones for your essay.",
      "Meanings can differ, so read the definition before you choose.",
      "essay"
    );
    return;
  }
  const words = app.listWords().length;
  if (!words) {
    say("You can add several words at once. Separate them with spaces.", "Press / to look a word up without adding it.", "bank");
    return;
  }
  const due = app.dueWords().length;
  say(
    due
      ? `${plural(due, "word")} in your bank ${due === 1 ? "is" : "are"} due for review.`
      : "Nothing in your bank is due for review.",
    "Point at a word to read its meaning, or open it to see everything.",
    "bank"
  );
}

const bankTools = installBankTools({
  getWords: () => app?.listWords() ?? [],
  getAiSettings: () => aiSettings,
  onChange: () => { if (app) renderBank(); },
  savePdf: (bytes, filename) => platform.savePdf(bytes, filename),
});
const bankSearch = installBankSearch({
  onChange: () => { if (app) renderBank(); },
});
// Warm local PDF assets while the app starts so its first export can work
// after disconnecting. A failed preload is retried by the export action.
preloadBankPdf().catch(() => {});

async function renderBank() {
  const words = bankTools.displayWords();
  const matches = bankSearch.filterWords(words);
  const liveWords = new Set(words.map((word) => word.word));
  for (const word of expandedWords) {
    if (!liveWords.has(word)) expandedWords.delete(word);
  }
  // A removed word's drawer state is meaningless, so it goes with the word.
  // The cached answers behind it stay: re-adding the word should not have to
  // pay for them a second time.
  for (const key of aiOpenDrawers) {
    const word = key.slice(0, key.indexOf("\u0000"));
    if (!liveWords.has(word)) aiOpenDrawers.delete(key);
  }
  const list = $("word-list");
  redraw(list, () => {
    list.replaceChildren(...matches.map(entryNode));
    if (words.length && !matches.length) list.append(el("p", "none", $("bank-search-status").textContent));
  });
  $("bank-empty").hidden = words.length > 0;

  const guide = $("guide-words");
  if (matches.length >= 2) {
    const names = new Set(matches.map((word) => word.word));
    const alpha = app.listWords("word-asc").filter((w) => names.has(w.word)).map((w) => w.word);
    guide.textContent = `${alpha[0]} — ${alpha[alpha.length - 1]}`;
    guide.hidden = false;
  } else {
    guide.hidden = true;
  }
  refreshCounts();
}

const addForm = $("add-form");
const addInput = $("add-input");
const addStatus = $("add-status");

addInput.addEventListener("input", () => {
  addStatus.hidden = true;
  addStatus.classList.remove("error");
});

/**
 * Everything that happened, in the order it happened to the words as typed:
 * what went in, what was corrected on the way, what a model had to write out,
 * and what could not be found at all. A batch is no longer all-or-nothing, so
 * "added ‘x’" on its own would be a half-truth whenever anything else
 * occurred.
 */
function describeAddition(result) {
  const added = result.added ?? result.batch ?? [result];
  const notes = [];
  if (added.length) notes.push(`added ${added.map((entry) => `“${entry.word}”`).join(", ")}`);
  for (const fix of result.corrected ?? []) {
    notes.push(
      fix.by === "ai"
        ? `ai corrected “${fix.typed}” to “${fix.word}”`
        : `“${fix.typed}” is a misspelling of “${fix.word}”`
    );
  }
  for (const rewrite of result.written ?? []) {
    notes.push(`ai wrote out “${rewrite.word}” from “${rewrite.root}”`);
  }
  for (const failure of result.failed ?? []) notes.push(failure.message);
  return notes.map((note) => `${sentence(note).replace(/\.$/, "")}.`).join(" ");
}

addForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const word = addInput.value.trim();
  if (!word) return;
  addInput.disabled = true;
  $("add-submit").disabled = true;
  addStatus.hidden = false;
  addStatus.classList.remove("error");
  addStatus.textContent = `finding “${word.toLowerCase()}”…`;
  try {
    // A rescue inside the add can have a model thinking for half a minute.
    // Left saying "finding “recieve”…" for all of it, that reads as a hang on
    // a lookup which has in fact already failed and is being repaired. The
    // channel travels with the call, so a second add started elsewhere cannot
    // narrate into this line.
    const result = await app.addWord(word, {
      onProgress: (text) => {
        addStatus.textContent = text;
      },
    });
    const addedEntries = result.added ?? result.batch ?? [result];
    for (const entry of addedEntries) expandedWords.add(entry.word);
    addInput.value = "";
    await renderBank();
    addStatus.textContent = describeAddition(result);
    // Something in there did not work, even though something else did.
    addStatus.classList.toggle("error", (result.failed ?? []).length > 0);
    addStatus.hidden = false;
  } catch (err) {
    addStatus.textContent = String(err.message ?? err);
    addStatus.classList.add("error");
  } finally {
    addInput.disabled = false;
    $("add-submit").disabled = false;
    addInput.focus();
  }
});

/* ---- today ---- */

let todayRenderRequest = 0;

async function renderToday() {
  const request = ++todayRenderRequest;
  const view = await app.todayList();
  if (request !== todayRenderRequest) return;
  drawToday(view);

  // Stored entries are useful even when the lexical APIs are slow or offline.
  // Paint them first, then replace only this still-current render if an older
  // opaque definition can be clarified in the background. This second call can
  // persist an upgrade, so route failures through the normal save-error UI.
  await mutate(async () => {
    const clarified = await app.todayList({ clarifyDefinitions: true });
    if (request === todayRenderRequest) drawToday(clarified);
  });
}

function drawToday(view) {
  const date = new Date(`${view.date}T00:00:00`);
  $("today-date").textContent = date.toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  $("today-empty").hidden = view.items.length > 0;

  const batch = plural(view.next_batch_size, "word");
  const refresh = $("today-refresh");
  refresh.disabled = !view.can_refresh;
  refresh.dataset.can = view.can_refresh ? "refresh" : "";
  describe(refresh, {
    text: `Swap this list for another ${plural(view.target, "word")}.`,
    detail: "Words you have already used stay used.",
    icon: "today",
  });

  const used = view.items.length - view.remaining;
  const progress = $("today-progress");
  progress.hidden = !view.items.length;
  progress.querySelector(".px-meter").style.setProperty(
    "--level",
    `${view.items.length ? (used / view.items.length) * 100 : 0}%`
  );
  $("today-count").textContent = `${used} of ${view.items.length} used`;

  const done = view.items.length > 0 && view.remaining === 0;
  if (activeView() === "today") {
    showCommands(done && view.can_expand ? [{
      label: `Take another ${view.next_batch_size}`,
      run: takeAnotherBatch,
    }] : null);
    if (!view.items.length) say("Words that are due come first.", "Press 1 to open your bank and add some.", "today");
    else if (done) {
      say(
        `You used all ${plural(view.completed_today, "word")} today.`,
        view.can_expand
          ? `Take another ${batch} when you’re ready.`
          : "Your writing did the remembering.",
        "today"
      );
    } else {
      say(
        "Work these words into today’s writing.",
        "Mark one as used and it comes back when it is due again.",
        "today"
      );
    }
  }

  const list = $("today-list");
  redraw(list, () => list.replaceChildren(...view.items.map(todayRow)));
  if (done) {
    // The list is finished, which matters more than its last word.
    forgetHelp();
    refreshHelp();
  }
}

function todayRow(item) {
  const row = el("div", "px-row");
  row.dataset.key = item.word;
  const info = el("div", "info");
  const name = el("button", "px-name stacked");
  name.type = "button";
  name.append(el("span", null, item.word), el("span", "detail", item.def));
  info.append(name);

  const tick = el("button", "px-switch");
  tick.type = "button";
  tick.setAttribute("aria-label", `${item.word} used today`);
  tick.setAttribute("aria-pressed", String(item.ticked));
  tick.append(el("span"));
  setSwitch(tick, item.ticked, ["Used", "Not yet"]);
  tick.addEventListener("click", () => {
    tick.disabled = true;
    mutate(async () => {
      try {
        await app.tickWord(item.word, !item.ticked);
        await renderToday();
        await refreshCounts();
      } finally {
        // A failed save keeps the original row on screen for a retry.
        if (tick.isConnected) tick.disabled = false;
      }
    });
  });
  const control = el("div", "control");
  control.append(tick);
  row.append(info, control);
  // Only a meaning that doesn't fit in its row has more to say.
  return describe(row, () => {
    const def = name.lastElementChild;
    const cut = def.scrollWidth > def.clientWidth + 1 || def.scrollHeight > def.clientHeight + 1;
    return cut ? { text: sentence(item.def), icon: "today" } : null;
  });
}

$("today-refresh").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  await mutate(async () => {
    await app.refreshTodayList();
    await renderToday();
    await refreshCounts();
  });
  // A failed save leaves the button in place; let the user retry. A successful
  // render decides whether another rotation is possible.
  if (button.isConnected && button.dataset.can) button.disabled = false;
});

async function takeAnotherBatch(event) {
  const button = event.currentTarget;
  button.disabled = true;
  await mutate(async () => {
    await app.expandTodayList();
    await renderToday();
    await refreshCounts();
  });
  // On failure the existing completed batch is still visible and expandable.
  if (button.isConnected) button.disabled = false;
}

/* ---- review ---- */

let queue = [];
let reviewed = 0;
let reviewSaving = false;
let currentReveal = null;
let gradeButtons = [];
let gradeList = null; // the commands of the card being graded

/** Too soon after turning a card to be an answer: the second half of a double tap. */
const ANSWER_GUARD_MS = 250;

const GRADES = [
  { grade: "again", label: "Again" },
  { grade: "hard", label: "Hard" },
  { grade: "good", label: "Good" },
  { grade: "easy", label: "Easy" },
];

function startReview() {
  // Keep the pending card and its disabled buttons when navigation returns
  // here before a save finishes. Rebuilding it would accept a second grade.
  if (reviewSaving) {
    $("commands").replaceChildren(gradeList);
    $("commands").hidden = false;
    askForGrade();
    return;
  }
  queue = app.dueWords();
  reviewed = 0;
  renderCard();
}

function askForGrade() {
  forgetHelp();
  say("How well did you know it?", "Your answer decides when the word comes back.", "review");
}

function renderCard() {
  const area = $("review-area");
  // A save can finish after the view was left. The card is ready for the way
  // back, but the dialogue box and its commands belong to another place now.
  const here = activeView() === "review";
  const total = reviewed + queue.length;
  $("review-progress").hidden = !queue.length;
  $("review-count").textContent = `${reviewed + 1} of ${total}`;
  $("review-progress").querySelector(".px-meter").style.setProperty(
    "--level",
    `${total ? (reviewed / total) * 100 : 0}%`
  );
  area.closest(".content-scroll").scrollTop = 0;

  if (!queue.length) {
    // Nothing left to turn over, so space must not still be reaching into the
    // last card's closure — it belonged to a stage that has been replaced.
    currentReveal = null;
    const done = el("div", "empty-state");
    const image = el("img");
    image.src = `icons/${reviewed ? "best" : "review"}.svg`;
    image.alt = "";
    done.append(
      image,
      el("h3", null, reviewed ? `${plural(reviewed, "word")} reviewed` : "Nothing is due"),
      el("p", null, reviewed ? "Come back tomorrow." : "Words return here when it is time to see them again.")
    );
    area.replaceChildren(done);
    if (here) {
      showCommands(null);
      say(
        reviewed ? "That was the last card." : "Practise in the meantime with today’s list or a typing test.",
        reviewed ? "Words that you grade higher stay away longer." : "Press 2 or 4 to open them.",
        "review"
      );
    }
    refreshCounts();
    return;
  }

  const word = queue[0];
  const stage = el("div", "review-stage");
  const front = el("div", "card-front");
  front.append(el("p", "card-word", word.word));
  if (word.phonetic) front.append(el("p", "phonetic", word.phonetic));
  stage.append(front);
  area.replaceChildren(stage);

  let revealed = false;
  let revealedAt = 0;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    revealedAt = performance.now();
    currentReveal = null;
    stage.classList.add("revealed");
    const back = el("div", "card-back");
    const types = typesOf(word.senses);
    if (types.length === 1) front.append(typeNode(types[0]));
    back.append(sensesNode(word.senses));
    if (word.synonyms.length) back.append(synonymsNode(word));
    stage.append(back);

    gradeButtons = showCommands(
      GRADES.map(({ grade, label }) => ({
        label,
        run(event) {
          // The key that turned the card must not also answer it.
          if (event?.isTrusted && performance.now() - revealedAt < ANSWER_GUARD_MS) return;
          gradeCard(word, grade);
        },
      })),
      { className: "grade-row grid", label: "How well did you know it?", prefer: 2 }
    );
    gradeList = $("commands").firstElementChild;
    askForGrade();
  };

  stage.addEventListener("click", reveal);
  stage.tabIndex = -1;
  currentReveal = reveal;
  if (!here) return;
  forgetHelp();
  showCommands([{ label: "Show answer", run: reveal }]);
  say(`Do you remember what “${word.word}” means?`, "Click the card, or press Space, to find out.", "review");
}

function gradeCard(word, grade) {
  if (reviewSaving) return;
  reviewSaving = true;
  const buttons = gradeButtons;
  buttons.forEach((choice) => { choice.disabled = true; });
  mutate(async () => {
    try {
      await app.gradeWord(word.word, grade);
      queue.shift();
      if (grade === "again") queue.push(word); // Anki-style: lapses return this session
      reviewed += 1;
      renderCard();
    } catch (err) {
      buttons.forEach((choice) => { choice.disabled = false; });
      throw err;
    } finally {
      reviewSaving = false;
    }
  });
}

document.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.repeat) return;
  if (document.querySelector("dialog[open]")) return;
  if (activeView() !== "review" || isEditingTarget() || !$("lookup").hidden) return;
  if (currentReveal) {
    e.preventDefault();
    currentReveal();
  } else if (!document.activeElement?.closest?.("#commands")) {
    // The card is already turned. Space on the link that opened this view would
    // start the session again.
    e.preventDefault();
  }
});

/* ---- essay ---- */

const essayText = $("essay-text");
const essayCount = $("essay-count");

// The draft survives restarts (including update relaunches).
//
// On the desktop it persists; in the browser it lives in sessionStorage
// instead, so an unfinished essay isn't left in plaintext on a shared or
// borrowed computer after the tab closes. Everything else the web build
// stores is encrypted, and the draft shouldn't be the exception.
const DRAFT_KEY = "lexis-essay-draft";

function draftStore() {
  return platform?.kind === "web" ? sessionStorage : localStorage;
}

function saveEssayDraft() {
  try {
    draftStore().setItem(DRAFT_KEY, essayText.value);
  } catch {
    /* storage full or unavailable — the draft simply isn't kept */
  }
}

function loadEssayDraft() {
  try {
    return draftStore().getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
}

function updateEssayCount() {
  const n = essayText.value.split(/\s+/).filter(Boolean).length;
  essayCount.textContent = n ? plural(n, "word") : "";
}

function sayEssay() {
  showCommands(null);
  if (!$("essay-report").hidden) {
    askToLog();
    return;
  }
  if (!$("ai-review-output").hidden) {
    say("This is advice, not a mark.", "Your teacher decides what counts.", "ai");
    return;
  }
  say(
    "Paste a draft to see which of your words it uses.",
    "It is read on this device and never uploaded.",
    "essay"
  );
}

function renderEssay() {
  updateEssayCount();
  sayEssay();
}

function essayStatus(text, isError = false) {
  const status = $("essay-status");
  status.textContent = text;
  status.classList.toggle("error", isError);
  status.hidden = !text;
}

/** Opens a report beside the draft. The tabs appear with the first one. */
function openReport(id) {
  $("essay-tabs").hidden = false;
  document.querySelector(`#essay-tabs [data-panel="${id}"]`).hidden = false;
  showPanel(id);
  // Feedback can arrive while another view has the dialogue box and its commands.
  if (activeView() !== "essay") return;
  forgetHelp();
  sayEssay();
}

function clearEssayReport() {
  $("essay-report").replaceChildren();
  loggable = null;
  essayStatus(""); // whatever it says is about the draft as it was
  // The AI review reads the same draft, so it is equally stale the moment the
  // draft moves — and so is any review still in flight. Bumping the sequence
  // here is what actually discards that one: without it, feedback on the text
  // the student has since rewritten would land in this freshly emptied panel.
  aiSeq++;
  $("ai-review-output").replaceChildren();
  if ($("essay-tabs").hidden) return;
  $("essay-tabs").hidden = true;
  document.querySelectorAll("#essay-tabs [data-panel]").forEach((tab) => {
    tab.hidden = tab.dataset.panel !== "essay-draft";
  });
  showPanel("essay-draft");
  if (activeView() === "essay") sayEssay();
}

essayText.addEventListener("input", () => {
  updateEssayCount();
  saveEssayDraft();
  clearEssayReport();
});

$("essay-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  essayText.value = await file.text();
  updateEssayCount();
  saveEssayDraft();
  clearEssayReport();
  e.target.value = ""; // so the same file can be opened again after an edit
});
$("essay-open").addEventListener("click", () => $("essay-file").click());

/** A number over its name, for what can be read but not changed. */
function factNode(value, name) {
  const node = el("div", "fact");
  node.append(el("dd", null, String(value)), el("dt", null, name));
  return node;
}

/** The checked draft while its uses can still be logged, or null. */
let loggable = null;
let logging = false;

$("essay-check").addEventListener("click", () => {
  const text = essayText.value;
  if (!text.trim()) {
    essayStatus("There is nothing to check yet. Paste your essay first.", true);
    essayText.focus();
    return;
  }
  if (!$("essay-ai-review").disabled) essayStatus(""); // unless AI is still reading
  const report = app.analyzeEssay(text);
  const out = $("essay-report");
  out.replaceChildren();

  const facts = el("dl", "facts");
  facts.append(
    factNode(report.essay_words.toLocaleString(), "Words read"),
    factNode(`${report.used.length} of ${report.bank_size}`, "Bank words used"),
    factNode(report.used.reduce((sum, u) => sum + u.count, 0), "Uses in all")
  );
  out.append(facts);

  if (report.used.length) {
    const table = el("table", "px-table report-table");
    const head = el("tr");
    [["Word"], ["In your draft"], ["Uses", "number"]].forEach(([name, className]) => {
      const cell = el("th", className, name);
      cell.scope = "col";
      head.append(cell);
    });
    const body = el("tbody");
    report.used.forEach((u) => {
      const row = el("tr");
      const word = el("td", "report-word");
      word.append(el("span", "headword", u.word));
      if (u.in_today) word.append(el("span", "px-tag", "On today’s list"));
      if (u.overused) word.append(el("span", "px-tag", "Overused"));
      const lines = el("td", "readable");
      u.sentences.forEach((line) => lines.append(el("p", "report-sentence", line)));
      row.append(word, lines, el("td", "number", String(u.count)));
      body.append(row);
    });
    const thead = el("thead");
    thead.append(head);
    table.append(thead, body);
    out.append(table);
  }

  const notes = el("ul", "notes");
  report.notes.forEach((n) => notes.append(el("li", null, sentence(n))));
  if (report.unused_today.length) {
    notes.append(el("li", null, `Still unused from today’s list: ${report.unused_today.join(", ")}.`));
  }
  if (notes.childElementCount) out.append(el("h3", "px-section", "Worth a look"), notes);

  loggable = report.used.length ? { text, report } : null;
  openReport("essay-report");
});

/** The question under a report: whether its uses count. */
function askToLog() {
  const back = { label: "Back to draft", run: () => {
    showPanel("essay-draft");
    releaseNotice();
    sayEssay();
    essayText.focus();
  } };
  if (!loggable) {
    say(
      $("essay-report").querySelector(".px-table")
        ? "These uses are in each word’s total."
        : "None of your bank words are in this draft yet.",
      $("essay-report").querySelector(".px-table") ? "" : "Today’s list is a good place to start.",
      "essay"
    );
    showCommands([back]);
    return;
  }
  const today = loggable.report.used.some((u) => u.in_today);
  say(
    `You used ${plural(loggable.report.used.length, "bank word")}. Log ${loggable.report.used.length === 1 ? "it" : "them"}?`,
    today ? "Today’s words are marked as used too." : "Each use counts towards its word’s total.",
    "essay"
  );
  const [log] = showCommands([
    {
      label: "Log uses",
      run: () => {
        const { text } = loggable;
        logging = true;
        log.disabled = true;
        mutate(async () => {
          try {
            const result = await app.logEssay(text);
            // Only once: the draft has to change before it can be logged again.
            loggable = null;
            if (activeView() === "essay" && !$("essay-report").hidden) sayEssay();
            essayStatus(
              result.practised_today
                ? "Every match is logged, and today’s words are marked as used."
                : "Every match is logged."
            );
            await refreshCounts();
          } finally {
            logging = false;
            if (log.isConnected) log.disabled = false;
          }
        });
      },
    },
    back,
  ]);
  // Coming back to the report while a save is under way must not offer it twice.
  log.disabled = logging;
}

/* ---- AI essay review ---- */

$("essay-ai-review").addEventListener("click", async () => {
  const text = essayText.value;
  if (!text.trim()) {
    essayStatus("There is nothing to read yet. Paste your essay first.", true);
    essayText.focus();
    return;
  }
  if (!aiReady()) {
    essayStatus("Add your OpenAI or OpenRouter key in Settings → AI assist first.", true);
    return;
  }

  const seq = ++aiSeq;
  const ask = $("essay-ai-review");
  ask.disabled = true;
  essayStatus("AI is reading your draft…");

  try {
    // The bank's headwords ride along so the tutor can point at openings for
    // the student's own vocabulary; the draft itself is the payload.
    const review = await aiEssayReview(aiSettings, {
      essay: text,
      bankWords: app.listWords().map((w) => w.word),
    });
    if (seq !== aiSeq) return; // the draft moved, or a newer review superseded this
    essayStatus("");
    renderAiReview(review);
  } catch (err) {
    console.error(err);
    if (seq !== aiSeq) return;
    essayStatus(String(err.message ?? err), true);
  } finally {
    ask.disabled = false;
    // A draft that moved on takes its unfinished review's status with it.
    if (seq !== aiSeq) essayStatus("");
  }
});

function renderAiReview(review) {
  const out = $("ai-review-output");
  out.replaceChildren();
  const part = (title, ...nodes) => {
    const block = el("section", "review-part");
    block.append(el("h3", "px-section", title), ...nodes);
    out.append(block);
  };

  if (review.summary) part("How it reads", el("p", "prose readable", review.summary));
  if (review.strengths.length) {
    const list = el("ul", "notes readable");
    review.strengths.forEach((s) => list.append(el("li", null, s)));
    part("Already working", list);
  }
  if (review.improvements.length) {
    part("What would lift it most", ...review.improvements.map((imp) => {
      const row = el("div", "improvement readable");
      row.append(el("h4", null, sentence(imp.title || "improvement")));
      if (imp.detail) row.append(el("p", null, imp.detail));
      return row;
    }));
  }
  if (review.focus.length) part("Practise next", el("p", "prose readable", review.focus.join(" · ")));
  openReport("ai-review-output");
}

/* ---- quick lookup ----
   A definition without commitment: “/” (or ⌘K) opens a small overlay that
   fetches the meaning of any word, with the option to bank it after all. */

const lookupBox = $("lookup");
const lookupInput = $("lookup-input");
const lookupStatus = $("lookup-status");
const lookupResult = $("lookup-result");
let lookupSeq = 0; // a stale response must not overwrite a newer one
let lookupReturnFocus = null;

lookupInput.addEventListener("input", () => {
  // Changing the query withdraws the old result and any request still in flight.
  lookupSeq++;
  lookupResult.replaceChildren();
  lookupStatus.hidden = true;
  lookupStatus.classList.remove("error");
});

function openLookup() {
  // Same guard as the rail: on the web the gate may still be up.
  if (!app) return;
  closeMenu(true); // an open list would take the focus with it when it goes
  if (lookupBox.hidden) lookupReturnFocus = document.activeElement;
  lookupBox.hidden = false;
  appFrame.inert = true; // the arrow keys and Tab stay in the pop-up
  lookupInput.focus();
  lookupInput.select();
}

function closeLookup() {
  lookupBox.hidden = true;
  appFrame.inert = false;
  // Hiding a focused overlay otherwise leaves its input owning “/” and the
  // view shortcuts. Restore the editor/button that opened it when possible.
  if (lookupBox.contains(document.activeElement)) document.activeElement.blur();
  if (lookupReturnFocus?.isConnected &&
      !lookupReturnFocus.closest?.("[hidden], .view:not(.active)")) {
    lookupReturnFocus.focus();
  }
  lookupReturnFocus = null;
}

$("rail-lookup").setAttribute("aria-keyshortcuts", "/ Meta+K Control+K");
$("rail-lookup").addEventListener("click", openLookup);

lookupBox.addEventListener("click", (e) => {
  if (e.target === lookupBox) closeLookup();
});

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
  if (document.querySelector("dialog[open]")) return;
  const typing = isEditingTarget();
  // The Bank deliberately focuses this empty field at launch. “/” cannot be
  // part of a bank word, so it can still open lookup there; drafts and words
  // already being typed keep every keystroke.
  const emptyAddField = document.activeElement === addInput && addInput.value === "";
  const slash = e.key === "/" && (!typing || emptyAddField) &&
    !e.metaKey && !e.ctrlKey && !e.altKey;
  const commandK = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) &&
    !e.altKey && !e.shiftKey;
  if ((slash || commandK) && app) {
    e.preventDefault();
    if (!e.repeat) openLookup();
  } else if (e.key === "Escape" && !lookupBox.hidden) {
    e.preventDefault();
    closeLookup();
  }
});

$("lookup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const word = lookupInput.value.trim().toLowerCase();
  if (!word) return;
  const seq = ++lookupSeq;
  lookupResult.replaceChildren();
  lookupStatus.hidden = false;
  lookupStatus.classList.remove("error");
  lookupStatus.textContent = `Finding “${word}”…`;
  try {
    const dict = await fetchDefinition(word);
    if (seq !== lookupSeq) return;
    lookupStatus.hidden = true;
    renderLookupResult(word, dict);
  } catch (err) {
    if (seq !== lookupSeq) return;
    lookupStatus.textContent = sentence(err.message ?? err);
    lookupStatus.classList.add("error");
  }
});

function renderLookupResult(word, dict) {
  lookupResult.replaceChildren();
  lookupResult.scrollTop = 0;

  const head = el("div", "lookup-word");
  head.append(el("h2", "headword", word));
  if (dict.phonetic) head.append(el("span", "phonetic", dict.phonetic));
  const types = typesOf(dict.senses);
  if (types.length === 1) head.append(typeNode(types[0]));
  lookupResult.append(head, sensesNode(dict.senses));

  const foot = el("div", "entry-foot");
  const links = el("div", "entry-links");
  links.append(el("span", "muted", dict.source), sourceLink("View definition", dict.source_url));
  if (dict.clarification_url) links.append(sourceLink("View clarification", dict.clarification_url));
  const actions = el("div", "entry-actions");
  foot.append(links, actions);

  const banked = () => el("span", "px-tag", "In your bank");
  if (app.listWords().some((w) => w.word === word)) {
    actions.append(banked());
  } else {
    const add = button("Add to bank", async () => {
      const seq = lookupSeq;
      add.disabled = true;
      lookupStatus.hidden = false;
      lookupStatus.classList.remove("error");
      lookupStatus.textContent = `Adding “${word}”…`;
      try {
        // A misspelling is banked under the word it was a misspelling of, and
        // a signpost definition may have been written out on the way in — so
        // the message names what actually went in rather than what was read
        // on screen.
        const result = await app.addWord(word, {
          onProgress: (text) => {
            if (seq === lookupSeq) lookupStatus.textContent = sentence(text);
          },
        });
        const stored = result.word;
        expandedWords.add(stored);
        await renderBank();
        if (seq !== lookupSeq) return;
        lookupStatus.textContent = [
          stored === word
            ? `“${word}” is in your bank now.`
            : `“${word}” is a misspelling of “${stored}”, which is in your bank now.`,
          ...(result.written ?? []).map(
            (rewrite) => `AI wrote out its definition from “${rewrite.root}”.`
          ),
        ].join(" ");
        add.replaceWith(banked());
        lookupInput.focus();
      } catch (err) {
        if (seq !== lookupSeq) return;
        lookupStatus.textContent = sentence(err.message ?? err);
        lookupStatus.classList.add("error");
        add.disabled = false;
      }
    }, "primary small");
    actions.append(add);
  }
  lookupResult.append(foot);
  attachWordTools(word, foot, actions);
}

installWordUpgrades({
  onLookup(word) {
    lookupInput.value = word;
    lookupInput.dispatchEvent(new Event("input", { bubbles: true }));
    openLookup();
    $("lookup-form").requestSubmit();
  },
});

/* ---- sync view ---- */

function renderSync() {
  const connected = Boolean(sync?.enabled);
  // Desktop can be configured-but-locked: settings exist, password not yet given.
  const locked = Boolean(desktopUnlockForm);
  $("sync-connected").hidden = !connected;
  $("sync-tabs").hidden = !connected;
  $("sync-now").hidden = !connected;
  $("sync-setup").hidden = connected || locked;
  $("sync-connect").hidden = connected || locked;

  if (connected && syncConfig) {
    showPath($("sync-repo"), `${syncConfig.owner}/${syncConfig.repo}`);
    showPath($("sync-path"), syncConfig.path);
  }
  renderMirror();
  renderConflicts();
  if (activeView() === "sync") saySync();
}

/** What the dialogue box says in Sync while nothing has the cursor. */
function saySync() {
  if (!sync?.enabled) {
    if (desktopUnlockForm) {
      say("Sync is set up on this device, but locked.", "Enter your password to turn it back on.", "sync");
    } else {
      say(
        platform.kind === "desktop"
          ? "Connect a private GitHub repository to share your bank with the web version."
          : "Connect a private GitHub repository to share your bank with the desktop app.",
        "Your bank is encrypted with your password before it is stored there.",
        "sync"
      );
    }
    return;
  }
  if (!$("conflicts").hidden) {
    say(
      "Two copies of these words disagreed, so lexis kept one.",
      "The other copy is still here, and you can take it instead.",
      "conflict"
    );
    return;
  }
  if (!$("sync-backups").hidden) {
    say(
      "Keep an encrypted copy outside GitHub too.",
      platform.mirror?.automatic || platform.mirror?.supported
        ? "A folder that your machines share carries it without the internet."
        : "This browser can’t be given a folder, so save and open the file yourself.",
      "folder"
    );
    return;
  }
  say(
    "This device is syncing with GitHub.",
    "Your bank is encrypted with your password first, so GitHub only holds scrambled text.",
    "sync"
  );
}

let syncConfig = null;

/** A path breaks after a slash, not in the middle of a name. */
function showPath(node, path) {
  node.replaceChildren(...String(path).split(/(?<=[/\\])/).flatMap((part) => [part, el("wbr")]));
}

let syncStatus = { text: "—", kind: "idle", enabled: false, at: 0 };

function applySyncStatus({ text, kind, enabled }) {
  syncStatus = { text, kind, enabled, at: Date.now() };
  paintSyncStatus();
}

/** "Synced 5 minutes ago". The controller gives the time of day, which ages badly. */
function paintSyncStatus() {
  const { text, kind, enabled, at } = syncStatus;
  const said = sentence(text.replace(/^synced \d\d:\d\d/, () => `synced ${timeAgo(new Date(at))}`));
  const line = $("sync-line");
  // The Sync view has a row for it, and one of the two is enough.
  line.hidden = !enabled || activeView() === "sync";
  line.textContent = said;
  line.className = `sync-${kind}`;
  $("sync-status").textContent = said;
}

setInterval(paintSyncStatus, 60_000).unref?.();

$("sync-line").addEventListener("click", () => {
  switchView("sync");
  sync?.now();
});

$("sync-now").addEventListener("click", () => sync?.now());

$("sync-disconnect").addEventListener("click", async () => {
  sync?.disable();
  // Take our file out of the backup folder on the way out. Left behind, it
  // would age into a "stale peer" the other machine reports for six months —
  // and the settings that name it are about to be erased.
  const { mirrorRoot, deviceId } = syncConfig ?? {};
  if (platform.mirror?.supported && mirrorRoot && deviceId) {
    try {
      await platform.mirror.fs(mirrorRoot).remove(peerFileName(deviceId));
    } catch {
      /* the folder may be gone; the vault is cleared either way */
    }
  }
  await platform.mirror?.forget?.();
  await clearVault();
  // The log holds word records sealed under a key we are about to forget.
  await clearConflictLog();
  conflictLog = [];
  mirror = null;
  mirrorInfo = null;
  syncConfig = null;
  sessionKey = null;
  if (platform.kind === "web") {
    await forgetSessionSealedAiKey();
    await platform.clearCache();
    location.reload();
  } else {
    applySyncStatus({ text: "", kind: "idle", enabled: false });
    renderSync();
  }
});

$("sync-setup").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("ds-error");
  err.hidden = true;
  const button = $("sync-connect");
  button.disabled = true;
  button.textContent = "Connecting…";
  try {
    const { key, config, salt } = await createVault({
      password: $("ds-password").value,
      token: $("ds-token").value.trim(),
      owner: $("ds-owner").value.trim(),
      repo: $("ds-repo").value.trim(),
      path: $("ds-path").value.trim() || "bank.lexis.json",
    });
    await startSync(key, { ...config, salt });
    $("ds-token").value = "";
    $("ds-password").value = "";
    await sync.now();
    await renderBank();
    renderSync();
  } catch (e2) {
    err.textContent = sentence(e2.message ?? e2);
    err.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = "Connect";
  }
});

/* ---- the local backup folder ---- */

let mirror = null;
let mirrorInfo = null; // what the backend reported about the folder
let mirrorWarning = null; // sticky: a folder problem found when it was chosen
let mirrorNotes = []; // per-pass: stale peers, unreadable files, write failures
let mirrorState = "granted"; // granted | prompt | denied | missing | none | unsupported

/**
 * Turns sync on for this session, across every channel this build has.
 *
 * Both ends come through here — the browser after the gate, the desktop after
 * its unlock or its first connect — so the folder, the conflict log, and the
 * session key are set up in exactly one place rather than three.
 */
async function startSync(key, config) {
  sessionKey = key;
  syncConfig = config;
  mirror = await attachMirror(config);
  sync.enable(key, config, mirror);
  conflictLog = await loadConflictLog(key);
  renderSync();
}

/**
 * Builds the mirror channel from the stored settings, if there are any.
 *
 * A folder that isn't there right now — an unmounted drive, an external disk
 * still in a bag — is a note, not a refusal. The channel is attached anyway so
 * it resumes by itself when the folder comes back, which is the whole point of
 * a backup you don't have to think about.
 */
async function attachMirror(config) {
  mirrorInfo = null;
  mirrorWarning = null;
  mirrorNotes = [];
  mirrorState = "granted";
  if (!platform.mirror?.supported || !config?.mirrorRoot || !config?.deviceId) return null;

  const attached = await platform.mirror.attach(config.mirrorRoot);
  mirrorState = attached.state;
  mirrorInfo = attached.info ?? null;

  // A browser hands a folder back only on a click, and revokes a backgrounded
  // tab's access routinely. That is a dormant channel with a button, not a
  // failure — so nothing is attached, and nothing reads or writes, until the
  // user reconnects it.
  if (mirrorState === "prompt" || mirrorState === "denied" || mirrorState === "none") {
    return null;
  }

  if (mirrorState === "missing") {
    // The desktop's folder is a path that may simply be unmounted. Attach it
    // anyway: it resumes by itself when the drive comes back, which is the
    // whole point of a backup you don't have to think about.
    mirrorWarning = `${config.mirrorRoot} isn’t available right now${
      attached.reason ? ` — ${attached.reason}` : ""
    }`;
  } else if (mirrorInfo?.syncthing === false) {
    mirrorWarning = notWatchedWarning(mirrorInfo.root);
  }

  return createMirror({
    fs: platform.mirror.fs(config.mirrorRoot),
    device: config.deviceId,
    salt: config.salt,
  });
}

function notWatchedWarning(root) {
  return `No .stfolder marker was found at or above ${root}, so Syncthing may not be carrying it. The backup is still written; it just may not reach your other machine.`;
}

/**
 * The folder notice, with a way to silence it.
 *
 * lexis only asks for a folder both machines can see — Syncthing is the
 * obvious way to arrange that, but it is not the only one, and a standing
 * warning aimed at people who chose Dropbox or a network share would be a
 * scold rather than information. Silencing it is remembered in the vault
 * beside the folder itself.
 */
function warningNode(text) {
  const li = el("li", null, text);
  li.append(
    button("Don’t mention this again", () =>
      mutate(async () => {
        await saveSyncConfig({ ...syncConfig, mirrorQuiet: true });
        renderMirror();
      }), "small")
  );
  return li;
}

/** Rewrites the vault under the same key, so the token is never re-entered. */
async function saveSyncConfig(next) {
  const { salt, ...stored } = next;
  await updateVault(sessionKey, salt, stored);
  syncConfig = next;
}

function renderMirror() {
  renderManualBackup();

  const block = $("mirror");
  block.hidden = !platform.mirror?.supported || !sync?.enabled;
  if (block.hidden) return;

  const configured = Boolean(syncConfig?.mirrorRoot && syncConfig?.deviceId);
  const dormant = configured && (mirrorState === "prompt" || mirrorState === "denied");
  const on = configured && !dormant;
  const picks = platform.kind === "web";

  $("mirror-facts").hidden = !on;
  $("mirror-form").hidden = configured;
  $("mirror-actions").hidden = !on;
  $("mirror-reconnect-row").hidden = !dormant;

  // The desktop is told a path; a browser can only be handed a directory.
  $("mirror-path-field").hidden = picks;
  $("mirror-pick-note").hidden = !picks;
  $("mirror-submit").textContent = picks ? "Choose a folder" : "Use this folder";
  describe($("mirror-choose"), {
    text: picks
      ? "Give this browser the folder that your machines share, such as a Syncthing folder."
      : "Any folder that your other machine also sees, such as a Syncthing folder.",
    detail: "Each device writes one encrypted file into a lexis subfolder and reads the others.",
    icon: "folder",
  });

  if (on) {
    showPath($("mirror-path"), mirrorInfo?.path ?? `${syncConfig.mirrorRoot}/lexis`);
    $("mirror-file").textContent = peerFileName(syncConfig.deviceId);
    const peers = mirror?.peerCount;
    $("mirror-peers").textContent =
      peers == null ? "—" : peers === 0 ? "None seen yet" : String(peers);
  }

  const notes = $("mirror-notes");
  const showWarning = mirrorWarning && !syncConfig?.mirrorQuiet;
  notes.replaceChildren(
    ...(showWarning ? [warningNode(mirrorWarning)] : []),
    ...mirrorNotes.map((n) => el("li", null, n))
  );
  notes.hidden = notes.childElementCount === 0;
}

$("mirror-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("mirror-error");
  err.hidden = true;
  const button = $("mirror-submit");
  button.disabled = true;
  button.textContent = "Checking…";
  try {
    const typed = $("mirror-root").value.trim();
    if (platform.kind !== "web" && !typed) {
      throw new Error("Type the folder both machines share.");
    }
    // Validate before committing anything: a folder that can't be written is
    // better refused here than discovered as a status line three syncs later.
    // On the web this is also the moment the picker opens — it needs the user
    // gesture this submit provides, which is why it cannot happen at boot.
    const info = await platform.mirror.choose(typed);
    await saveSyncConfig({
      ...syncConfig,
      mirrorRoot: info.root,
      // Reused if the folder was turned off and on again, so an old file of
      // ours is refreshed rather than orphaned beside a new one.
      deviceId: syncConfig.deviceId ?? newDeviceId(),
    });
    mirror = await attachMirror(syncConfig);
    sync.setMirror(mirror);
    renderSync();
    await sync.now();
    await renderBank();
    renderSync();
  } catch (e2) {
    err.textContent = sentence(e2.message ?? e2);
    err.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = platform.kind === "web" ? "Choose a folder" : "Use this folder";
  }
});

$("mirror-reconnect").addEventListener("click", () =>
  mutate(async () => {
    // Must be a click: the permission prompt needs transient activation, which
    // is exactly what boot does not have.
    mirrorState = await platform.mirror.grant();
    if (mirrorState !== "granted") {
      mirrorNotes = ["The browser did not give the folder back. Try again, or choose it afresh."];
      renderMirror();
      return;
    }
    mirror = await attachMirror(syncConfig);
    sync.setMirror(mirror);
    renderSync();
    await sync.now();
    await renderBank();
    renderSync();
  })
);

function stopUsingFolder() {
  return mutate(async () => {
    const { mirrorRoot, deviceId } = syncConfig ?? {};

    // Persist the decision *before* acting on it. A vault write can fail — a
    // full disk, a locked store — and if it does, the recoverable state is the
    // one where the folder is still running and the settings still describe
    // it. Deleting the file first would leave the panel insisting the backup
    // is on while the file it names is already gone.
    const next = { ...syncConfig };
    delete next.mirrorRoot; // deviceId is kept, so turning it back on reuses the name
    delete next.mirrorQuiet; // a different folder deserves to be judged afresh
    await saveSyncConfig(next);

    // Retiring the channel here also stops a pass already in flight from
    // rewriting the file a moment after we remove it.
    sync?.setMirror(null);
    mirror = null;

    // Take our file with us. Left behind it would age into a "stale peer" the
    // other machine reports for six months and then still refuses to merge.
    if (mirrorRoot && deviceId) {
      try {
        await platform.mirror.fs(mirrorRoot).remove(peerFileName(deviceId));
      } catch {
        /* the folder may already be gone; nothing here is load-bearing */
      }
    }
    // Drop any stored directory handle as well. Left behind, it is a
    // readwrite-capable grant sitting in this origin's storage for a folder
    // the user has just said they are finished with.
    await platform.mirror.forget?.();

    mirrorInfo = null;
    mirrorWarning = null;
    mirrorNotes = [];
    mirrorState = "none";
    renderSync();
  });
}

$("mirror-off").addEventListener("click", stopUsingFolder);
$("mirror-off-dormant").addEventListener("click", stopUsingFolder);

/* ---- the same envelope, carried by hand ---- */

/**
 * Export and import exist for the browsers that have no picker — Safari and
 * Firefox ship none — but they are offered everywhere, because they are also
 * the only way to act on a peer file the folder refuses as too old, and the
 * only way to move a bank between two machines that never share a folder.
 *
 * The file is byte-for-byte what the folder holds, so the two paths are one
 * format: a file saved here can be dropped straight into the folder, and a
 * file taken out of the folder can be opened here.
 */
function renderManualBackup() {
  const block = $("backup-manual");
  block.hidden = !platform.mirror?.manual || !sync?.enabled;
  if (block.hidden) return;
  describe($("backup-export-row"), {
    text: "Save the same encrypted file that a backup folder holds.",
    detail: platform.mirror.automatic
      ? "Use it for a machine that shares no folder, or to read a backup that the folder finds too old."
      : "This browser can’t be given a folder. Save the file there yourself, and open the other machine’s file from it.",
    icon: "export",
  });
}

function backupStatus(text, isError = false) {
  const node = $("backup-status");
  node.textContent = text;
  node.classList.toggle("error", isError);
  node.hidden = !text;
}

$("backup-export").addEventListener("click", () =>
  mutate(async () => {
    // Minted here if the folder was never set up, and kept, so a machine's
    // exports always land on the same filename instead of littering.
    if (!syncConfig?.deviceId) {
      await saveSyncConfig({ ...syncConfig, deviceId: newDeviceId() });
    }
    const bank = await app.getBankSnapshot();
    const envelope = await sealMirror(sessionKey, syncConfig.salt, bank, syncConfig.deviceId);
    const name = peerFileName(syncConfig.deviceId);

    const url = URL.createObjectURL(
      new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" })
    );
    // In the document, not detached: Firefox — one of the two browsers this
    // whole path exists for — ignores a click on an anchor that was never
    // inserted.
    const link = el("a");
    link.href = url;
    link.download = name;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);

    backupStatus(
      `Saved ${name}. Keep that exact name — a browser's “(1)” copy is not one lexis will read.`
    );
  })
);

$("backup-open").addEventListener("click", () => $("backup-import").click());
$("backup-import").addEventListener("change", (e) =>
  mutate(async () => {
    const chosen = [...(e.target.files ?? [])];
    e.target.value = ""; // so the same file can be opened twice
    if (!chosen.length) return;

    backupStatus(`Reading ${chosen.length} file${chosen.length === 1 ? "" : "s"}…`);
    const files = await Promise.all(
      chosen.map(async (file) => ({ name: file.name, text: await file.text() }))
    );

    const result = await absorbImports({
      key: sessionKey,
      localBank: await app.getBankSnapshot(),
      files,
    });

    await app.mergeBank(result.bank);
    if (result.conflicts.length) await recordConflicts(result.conflicts);
    await renderBank();
    renderSync();

    const took = result.accepted.length;
    backupStatus(
      [
        took
          ? `Merged ${took} file${took === 1 ? "" : "s"}.`
          : "Nothing could be read from those files.",
        ...result.notes,
      ].join(" "),
      took === 0
    );
    sync?.schedule(); // push the result on through both channels
  })
);

/* ---- conflicts ---- */

let conflictLog = [];

async function recordConflicts(fresh) {
  // Detection is stateless: every poll re-derives the same conflicts from the
  // channels until the other end converges, so `fresh` being non-empty says
  // nothing about anything having changed. Hiding on that erased the summary
  // of a resolve pass within one poll — and with the list emptied, the panel
  // went with it. Only a conflict that was not already on the list makes the
  // summary out of date.
  const known = new Set(openConflicts().map((c) => c.id));
  conflictLog = foldConflicts(conflictLog, fresh);
  if (openConflicts().some((c) => !known.has(c.id))) hideConflictStatus();
  try {
    if (sessionKey) await saveConflictLog(sessionKey, conflictLog);
  } catch (err) {
    console.error(err); // the list still works this session
  }
  renderConflicts();
}

/**
 * Marks a conflict dealt with rather than deleting it.
 *
 * Detection re-derives from the channels every pass, so a removed entry would
 * simply be found again on the next poll. The flag is what makes "dismiss"
 * and "use the other copy" stick.
 */
async function dropConflict(id) {
  conflictLog = conflictLog.map((c) => (c.id === id ? { ...c, dismissed: true } : c));
  hideConflictStatus(); // the summary described the list as it stood
  try {
    if (sessionKey) await saveConflictLog(sessionKey, conflictLog);
  } catch (err) {
    console.error(err);
  }
  renderConflicts();
}

/** The card on screen for each open conflict, so a verdict can find its own. */
const conflictCards = new Map();

function conflictNode(entry) {
  const li = el("li", "conflict px-row");
  li.dataset.key = entry.id;
  conflictCards.set(entry.id, li);

  const when = new Date(entry.at ?? 0);
  const stamp = Number.isFinite(when.getTime()) ? timeAgo(when) : "";
  const why =
    entry.kind === "delete"
      ? `Deleted on ${entry.keptSide}, but ${entry.lostSide} had edited it since.`
      : entry.kind === "definition"
        ? `Kept the definition from ${entry.keptSide}. ${sentence(entry.lostSide)} had a different one.`
        : `Kept the copy from ${entry.keptSide}. The one from ${entry.lostSide} had ${new Intl.ListFormat("en-AU").format(entry.reasons)}.`;

  const info = el("div", "info");
  const name = el("button", "px-name stacked");
  name.type = "button";
  name.append(el("span", null, entry.word), el("span", "detail", why));
  info.append(name);

  const actions = el("div", "conflict-actions");
  const take = button(
    entry.kind === "delete" ? "Put it back" : entry.kind === "definition" ? "Use other definition" : "Use other copy",
    () =>
      mutate(async () => {
        take.disabled = true;
        // Reinstated as an edit made now, so it wins on GitHub and in the folder
        // by the ordinary rules rather than by a local special case. A definition
        // conflict restores only the dictionary half — the schedule it was merged
        // with may have been kept from the other device, and is not in dispute.
        if (entry.kind === "definition") await app.restoreDefinition(entry.lost);
        else await app.restoreWord(entry.lost);
        await dropConflict(entry.id);
        await renderBank();
      }),
    "small"
  );
  const drop = describe(button("Dismiss", () => mutate(() => dropConflict(entry.id)), "small"), {
    text: "Dismiss keeps the choice that was made.",
    detail: stamp ? `The conflict was found ${stamp}.` : "",
    icon: "conflict",
  });
  actions.append(take, drop);
  li.append(info, actions);
  return li;
}

/** "12 minutes ago". The exact time is no help in choosing a copy. */
function timeAgo(date) {
  const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  if (minutes < 60 * 24) return `${plural(Math.round(minutes / 60), "hour")} ago`;
  return `${plural(Math.round(minutes / 1440), "day")} ago`;
}

function openConflicts() {
  return conflictLog.filter((c) => !c.dismissed);
}

function renderConflicts() {
  // A pass in progress owns the cards it is animating; a sync poll landing
  // mid-pass would replace them and the remaining verdicts would have nowhere
  // to land. The pass renders once when it is done.
  if (resolvingConflicts) return;
  const open = openConflicts();
  conflictCards.clear();
  const list = $("conflict-list");
  redraw(list, () => list.replaceChildren(...open.map(conflictNode)));
  const tab = $("conflicts-tab");
  tab.hidden = open.length === 0;
  tab.textContent = `Conflicts (${open.length})`;
  // The last one is dealt with, so there is nothing left to stand on.
  if (tab.hidden && !$("conflicts").hidden) {
    showPanel("sync-github");
    if (activeView() === "sync") saySync();
  }
  // The button exists only where it can work: a key, and something to resolve.
  $("conflicts-ai").hidden = !aiReady() || open.length === 0;
}

/* ---- resolving the list with a model ----
 *
 * A conflict is a genuine judgement — one copy has a fuller definition, the
 * other a fortnight of reviews — and making it by hand means reading two
 * versions of a word for every entry in the list. This asks a model to read
 * them instead, and then does exactly what the buttons on each card do: it
 * restores a discarded copy, or it lets the merge's answer stand. Nothing
 * happens here that could not have been done, and undone, by hand.
 */

/** Long enough to read one verdict as it lands, short enough not to be a wait. */
const VERDICT_STEP_MS = 420;

/** One pass at a time, and the list is the pass's while it runs. */
let resolvingConflicts = false;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function showConflictStatus(text, isError = false) {
  const status = $("conflicts-status");
  status.textContent = sentence(text);
  status.classList.toggle("error", isError);
  status.hidden = false;
}

function hideConflictStatus() {
  const status = $("conflicts-status");
  status.hidden = true;
  status.textContent = "";
  status.classList.remove("error");
}

/**
 * Writes the model's reason onto the card it is about.
 *
 * The pass is paced so each verdict can be read as it lands, which is only
 * worth doing if the verdict is actually shown. `resolving` retires the card's
 * own buttons at the same moment: the pass has decided this one, and a click
 * on "use the other copy" now would be answering a question already answered.
 */
function paintVerdict(card, step) {
  if (!card) return;
  card.classList.add("resolving");
  const line = el("span", "conflict-verdict");
  line.append(
    el("span", `px-tag${step.choice === "other" ? " on" : ""}`, step.choice === "other" ? "Other copy" : "Kept"),
    el("span", null, sentence(step.reason || (step.choice === "other" ? "restoring the other copy" : "keeping this copy")))
  );
  card.querySelector(".info").append(line);
}

async function resolveConflictsWithAi() {
  if (resolvingConflicts) return;
  const open = resolvableConflicts(openConflicts());
  if (!open.length || !aiReady()) return;

  const button = $("conflicts-ai");
  const clear = $("conflicts-clear");
  const list = $("conflict-list");
  resolvingConflicts = true;
  button.disabled = true;
  button.textContent = "Reading…";
  // The whole panel belongs to the pass while it runs: a card's own buttons
  // would otherwise restore or dismiss a conflict the pass is midway through.
  clear.disabled = true;
  list.classList.add("busy", "deciding");
  showConflictStatus("AI is reading every pair…");

  try {
    let verdicts;
    try {
      ({ verdicts } = await aiResolveConflicts(aiSettings, open));
    } catch (err) {
      console.error(err);
      showConflictStatus(String(err.message ?? err), true);
      return;
    } finally {
      list.classList.remove("deciding");
    }

    const plan = planResolution(open, verdicts);
    let restored = 0;
    let kept = 0;
    let trouble = null;

    await mutate(async () => {
      try {
        for (const step of plan.steps) {
          const card = conflictCards.get(step.id);
          paintVerdict(card, step);
          await pause(VERDICT_STEP_MS);
          if (step.action === "restore-word") {
            // The same path the card's own button takes: an edit made now, which
            // then propagates through GitHub and the folder by the ordinary rules.
            await app.restoreWord(step.record);
          } else if (step.action === "restore-definition") {
            await app.restoreDefinition(step.record);
          }
          if (step.choice === "other") restored += 1;
          else kept += 1;
          card?.classList.add("resolved");
          conflictLog = conflictLog.map((c) =>
            c.id === step.id ? { ...c, dismissed: true } : c
          );
        }

        // Only a dictionary this pass actually decided. A null record means
        // nobody decided one, and `restoreWord` has already kept whatever the
        // bank held — so there is nothing left to put back. Writing a snapshot
        // taken earlier in this loop instead would be a no-op on the ordinary
        // path and a data loss on the one that matters: a definition that
        // arrived from sync while the loop was running would be reverted, and
        // `updateDefinition` stamps `definition_updated` past it, so the revert
        // would go on to win every future merge on both devices.
        for (const { record } of plan.reassert) {
          if (record) await app.restoreDefinition(record);
        }
      } catch (err) {
        // mutate() shows the save failure itself; this is so the summary below
        // does not go on to claim the whole list was dealt with.
        trouble = err;
        throw err;
      }
    });

    // Whatever did land is written down, even when something later failed.
    try {
      if (sessionKey) await saveConflictLog(sessionKey, conflictLog);
    } catch (err) {
      console.error(err); // the list still works this session
    }

    if (trouble) {
      showConflictStatus(
        `applied ${restored + kept} of ${plan.steps.length} before it stopped — ${String(
          trouble.message ?? trouble
        )}`,
        true
      );
    } else {
      // Whatever is still open — a conflict the model skipped, or an older
      // divergence of a word it was not asked about twice — is said plainly
      // rather than left to be discovered in the list.
      const leftOpen = openConflicts().length;
      showConflictStatus(
        `${[
          restored ? `took the other copy of ${plural(restored, "word")}` : "",
          kept ? `kept ${plural(kept, "word")} as merged` : "",
          leftOpen ? `left ${leftOpen} for you` : "",
        ]
          .filter(Boolean)
          .join(", ") || "there was nothing to resolve"}.`
      );
    }
    await pause(VERDICT_STEP_MS);
  } finally {
    // Only now: the button was live for the whole paced loop before this, and
    // a second click would have sent a second request about conflicts the
    // first pass was still working through.
    resolvingConflicts = false;
    button.disabled = false;
    button.textContent = "Resolve with AI";
    clear.disabled = false;
    list.classList.remove("busy");
    // Whatever a sync poll wanted to draw while the pass owned the list.
    renderConflicts();
  }
  await renderBank();
}

$("conflicts-ai").addEventListener("click", resolveConflictsWithAi);

$("conflicts-clear").addEventListener("click", async () => {
  // Dismiss rather than delete. Detection re-derives from the channels every
  // pass, so an emptied log simply refills on the next poll — the flag is the
  // only thing that makes "clear" mean anything.
  conflictLog = conflictLog.map((c) => ({ ...c, dismissed: true }));
  try {
    if (sessionKey) await saveConflictLog(sessionKey, conflictLog);
  } catch (err) {
    console.error(err);
  }
  hideConflictStatus();
  renderConflicts();
});

/* ---- settings ---- */

const settingsForm = $("settings-form");
const settingsDailyTarget = $("settings-daily-target");
const settingsStatus = $("settings-status");
const settingsTheme = $("settings-theme");

function saySettings() {
  if (!$("settings-ai").hidden) {
    say(
      aiReady() ? "AI assist is on." : "Add an OpenAI or OpenRouter key to turn on AI assist.",
      aiReady()
        ? "Nothing is sent until a feature needs it."
        : "Everything else in lexis works without it.",
      "ai"
    );
    return;
  }
  say("Point at a setting to see what it does.", "", "settings");
}

/** An edited batch size gets the pencil, and only then is there anything to save. */
function markDailyTarget() {
  const dirty = settingsDailyTarget.value !== String(app.getSettings().daily_target);
  $("daily-target-row").classList.toggle("dirty", dirty);
  $("settings-save").disabled = !dirty;
}

function renderSettings() {
  const settings = app.getSettings();
  settingsDailyTarget.min = String(settings.min_daily_target);
  settingsDailyTarget.max = String(settings.max_daily_target);
  settingsDailyTarget.value = String(settings.daily_target);
  markDailyTarget();
  if (globalThis.lexisTheme) settingsTheme.value = globalThis.lexisTheme.get();
  if (activeView() === "settings") saySettings();
}

settingsTheme.addEventListener("change", () => globalThis.lexisTheme?.set(settingsTheme.value));
describe($("theme-row"), () => ({
  text: {
    auto: "Dark or light, whichever your system uses.",
    dark: "Always dark.",
    light: "Always light.",
  }[settingsTheme.value],
  detail: "This device remembers your choice.",
  icon: "theme",
}));

settingsDailyTarget.addEventListener("input", () => {
  settingsStatus.hidden = true;
  settingsStatus.classList.remove("error");
  settingsDailyTarget.removeAttribute("aria-invalid");
  markDailyTarget();
});

settingsForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  // The button is about to switch off, and the focus would go with it.
  if (document.activeElement === $("settings-save")) $("daily-target-row").querySelector(".px-name").focus();
  $("settings-save").disabled = true;
  settingsStatus.hidden = true;
  settingsStatus.classList.remove("error");
  try {
    const settings = await app.setDailyTarget(settingsDailyTarget.value);
    settingsDailyTarget.value = String(settings.daily_target);
    settingsStatus.textContent = `Saved. Today now gives you ${plural(settings.daily_target, "word")} at a time.`;
    settingsStatus.hidden = false;
    await refreshCounts();
  } catch (err) {
    settingsStatus.textContent = sentence(err.message ?? err);
    settingsStatus.classList.add("error");
    settingsStatus.hidden = false;
    settingsDailyTarget.setAttribute("aria-invalid", "true");
  } finally {
    markDailyTarget();
  }
});

/* ---- AI assist ---- */

let aiSettings = null; // decrypted in-memory copy: { key, model }
let aiModels = null; // the catalogue, fetched lazily for suggestions
let aiModelsKey = null; // credential owning the cached catalogue
let aiModelsPromise = null; // the fetch in flight, so two askers share one request
let aiKeyInfo = null; // the last balance OpenRouter gave us, or null for "not asked"
let aiSeq = 0; // stale-response guard for the essay review

function aiReady() {
  return Boolean(aiSettings?.key);
}

function keyLabel(info) {
  return info.label || "OpenRouter key";
}

/**
 * Spend, in the currency OpenRouter actually bills in. `usage` and `limit`
 * arrive as bare numbers, and a bare "1.25 of 10.00" invites reading a US
 * dollar balance as whatever the student happens to think in.
 */
function keySpend(info) {
  if (info.usage == null) return "See platform.openai.com/usage";
  const spent = `US$${info.usage.toFixed(2)} spent`;
  if (info.remaining == null) return `${spent} · no limit set`;
  return `${spent} of US$${info.limit.toFixed(2)} · US$${info.remaining.toFixed(2)} left`;
}

/** The one-line form, for the status message after a save. */
function describeKeyInfo(info) {
  return `${keyLabel(info)} · ${keySpend(info)}`;
}

/**
 * What this session has asked for. The client's own ledger, so it costs no
 * request — and it answers the question a balance can't: what has this sitting
 * spent, as against what the key has spent since it was minted.
 */
function describeSessionUsage() {
  const usage = aiSessionUsage();
  if (!usage.requests) return "Nothing yet";
  const requests = `${usage.requests} request${usage.requests === 1 ? "" : "s"}`;
  const tokens = usage.totalTokens
    ? ` · ${usage.totalTokens.toLocaleString()} tokens`
    : "";
  const cost = usage.cost ? ` · about US$${usage.cost.toFixed(4)}` : "";
  return `${requests}${tokens}${cost}`;
}

function showAiStatus(text, isError = false) {
  const status = $("ai-status");
  status.textContent = sentence(text);
  status.classList.toggle("error", isError);
  status.hidden = false;
}

/**
 * Paints the panel from what is already known. Deliberately free of network
 * calls: the app promises that nothing leaves for OpenRouter until a feature
 * is asked for, and a panel that checked the balance on every render would
 * break that promise at every boot.
 */
function renderAiSettings() {
  const has = aiReady();
  $("essay-ai-review").hidden = !has;
  // The conflicts list carries its own AI button, and it appears and vanishes
  // with the key like every other one.
  if (conflictLog.length) renderConflicts();
  $("ai-remove").hidden = !has;
  // The key field stays empty once saved; showing even a fragment invites copying.
  $("ai-key").value = "";
  $("ai-key").placeholder = has ? "Saved. Type to replace" : "sk-proj-… or sk-or-v1-…";
  $("ai-model").value = aiSettings?.model ?? "";
  renderAiProviderHints();
  // Absent reads as on: settings sealed before the option existed are covered
  // by it rather than silently exempt from it.
  setSwitch($("ai-strict-privacy"), aiSettings?.strictPrivacy !== false);
  $("ai-facts").hidden = !has;
  $("ai-key-label").hidden = true;
  if (has) renderAiFacts();
}

/** The facts table, from the last answer OpenRouter gave — never a fresh one. */
function renderAiFacts() {
  const label = $("ai-key-label");
  label.textContent = aiKeyInfo ? keyLabel(aiKeyInfo) : "";
  // Only a name that somebody gave the key says more than its provider does.
  label.hidden = !aiKeyInfo?.label || label.textContent === `${aiProviderName(aiSettings)} key`;
  $("ai-key-spent").textContent = aiKeyInfo ? keySpend(aiKeyInfo) : "Not checked yet";
  $("ai-session-usage").textContent = describeSessionUsage();
}

/**
 * The only place the settings panel asks OpenRouter anything — and it runs
 * when the panel is opened, not when the app starts. Asked once a session
 * unless the student presses refresh.
 */
async function refreshAiFacts(force = false) {
  if (!aiReady()) return;
  if (aiKeyInfo && !force) return renderAiFacts();
  const key = aiSettings.key;
  $("ai-key-spent").textContent = "Checking…";
  try {
    const info = await fetchKeyInfo(key);
    if (aiSettings?.key !== key) return;
    aiKeyInfo = info;
  } catch (err) {
    if (aiSettings?.key !== key) return;
    aiKeyInfo = null;
    renderAiFacts();
    $("ai-key-spent").textContent = sentence(err.message ?? err);
    return;
  }
  renderAiFacts();
}

/**
 * Called when the settings view opens. The first moment the panel is actually
 * looked at is the first moment it is worth spending a request on it.
 */
function openAiPanel() {
  renderAiSettings();
  if (activeView() === "settings") saySettings();
  if (!aiReady()) return;
  refreshAiFacts();
  refreshModelSuggestions();
}

/**
 * The catalogue, fetched at most once a session — and at most once even when
 * the panel's suggestions and a save-time check ask for it in the same breath,
 * which is exactly what opening settings and pressing save does. A failure is
 * forgotten rather than cached, so the next attempt may still succeed.
 */
function loadAiModels(key) {
  if (aiModelsKey !== key) {
    aiModelsKey = key;
    aiModels = null;
    aiModelsPromise = null;
  }
  if (aiModels) return Promise.resolve(aiModels);
  if (!aiModelsPromise) {
    const pending = fetchModels(key)
      .then((models) => {
        if (aiModelsKey === key) aiModels = models;
        return models;
      })
      .finally(() => {
        if (aiModelsPromise === pending) aiModelsPromise = null;
      });
    aiModelsPromise = pending;
  }
  return aiModelsPromise;
}

/** The destination and privacy terms are visible before a key is saved. */
function renderAiProviderHints() {
  const key = $("ai-key").value.trim() || aiSettings?.key || "";
  const openai = aiProvider(key) === "openai";
  $("ai-provider-note").textContent = key ? aiProviderName(key) : "Found from your key";
  describe($("ai-provider-row"), {
    text: key
      ? `Requests go directly to ${openai ? "api.openai.com" : "openrouter.ai"}.`
      : "OpenAI and OpenRouter keys are told apart by themselves.",
    detail: "A key is never tried with the other provider.",
    icon: "ai",
  });
  $("ai-model").placeholder = defaultAiModel(key);
  describe($("ai-model-row"), {
    text: openai
      ? "Any OpenAI model that supports Chat Completions."
      : "Any chat model that OpenRouter offers. You can paste its page address too.",
    detail: openai
      ? "Leave it empty for gpt-5.4-mini."
      : "Leave it empty for openrouter/auto, which picks a good one for each request.",
    icon: "ai",
  });
  $("ai-router-privacy").hidden = openai;
  $("ai-openai-privacy").hidden = !openai;
  $("ai-refresh").textContent = openai ? "Check" : "Refresh";
  refreshHelp();
}

$("ai-key").addEventListener("input", () => {
  const key = $("ai-key").value.trim() || aiSettings?.key || "";
  // A replacement credential must not inherit the old provider's model.
  if (aiProvider(key) !== aiProvider(aiSettings) &&
      $("ai-model").value === (aiSettings?.model ?? "")) $("ai-model").value = "";
  modelSuggestions = [];
  renderAiProviderHints();
});

/** The models under the Model field. A <datalist> would be drawn by the system. */
let modelSuggestions = [];
suggest($("ai-model"), () => modelSuggestions);

/** Fills the suggestions quietly; never an error worth showing. */
async function refreshModelSuggestions() {
  try {
    const key = aiSettings.key;
    const models = await loadAiModels(key);
    if (aiSettings?.key !== key || $("ai-key").value.trim()) return;
    modelSuggestions = models.slice(0, 400).map((m) => ({ value: m.id, label: m.name }));
  } catch {
    /* suggestions are decorative */
  }
}

/**
 * Whether OpenRouter would reject this model id, phrased for a human.
 *
 * A typo saves cleanly and verifies cleanly — `/key` doesn't check the model —
 * and then fails at first *use*, with a raw 400, long after this screen said
 * "saved". Better to catch it while the student is still looking at the field
 * they typed it into. Returns null when there is nothing to say, including
 * when the catalogue couldn't be fetched: a list we failed to load is no
 * grounds for refusing to save.
 */
async function modelObjection(key, model) {
  if (!model) return null; // blank is legitimate: openrouter/auto routes it
  const wanted = normalizeModel(model, key);
  const name = aiProviderName(key);
  let models;
  try {
    models = await loadAiModels(key);
  } catch {
    return null;
  }
  if (!models.length || models.some((m) => m.id === wanted)) return null;
  const near = models
    .filter((m) => m.id.includes(wanted) || wanted.includes(m.id))
    .slice(0, 3)
    .map((m) => m.id);
  return near.length
    ? `${name} has no model called “${wanted}”. Did you mean ${near.join(", ")}?`
    : `${name} has no model called “${wanted}”. Pick one from the list, or leave it blank for the default model.`;
}

$("ai-settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = $("ai-status");
  status.hidden = true;
  status.classList.remove("error");
  const typedKey = $("ai-key").value.trim();
  const model = $("ai-model").value.trim();
  if (!typedKey && !aiReady()) {
    showAiStatus("Paste your OpenAI or OpenRouter key first.", true);
    return;
  }

  const button = $("ai-save");
  button.disabled = true;
  try {
    const key = typedKey || aiSettings.key;
    const objection = await modelObjection(key, model);
    if (objection) {
      showAiStatus(objection, true);
      return;
    }
    const next = await saveAiSettings(platform, {
      key,
      model,
      strictPrivacy: isOn($("ai-strict-privacy")),
    });
    const keyChanged = aiSettings?.key !== next.key;
    aiSettings = next;
    if (keyChanged) {
      resetAiSessionUsage();
      aiWordCache.clear();
      aiOpenDrawers.clear();
    }
    bankTools.reset();
    aiKeyInfo = null; // a replaced key has its own balance
    // Prove the key works before celebrating it — but a verification failure
    // must not read as a failed *save*, which it isn't.
    let verified = null;
    try {
      verified = await fetchKeyInfo(next.key);
    } catch (verifyErr) {
      console.error(verifyErr);
      renderAiSettings();
      notifyTypingAiChanged(); // the key saved even though the balance did not answer
      showAiStatus(`Saved, but the key check failed: ${verifyErr.message ?? verifyErr}`, true);
      return;
    }
    aiKeyInfo = verified;
    renderAiSettings();
    // The typing test's AI queue reads these settings; tell it now rather than
    // leaving it to notice on the next visit to that view.
    notifyTypingAiChanged();
    showAiStatus(`Saved. Key verified — ${describeKeyInfo(verified)}.`);
    refreshModelSuggestions();
  } catch (err) {
    showAiStatus(String(err.message ?? err), true);
  } finally {
    button.disabled = false;
  }
});

$("ai-refresh").addEventListener("click", async () => {
  const button = $("ai-refresh");
  button.disabled = true;
  try {
    await refreshAiFacts(true);
  } finally {
    button.disabled = false;
  }
});

/**
 * Everything this session knows about the key, dropped in one place.
 *
 * The session ledger goes with it: it sits directly under the balance of the
 * key it was spent on, so leaving it standing would bill a freshly pasted key
 * for requests its predecessor made.
 */
function forgetAiKeyInSession() {
  aiSettings = emptyAiSettings();
  bankTools.reset();
  aiModels = null;
  aiModelsKey = null;
  aiModelsPromise = null;
  aiKeyInfo = null;
  aiWordCache.clear();
  aiOpenDrawers.clear();
  resetAiSessionUsage();
  // Stop the typing test's queue asking a key that no longer exists.
  notifyTypingAiChanged();
}

$("ai-remove").addEventListener("click", async () => {
  let erased = true;
  try {
    await clearAiSettings();
  } catch (err) {
    console.error(err); // the panel updates regardless, but don't claim more
    erased = false;
  }
  forgetAiKeyInSession();
  renderAiSettings();
  showAiStatus(
    erased
      ? "Key removed. The stored ciphertext is gone."
      : "Key removed from this session, but the stored copy could not be erased — try again.",
    !erased
  );
  // Every entry on screen still carries AI triggers that now lead nowhere;
  // the bank has to be redrawn for them to disappear.
  await renderBank();
});

function clearAiStatus() {
  const status = $("ai-status");
  status.hidden = true;
  status.classList.remove("error");
}
["ai-key", "ai-model"].forEach((id) => $(id).addEventListener("input", clearAiStatus));
$("ai-strict-privacy").addEventListener("click", (event) => {
  setSwitch(event.currentTarget, !isOn(event.currentTarget));
  clearAiStatus();
});

/**
 * Loads AI settings at unlock/boot. Never blocks or breaks startup: the app
 * is fully usable without a key, and an unreadable vault just reads as
 * "not set up". Nothing here touches the network — the balance is asked for
 * when the settings panel is opened, not when the app starts.
 *
 * Callers run this *before* the first renderBank(), so entries carry their AI
 * triggers from the first paint rather than costing a second full render of
 * the whole bank to grow them.
 */
async function initAi() {
  aiSettings = await loadAiSettings(platform);
  renderAiSettings();
}

/**
 * Forgets the AI key when the thing that sealed it is being thrown away.
 *
 * On the web that seal *is* the password-derived session key. Clearing the
 * vault without clearing this leaves an envelope nobody can open — and one
 * that would silently spring back to life if the same password and repository
 * were ever paired again, handing a re-paired session the previous account's
 * key. The desktop seals under a device key that has nothing to do with sync,
 * so disconnecting there must leave it exactly where it is.
 */
async function forgetSessionSealedAiKey() {
  if (platform?.kind !== "web") return;
  try {
    await clearAiSettings();
  } catch (err) {
    console.error(err); // best-effort; the reload follows either way
  }
  forgetAiKeyInSession();
}

/* ---- AI word tools (bank + lookup) ---- */

/**
 * Answers already paid for, kept for the life of the session.
 *
 * A bank re-render happens on every add, delete and sort, and it rebuilds
 * every entry from scratch. Without this, a redraw silently discarded results
 * the student had just spent credit on — so adding one word threw away the
 * comparison they were reading. Cached, a redraw costs nothing and "ask
 * again" stays the only thing that spends money.
 */
const aiWordCache = new Map(); // word -> { similar, examples, examplesSeed, nuance: Map }

/** Which drawers were left open, so a redraw puts the view back as it was. */
const aiOpenDrawers = new Set(); // `${word}\u0000similar` | `${word}\u0000examples`

function wordCache(word) {
  let entry = aiWordCache.get(word);
  if (!entry) {
    entry = { similar: null, examples: null, examplesSeed: null, nuance: new Map() };
    aiWordCache.set(word, entry);
  }
  return entry;
}

/**
 * Exactly the draft excerpt aiExampleSentences() sends as context — the rule
 * itself lives in ai.js, so the cache can never key on a stale copy of it.
 *
 * Similar words and nuance depend only on the headword, so those answers stay
 * true for as long as the session lasts. Example sentences are seeded from the
 * open draft, so they are worth reusing only while that seed is unchanged —
 * otherwise the cache would quietly hand back sentences written about a
 * paragraph the student has since deleted.
 */
function exampleSeed() {
  return exampleContext(essayText.value);
}

// A NUL separator, because a headword may contain a space: “big cat” with
// tool “x” must never collide with “big” and tool “cat x”.
const drawerKey = (word, tool) => `${word}\u0000${tool}`;

/**
 * One shared drawer for per-word AI results, wherever the word came from.
 * `stillWanted` lets a caller abandon a reply that a later click superseded.
 */
async function runWordTool(mount, work, render, stillWanted = () => true) {
  mount.replaceChildren();
  const statusLine = el("p", "tool-status");
  statusLine.textContent = "Thinking…";
  mount.append(statusLine);
  try {
    const result = await work();
    if (!stillWanted()) return;
    mount.replaceChildren();
    if (result) render(result);
  } catch (err) {
    console.error(err);
    if (!stillWanted()) return;
    statusLine.textContent = sentence(err.message ?? err);
    statusLine.classList.add("error");
    mount.replaceChildren(statusLine);
  }
}

/**
 * The shell every word tool sits in: a quiet trigger that says whether it is
 * expanded, a drawer that remembers whether it was open, and a body that
 * announces itself when the answer finally arrives — seconds after the click,
 * long after focus has moved on.
 *
 * A restored drawer re-opens only when its answer is already cached, so a
 * redraw can never quietly spend money re-fetching something.
 */
function toolDrawer({ word, tool, label, heading, help, cached, load }) {
  const wrap = el("div", "ai-tool");
  wrap.append(el("h4", "px-heading", heading));

  const body = el("div", "ai-tool-body");
  body.setAttribute("aria-live", "polite");
  wrap.append(body);

  const trigger = describe(button(label, null, "small"), { ...help, icon: "ai" });
  const key = drawerKey(word, tool);

  /** The visible state, with no opinion about what the student wanted. */
  const applyOpen = (open) => {
    wrap.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    trigger.setAttribute("aria-current", String(open));
  };

  /** A click: the visible state *and* the remembered intent. */
  const setOpen = (open) => {
    applyOpen(open);
    if (open) aiOpenDrawers.add(key);
    else aiOpenDrawers.delete(key);
  };

  /**
   * A failed load leaves its error line sitting in the body, which would
   * otherwise read as "already answered" — closing and reopening the drawer
   * would show the same stale error, and a network hiccup would wedge the tool
   * until something unrelated redrew the bank. An in-flight "thinking…" line
   * carries no `.error`, so this still can't fire twice over one request.
   */
  const needsLoad = () =>
    !body.childElementCount || Boolean(body.querySelector(".error"));

  trigger.addEventListener("click", () => {
    const opening = wrap.hidden;
    setOpen(opening);
    if (opening && needsLoad()) load(body);
  });

  // Restoring is a read, so it uses applyOpen: a redraw that lands while the
  // answer is still in flight must not be mistaken for the student closing
  // the drawer, which would erase the very intent this Set exists to keep.
  applyOpen(cached() && aiOpenDrawers.has(key));
  if (!wrap.hidden) load(body); // from cache: no request, no flicker
  return { node: wrap, trigger, body };
}

function similarWordsNode(word) {
  const cache = wordCache(word);
  // Where a “vs” comparison lands: beneath the list it belongs to.
  const detail = el("div", "ai-nuance-detail");
  detail.setAttribute("aria-live", "polite");
  // Only the most recently asked-for comparison may write here. Two rows
  // clicked in quick succession would otherwise land in whatever order the
  // network chose rather than the order the student asked for.
  let nuanceSeq = 0;

  const renderList = (body, { words }) => {
    const table = el("table", "px-table");
    const head = el("tr");
    ["Word", "What makes it different", ""].forEach((name) => {
      const cell = el("th", null, name);
      cell.scope = "col";
      head.append(cell);
    });
    const rows = el("tbody");
    words.forEach((entry) => {
      const row = el("tr");
      // The question a list of near-synonyms always provokes — “so can I
      // swap them?” — answered in place rather than left hanging.
      const vs = button("Compare", () => {
        const seq = ++nuanceSeq;
        vs.disabled = true;
        runWordTool(
          detail,
          async () => {
            const hit = cache.nuance.get(entry.word);
            if (hit) return hit;
            const result = await aiNuance(aiSettings, [word, entry.word]);
            cache.nuance.set(entry.word, result);
            return result;
          },
          ({ distinctions, guidance }) => {
            detail.append(el("h4", "px-heading", `${sentence(word)} or ${entry.word}?`));
            distinctions.forEach((d) => {
              if (!d.nuance) return;
              const line = el("p", "readable");
              line.append(el("b", null, sentence(d.word)), document.createTextNode(`: ${d.nuance}`));
              detail.append(line);
            });
            if (guidance) detail.append(el("p", "readable", guidance));
          },
          () => seq === nuanceSeq
        ).finally(() => {
          if (vs.isConnected) vs.disabled = false;
        });
      }, "small");
      vs.setAttribute("aria-label", `Compare ${word} with ${entry.word}`);
      const last = el("td", "number");
      last.append(vs);
      row.append(el("td", "headword", entry.word), el("td", "readable", entry.note || ""), last);
      rows.append(row);
    });
    const thead = el("thead");
    thead.append(head);
    table.append(thead, rows);
    body.append(table, againButton("Ask again", () => load(body, true)));
  };

  const load = (body, force = false) => {
    // A new list can't be read beside a comparison of a word it may no longer
    // contain, and an in-flight one must not land in the space just cleared.
    nuanceSeq++;
    detail.replaceChildren();
    return runWordTool(
      body,
      async () => {
        if (!force && cache.similar) return cache.similar;
        const result = await aiSimilarWords(aiSettings, word);
        cache.similar = result;
        return result;
      },
      (result) => renderList(body, result)
    );
  };

  const drawer = toolDrawer({
    word,
    tool: "similar",
    label: "Similar words",
    heading: "Similar words",
    help: { text: `Ask AI for other ways to say “${word}”.`, detail: "Each comes with what makes it different. Sends the word alone." },
    cached: () => Boolean(cache.similar),
    load,
  });
  drawer.node.append(detail);
  return drawer;
}

function examplesNode(word) {
  const cache = wordCache(word);

  // The draft rides along as context when there is one, so the examples
  // speak about the student's own text rather than a generic novel.
  const load = (body, force = false) =>
    runWordTool(
      body,
      async () => {
        const seed = exampleSeed();
        if (!force && cache.examples && cache.examplesSeed === seed) return cache.examples;
        const result = await aiExampleSentences(aiSettings, {
          word,
          context: essayText.value,
        });
        cache.examples = result;
        cache.examplesSeed = seed;
        return result;
      },
      ({ sentences }) => {
        const list = el("ul", "notes readable");
        sentences.forEach((s) => list.append(el("li", null, s)));
        body.append(list, againButton("Ask for three more", () => load(body, true)));
      }
    );

  return toolDrawer({
    word,
    tool: "examples",
    label: "Example sentences",
    heading: "In your writing",
    help: { text: `Ask AI for three sentences that use “${word}”.`, detail: "Sends the word and the start of the draft in Essay check, if there is one." },
    cached: () => Boolean(cache.examples) && cache.examplesSeed === exampleSeed(),
    load,
  });
}

/** "Another batch", at the foot of a result. */
function againButton(label, load) {
  const again = button(label, () => {
    again.disabled = true;
    load();
  }, "small");
  return again;
}

/**
 * Attaches the two AI tools to an entry: their buttons before its other actions,
 * and their answers under it.
 *
 * Called the first time an entry is opened rather than once per row: a bank
 * of several hundred words would otherwise build thousands of nodes nobody
 * has looked at. Drawers left open — and the answers in them — come back
 * from the session cache, so a redraw costs neither a request nor the view.
 */
function attachWordTools(word, foot, actions) {
  if (!aiReady()) return;
  const similar = similarWordsNode(word);
  const examples = examplesNode(word);
  actions.prepend(similar.trigger, examples.trigger);
  foot.after(similar.node, examples.node);
}

/* ---- updates (desktop only) ---- */

async function offerUpdate() {
  if (!platform.updates?.supported) return;
  const line = $("update-line");
  let update;
  try {
    update = await platform.updates.check();
  } catch {
    return; // offline or endpoint unreachable — try again next launch
  }
  if (!update) return;

  line.textContent = `Update to ${update.version}`;
  line.hidden = false;
  await platform.updates.onProgress((pct) => {
    // At 100% the installer takes over and the app relaunches itself,
    // so the install call below never resolves on success.
    line.textContent = pct >= 100 ? "Installing…" : `Updating… ${pct}%`;
  });

  let installing = false;
  line.addEventListener("click", async () => {
    if (installing) return;
    installing = true;
    line.disabled = true;
    line.textContent = "Updating…";
    saveEssayDraft();
    // Push local work before the app restarts underneath us.
    if (sync?.enabled) await sync.now().catch(() => {});
    try {
      await platform.updates.install();
    } catch (err) {
      installing = false;
      line.disabled = false;
      line.textContent = /read-only|os error 30/i.test(String(err))
        ? "Move lexis to Applications first"
        : "Update failed. Try again";
      console.error(err);
    }
  });
}

/* ---- the gate (web only) ---- */

function showGate(which) {
  appFrame.inert = true;
  $("gate").hidden = false;
  $("gate-unlock").hidden = which !== "unlock";
  $("gate-setup").hidden = which !== "setup";
  const focus = which === "unlock" ? $("unlock-password") : $("setup-owner");
  setTimeout(() => focus.focus(), 0);
}

function hideGate() {
  appFrame.inert = false;
  $("gate").hidden = true;
}

$("gate-unlock").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("unlock-error");
  err.hidden = true;
  const button = e.target.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Unlocking…";
  try {
    const { key, config } = await unlockVault($("unlock-password").value);
    $("unlock-password").value = "";
    await startWeb(key, config);
  } catch (e2) {
    err.textContent = sentence(e2.message ?? e2);
    err.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = "Unlock";
  }
});

$("gate-reset").addEventListener("click", async () => {
  await clearVault();
  await clearConflictLog();
  // Starting over means starting over: a remembered directory handle is a
  // standing readwrite grant, and leaving one behind would outlive everything
  // else this button erases.
  await platform.mirror?.forget?.();
  await forgetSessionSealedAiKey();
  await platform.clearCache?.();
  location.reload();
});

$("gate-setup").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("setup-error");
  err.hidden = true;
  const button = e.target.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Connecting…";
  try {
    const { key, config, salt, warning } = await createVault({
      password: $("setup-password").value,
      token: $("setup-token").value.trim(),
      owner: $("setup-owner").value.trim(),
      repo: $("setup-repo").value.trim(),
      path: $("setup-path").value.trim() || "bank.lexis.json",
    });
    if (warning) console.warn(warning);
    $("setup-token").value = "";
    $("setup-password").value = "";
    await startWeb(key, { ...config, salt });
  } catch (e2) {
    err.textContent = sentence(e2.message ?? e2);
    err.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = "Connect";
  }
});

/* ---- boot ---- */

async function wireApp() {
  const loadedApp = createApp(
    platform.storage,
    () => {
      sync?.schedule();
      // The typing test filters passages by what is in the bank, so a word added
      // or removed changes what it can serve.
      notifyTypingBankChanged();
    },
    {
      /**
       * The two rescues the core hands back to the interface, because the
       * interface is what holds the key — and the question that decides
       * whether asking either is worth anything.
       *
       * `aiReady` is separate from the two functions because these are
       * installed at boot, before the key has been unsealed, and a keyless
       * device must not so much as look up a root word on their behalf.
       */
      aiReady,
      async suggestSpelling(word, notify) {
        if (!aiReady()) return null;
        notify?.(`No dictionary has “${word}”. Asking AI what you meant…`);
        return await aiSpellFix(aiSettings, word);
      },
      async writeDerivedDefinition(request, notify) {
        if (!aiReady()) return null;
        notify?.(
          `“${request.word}” is only defined as a form of “${request.root}”. Asking AI to write it out…`
        );
        return await aiRootMeaning(aiSettings, request);
      },
    }
  );
  // Navigation uses the presence of app as its readiness guard. Do not
  // publish an empty service while loading, or after a failed disk read.
  await loadedApp.init();
  app = loadedApp;
  initTypingView({ app, getAiSettings: () => aiSettings, aiReady });
  sync = createSyncController({
    app,
    onStatus: applySyncStatus,
    onConflicts: recordConflicts,
    onNotes: (notes) => {
      mirrorNotes = notes;
      // A browser can revoke a backgrounded tab's folder access at any moment.
      // Re-reading the adapter's view of it here is what turns "the folder
      // could not be read" into a button that fixes it.
      const live = platform.mirror?.state?.();
      if (live && live !== mirrorState) mirrorState = live;
      renderMirror();
    },
    onApplied: () => {
      // A sync can change anything; redraw whatever is on screen.
      const active = activeView();
      if (active === "bank") renderBank();
      else if (active === "today") renderToday();
      else if (active === "stats") renderStatsView(app.getBank());
      else if (active === "typing") notifyTypingBankChanged();
      else if (active === "settings") renderSettings();
      else refreshCounts();
    },
  });
}

async function startWeb(key, config) {
  platform.setKey(key);
  await wireApp();
  hideGate();
  await startSync(key, config);
  essayText.value = loadEssayDraft();
  updateEssayCount();
  await initAi(); // after the session key exists, before the bank is painted
  await renderBank();
  addInput.focus();
  requestPersistence(); // upgrade local durability now that we have a gesture
  await sync.now(); // pull whatever the desktop app left behind
  await renderBank();
}

/**
 * Ask the browser to keep our storage instead of evicting it under pressure or
 * after a week away. Fire-and-forget and best-effort: the app works either way,
 * and the copy on GitHub stays the backstop, so this only ever upgrades things.
 * Called from within the unlock/setup submit — a user gesture — because that is
 * when a browser is most willing to grant persistence.
 */
async function requestPersistence() {
  try {
    const result = await platform.requestPersistence?.();
    if (result?.supported) {
      console.info(
        result.persisted
          ? "local storage is persistent — the browser will keep your bank"
          : "local storage is best-effort — the browser may evict it under pressure"
      );
    }
  } catch {
    /* durability is an upgrade, never a requirement */
  }
}
async function startDesktop() {
  await wireApp();
  essayText.value = loadEssayDraft();
  updateEssayCount();
  await initAi(); // the device key comes from Rust; before the bank is painted
  await renderBank();
  addInput.focus();

  // Sync is opt-in on desktop; the app works fully without it.
  if (await hasVault()) {
    // Ask for the password only to unlock sync — the bank itself is already
    // on disk, so the app stays usable if the prompt is never answered.
    applySyncStatus({ text: "Sync is locked", kind: "idle", enabled: true });
    buildDesktopUnlock();
  }
  setTimeout(offerUpdate, 2500); // check quietly after the app settles
}

/**
 * Desktop's sync panel needs its own password prompt. Built here rather than
 * in the markup because the gate's form is web-only and its ids must stay
 * unique in the document.
 */
let desktopUnlockForm = null;

function buildDesktopUnlock() {
  const form = el("form", "page-content");
  form.autocomplete = "off";

  const row = el("div", "px-row");
  const info = el("div", "info");
  const name = el("button", "px-name", "Password");
  name.type = "button";
  info.append(name);
  const control = el("div", "control");
  const pw = el("input", "px-field");
  pw.type = "password";
  pw.autocomplete = "current-password";
  pw.setAttribute("aria-label", "Password");
  control.append(pw);
  row.append(info, control);
  describe(row, { text: "The password that you use for sync on your other devices.", icon: "shield" });

  const submit = button("Unlock sync", null, "primary");
  submit.type = "submit";
  const forget = describe(
    button("Forget sync settings", async () => {
      await clearVault();
      form.remove();
      desktopUnlockForm = null;
      applySyncStatus({ text: "", kind: "idle", enabled: false });
      renderSync();
    }, "danger"),
    { text: "Remove the repository, token and password from this device.", detail: "Your bank stays.", icon: "sync" }
  );
  const actions = el("div", "after-list");
  actions.append(forget, submit);

  form.append(row, actions);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("ds-error");
    err.hidden = true;
    submit.disabled = true;
    submit.textContent = "Unlocking…";
    try {
      const { key, config } = await unlockVault(pw.value);
      pw.value = "";
      await startSync(key, config);
      form.remove();
      desktopUnlockForm = null;
      await sync.now();
      await renderBank();
      renderSync();
    } catch (e2) {
      err.textContent = sentence(e2.message ?? e2);
      err.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = "Unlock sync";
    }
  });

  desktopUnlockForm = form;
  $("sync-setup").before(form);
}

async function boot() {
  if (isDesktop()) {
    platform = createDesktopPlatform();
    await startDesktop();
  } else {
    platform = createWebPlatform();
    if (!cryptoAvailable()) {
      document.body.replaceChildren(
        el("p", "unsupported", "This browser is missing Web Crypto, or the page isn’t on https. Lexis needs both to encrypt your bank.")
      );
      return;
    }
    showGate((await hasVault()) ? "unlock" : "setup");
  }

  // Coming back to the tab is the moment another device's work is most
  // likely to be waiting.
  globalThis.addEventListener("focus", () => sync?.now());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sync?.now();
  });
  // Regaining connectivity — leaving a captive portal, Wi-Fi reconnecting — is
  // the moment to sync at once rather than waiting out a backoff.
  globalThis.addEventListener("online", () => sync?.now());
}

boot().catch((err) => {
  console.error(err);
  sync?.disable();
  app = null;
  appFrame.inert = true;
  // A failed load must be visible before any app action can save over the
  // unreadable file. Keep the error on the gate, above the inactive app.
  const card = el("div", "gate-card px-box");
  const form = el("div", "gate-form");
  form.append(
    el("h1", null, "Couldn’t open lexis"),
    el("p", "gate-error", sentence(err.message ?? err))
  );
  card.append(form);
  $("gate").replaceChildren(card);
  $("gate").hidden = false;
});
