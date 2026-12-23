/**
 * The game menu: one gold cursor, the dialogue box, and the arrow keys.
 *
 * The rules come from Ankimon's design system (docs/design-system.md):
 *
 *  - There is one cursor, for the mouse and the keyboard alike. It is not placed
 *    when a page opens. It appears when somebody points, clicks or presses a key.
 *  - Whatever the cursor is on is explained in the dialogue box, so no row has to
 *    carry its own description and nothing appears that moves the page.
 *  - The arrow keys work like a D-pad: they go to the closest thing in that
 *    direction. Left and right change a setting. Enter and Space work it.
 */

const STOPS =
  "button.px-row, button.px-name, .px-button, .px-nav, .px-tile, .px-tab, .px-link, select.px-field, .stop";
const REGIONS = ".sidebar, .top-bar, .page-tabs, .content-scroll, #commands";
const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
/** How long a result stays before pointing at something else may replace it. */
const HOLD_MS = 2500;
const HOLD_ERROR_MS = 6000;

const byId = (id) => document.getElementById(id);

function isShown(element) {
  return Boolean(element?.isConnected && element.getClientRects().length);
}

/**
 * The first letter as a capital: names and sentences are in sentence case. A file
 * name or an address at the start keeps its own.
 */
export function sentence(text) {
  const value = String(text ?? "");
  if (/^[\w-]*\.\w/.test(value)) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/* ---- the dialogue box ---- */

const descriptions = new WeakMap(); // element -> { text, detail, icon } or a function
let message = { text: "", detail: "", icon: "" }; // the view's own message
let explained = null; // the element being explained
let notice = null; // the status line that has the box
let noticeUntil = 0;
let noticeTimer = null;
let waiting = null; // what the cursor reached while a notice held the box
const unseen = new Set(); // notices that landed while their view was closed
let usingKeys = false; // was the keyboard the last thing used
let quiet = false; // the cursor is being placed for somebody, who hasn't asked anything

/**
 * Says what the dialogue box shows while the cursor is on an element.
 *
 * Only for what a name can't say: a meaning, what a setting changes, what leaves the
 * device, what can't be undone. A box that explains every button is one that nobody
 * reads, and it takes away the message that was there.
 *
 * A function is asked each time, so an explanation can follow a value.
 * `data-help="Sentence.|Detail."` in the markup does the same for fixed text.
 */
export function describe(element, description) {
  descriptions.set(element, description);
  return element;
}

function descriptionOf(element) {
  const known = descriptions.get(element);
  // A function can have nothing to add this time.
  if (known) return (typeof known === "function" ? known() : known) ?? message;
  const [text, detail = ""] = (element.dataset.help ?? "").split("|");
  return { text, detail, icon: element.dataset.icon };
}

function paint({ text, detail = "", icon = "" }, { error = false } = {}) {
  const box = byId("dialogue");
  if (!box) return;
  byId("help-text").textContent = text ?? "";
  byId("help-detail").textContent = detail ?? "";
  box.classList.toggle("error", error);
  const image = box.querySelector("img");
  const src = `icons/${icon || message.icon || "lexis"}.svg`;
  if (image && image.getAttribute("src") !== src) image.setAttribute("src", src);
}

/** The part in brackets at the end of an error is for whoever has to fix it. */
function splitNotice(text) {
  const [, said, detail] = /^(.+?) \((.+)\)\.?$/s.exec(text) ?? [null, text, ""];
  return { text: detail ? `${sentence(said)}.` : sentence(said), detail: sentence(detail) };
}

function repaint() {
  if (notice) {
    paint(splitNotice(notice.textContent), { error: notice.classList.contains("error") });
  } else if (isShown(explained)) {
    paint(descriptionOf(explained));
  } else {
    explained = null;
    paint(message);
  }
}

/** The view's own message. It waits while somebody reads about something else. */
export function say(text, detail = "", icon = "") {
  message = { text, detail, icon };
  repaint();
}

/** After an action, its result matters more than what the cursor is still on. */
export function forgetHelp() {
  explained = null;
}

/** A new view: nothing on the old one is worth explaining any more. */
export function resetMenu() {
  document.querySelectorAll(".current").forEach((row) => row.classList.remove("current"));
  explained = null;
  message = { text: "", detail: "", icon: "" };
  dropNotice();
  repaint();
}

/**
 * What a view still has to say for itself when it is opened again: work that is
 * not finished, or a result that landed while nobody was looking.
 */
export function resumeNotice(view) {
  const lines = [...view.querySelectorAll(".notice")].filter((line) => !line.hidden && line.textContent);
  const line = lines.findLast((one) => unseen.has(one)) ?? lines.find(isBusy);
  if (line) showNotice(line);
}

/** A tab or a new question: a finished result has been read by now. */
export function releaseNotice() {
  if (!notice || isBusy(notice)) return;
  dropNotice();
  repaint();
}

/** Read the explanation again, after the thing it explains has changed. */
export function refreshHelp() {
  if (!notice) repaint();
}

/** A notice that ends in an ellipsis is still being worked on. */
const isBusy = (line) => /…$/.test(line.textContent);

function dropNotice() {
  clearTimeout(noticeTimer);
  notice = null;
  waiting = null;
}

function showNotice(line) {
  dropNotice();
  notice = line;
  unseen.delete(line);
  explained = null;
  if (!isBusy(line)) {
    const hold = line.classList.contains("error") ? HOLD_ERROR_MS : HOLD_MS;
    noticeUntil = Date.now() + hold;
    // Whatever the cursor reached in the meantime gets its turn.
    noticeTimer = setTimeout(() => {
      if (!isShown(waiting)) return;
      const next = waiting;
      dropNotice();
      explained = next;
      repaint();
    }, hold);
    noticeTimer.unref?.();
  }
  repaint();
}

/**
 * Status lines speak through the dialogue box.
 *
 * Each feature still owns its line and writes to it as it always has: set the
 * text, show it, mark it `error`. The lines themselves are never drawn. The most
 * recent one takes the box, which is what keeps a result from appearing in the
 * middle of a page and pushing everything below it down.
 */
function watchNotices() {
  const Observer = globalThis.MutationObserver ?? document.defaultView?.MutationObserver;
  if (!Observer) return;
  const observer = new Observer((records) => {
    for (const line of new Set(records.map(({ target }) => target))) {
      if (line.hidden || !line.textContent) {
        unseen.delete(line);
        if (line !== notice) continue;
        dropNotice();
        repaint();
      } else if (line.closest(".view.active, .page-foot")) {
        showNotice(line);
      } else {
        unseen.add(line); // for when its view is opened again
      }
    }
  });
  for (const line of document.querySelectorAll(".notice")) {
    observer.observe(line, { childList: true, attributes: true, attributeFilter: ["hidden", "class"] });
  }
}

/* ---- the cursor ---- */

function rowOf(target) {
  return target.closest?.(".px-row, .command") ?? null;
}

/** Moves the cursor to what somebody pointed at, and explains it. */
export function point(target) {
  if (!target?.closest || !target.closest(".app, dialog, .drop-menu")) return;
  const row = rowOf(target);
  const lit = row?.querySelector(".px-name") && !row.disabled ? row : null;
  const stop = lit ?? target.closest(STOPS);
  if (stop) {
    document.querySelectorAll(".current").forEach((other) => {
      if (other !== lit && !other.closest(".px-places, .px-menu")) other.classList.remove("current");
    });
    lit?.classList.add("current");
  }
  if (quiet) return;
  let source = target;
  while (source && !descriptions.has(source) && !source.dataset?.help) source = source.parentElement;
  // Most things say what they are by their name, and then the view's own message
  // comes back: the last row's explanation isn't about this one.
  if (!source && !stop) return;
  if (!notice && source === explained) return;
  if (notice && (isBusy(notice) || Date.now() < noticeUntil)) {
    waiting = source;
    return;
  }
  dropNotice();
  explained = source;
  repaint();
}

/* ---- the arrow keys ---- */

const openDialog = () => [...document.querySelectorAll("dialog[open], .pop-up-layer:not([hidden])")].pop();

function stops(root) {
  return [...root.querySelectorAll(STOPS)].filter(
    (stop) => !stop.disabled && isShown(stop)
  );
}

/** The closest stop in that direction. What is off to the side costs more. */
function closest(from, [dx, dy], choices) {
  const a = from.getBoundingClientRect();
  let best = null;
  let lowest = Infinity;
  for (const stop of choices) {
    if (stop === from) continue;
    const b = stop.getBoundingClientRect();
    const ahead = dx
      ? dx > 0 ? b.left - a.right : a.left - b.right
      : dy > 0 ? b.top - a.bottom : a.top - b.bottom;
    if (ahead < -4) continue;
    const aside = dx
      ? Math.max(b.top - a.bottom, a.top - b.bottom, 0)
      : Math.max(b.left - a.right, a.left - b.right, 0);
    const cost = ahead + 3 * aside;
    if (cost < lowest) [best, lowest] = [stop, cost];
  }
  return best;
}

/** The top of a page: its first row, before any button that is above the list. */
function topOfPage(choices) {
  const inPage = choices.filter((stop) => stop.closest(".content-scroll"));
  return inPage.find((stop) => stop.matches("button.px-row, button.px-name")) ??
    inPage.find((stop) => stop.tabIndex === 0) ??
    inPage[0];
}

/** Where the arrow keys start when nothing has the cursor yet. */
function firstStop(choices, withTabs = false) {
  return (withTabs ? choices.find((stop) => stop.matches('.px-tab[aria-current="true"]')) : null) ??
    choices.find((stop) => stop.closest("#commands")) ??
    topOfPage(choices) ??
    choices.find((stop) => stop.closest("main")) ??
    choices[0];
}

/**
 * From one part of the screen to the next, like a D-pad: the sections are on the
 * left, the tabs above and the page below. Coming to the sections or the tabs lands
 * on the open one. Whatever happens to be level with the cursor means nothing there.
 */
function nextRegion(from, arrow, choices) {
  const sidebar = document.querySelector(".sidebar");
  const inside = Boolean(sidebar?.contains(from));
  const others = choices.filter((stop) => stop.closest(REGIONS) !== from.closest(REGIONS));
  const outside = others.filter((stop) => !sidebar?.contains(stop));
  const page = document.querySelector("main")?.getBoundingClientRect();
  // In a narrow window the sidebar is a bar above the page, and up leads there.
  const beside = sidebar && page && sidebar.getBoundingClientRect().right <= page.left + 1;
  if (beside && inside) return arrow[0] > 0 ? firstStop(outside, true) : null;
  if (beside && arrow[0] < 0) return choices.find((stop) => stop.matches('.sidebar .px-nav[aria-current="true"]'));
  if (arrow[0] < 0) return null;
  // Down from any tab is the top of its page.
  if (arrow[1] > 0 && from.closest(".page-tabs")) {
    const top = topOfPage(others);
    if (top) return top;
  }
  const next = closest(from, arrow, beside ? outside : others);
  const tabs = next?.closest(".page-tabs");
  return (tabs && choices.find((stop) => tabs.contains(stop) && stop.matches('[aria-current="true"]'))) ?? next;
}

export function placeCursor(stop) {
  if (!stop) return;
  stop.focus({ preventScroll: true });
  stop.scrollIntoView?.({ block: "nearest" });
}

function scrollOn(list, dy) {
  const before = list.scrollTop;
  list.scrollBy(0, dy * 90);
  return list.scrollTop !== before;
}

function move(arrow) {
  const dialog = openDialog();
  const root = dialog ?? document.querySelector(".app");
  const choices = stops(root);
  const active = document.activeElement;
  const from = [active, document.querySelector(".current button, button.current")].find(
    (stop) => stop && root.contains(stop) && (choices.includes(stop) || stop === active) && stop !== document.body
  );
  if (!from) {
    placeCursor(firstStop(choices));
    return;
  }

  // Left and right change a setting: a switch moves with the key.
  const row = arrow[0] ? from.closest(".px-row") : null;
  if (row && !from.matches(".px-button, .px-tile")) {
    const toggle = row.querySelector(".px-switch");
    const step = row.querySelector(arrow[0] > 0 ? ".px-arrow.next" : ".px-arrow.previous");
    if (toggle) {
      const on = (toggle.getAttribute("aria-checked") ?? toggle.getAttribute("aria-pressed")) === "true";
      if (on !== arrow[0] > 0) toggle.click();
      return;
    }
    if (step) {
      step.click();
      return;
    }
  }

  // Finish one part of the screen before moving on to the next.
  const region = from.closest(REGIONS);
  const near = closest(from, arrow, choices.filter((stop) => stop.closest(REGIONS) === region));
  const list = from.closest(".content-scroll, .scroll-list");
  // Read to the end of a list before leaving it.
  if (arrow[1] && list && !(near && list.contains(near)) && scrollOn(list, arrow[1])) return;
  const next = near ?? (dialog ? null : nextRegion(from, arrow, choices));
  if (!next) return;
  placeCursor(next);
  // Going along the sections or the tabs opens each one, as in the games.
  if (near && next.matches(".px-tab, .sidebar-nav .px-nav") && from.matches(".px-tab, .px-nav")) next.click();
}

/** Text belongs to the field it is typed in. Only up and down can leave a line. */
function keepsArrow(target, key) {
  if (target.matches?.("textarea, [contenteditable], #tt-input")) return true;
  if (target.matches?.('input[type="number"], input[type="range"]')) return true;
  return Boolean(target.matches?.("input")) && !["ArrowUp", "ArrowDown"].includes(key);
}

function onKeyDown(event) {
  usingKeys = true;
  if (event.defaultPrevented || event.isComposing) return;
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const { target, key } = event;
  if (event.repeat && (key === "Enter" || key === " ") && target.matches?.("button")) {
    event.preventDefault(); // holding Enter must not grade a whole deck
    return;
  }
  if ((key === "Enter" || key === " ") && target.matches?.(".px-stepper select")) {
    event.preventDefault(); // or the system would open its own list
    stepSelect(target, 1);
    return;
  }
  if (!ARROWS[key] || keepsArrow(target, key)) return;
  event.preventDefault();
  move(ARROWS[key]);
}

/** The next choice between two arrows. After the last one comes the first. */
function stepSelect(select, by) {
  if (!select || select.disabled) return;
  select.selectedIndex = (select.selectedIndex + by + select.length) % select.length;
  select.dispatchEvent(new (document.defaultView?.Event ?? Event)("change", { bubbles: true }));
  refreshHelp();
}

/**
 * The whole row works: a click anywhere on it flips the switch, takes the next
 * choice or goes to the field.
 */
function onClick(event) {
  const arrow = event.target.closest?.(".px-stepper > .px-arrow");
  if (arrow) {
    stepSelect(arrow.parentElement.querySelector("select"), arrow.matches(".previous") ? -1 : 1);
    return;
  }
  const row = event.target.closest?.(".px-row");
  if (!row || row.matches("button")) return;
  const control = event.target.closest("button, input, select, textarea, a, label");
  if (control && !control.matches(".px-name")) return;
  const change = row.querySelector(".px-switch, .px-arrow.next");
  if (change) {
    if (!change.disabled) change.click();
    return;
  }
  const field = [...row.querySelectorAll("input:not([type=file]), select, textarea")].find(
    (one) => !one.closest("[hidden]")
  );
  if (field && !field.disabled) {
    field.focus();
    if (field.matches("select")) field.dispatchEvent(new Event("open-menu", { bubbles: true }));
    else if (field.matches('[type="number"]')) field.select();
    return;
  }
  // Only a lone, harmless button. A click beside Disconnect must not disconnect.
  const buttons = row.querySelectorAll(".control :is(.px-button, .px-select)");
  if (buttons.length === 1 && !buttons[0].matches(".danger, :disabled")) buttons[0].click();
}

/* ---- parts that take more than one element ---- */

/** A switch says On or Off as well as showing it. */
export function setSwitch(button, on, [yes, no] = ["On", "Off"]) {
  button.setAttribute(button.hasAttribute("aria-pressed") ? "aria-pressed" : "aria-checked", String(on));
  const word = button.querySelector("span");
  if (word) word.textContent = on ? yes : no;
}

export function isOn(button) {
  return (button.getAttribute("aria-pressed") ?? button.getAttribute("aria-checked")) === "true";
}

/**
 * The battle menu: a second box beside the dialogue box, with what to do next.
 *
 * Each command is { label, run }. The box beside it asks a question, and the question
 * stays there while somebody chooses: a command says what it does by its name. With
 * the keyboard in use the cursor goes to `prefer`, because the command it was on has
 * just gone away.
 */
export function showCommands(commands, { className = "", label = "What to do next", prefer = 0 } = {}) {
  const box = byId("commands");
  if (!box) return [];
  const list = document.createElement("div");
  list.className = `command-list ${className}`.trim();
  const buttons = (commands ?? []).map((command) => {
    const cell = document.createElement("div");
    cell.className = "command";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "px-name";
    button.textContent = command.label;
    button.addEventListener("click", (event) => command.run(event));
    cell.append(button);
    list.append(cell);
    return button;
  });
  const inBox = box.contains(document.activeElement);
  const lost = usingKeys && (inBox || (buttons.length > 0 && document.activeElement === document.body));
  box.setAttribute("aria-label", label);
  box.replaceChildren(list);
  box.hidden = !buttons.length;
  if (explained && !isShown(explained)) refreshHelp();
  if (lost) {
    // The question stays in the dialogue box until the cursor moves. With no
    // commands left, the keyboard goes back to the place that is open.
    const next = buttons.length ? buttons[prefer] : document.querySelector('.sidebar-nav [aria-current="true"]');
    quiet = true;
    next?.focus({ preventScroll: true });
    quiet = false;
  }
  return buttons;
}

/**
 * Draws a list again without taking the cursor away.
 *
 * Rows are told apart by `data-key`. The row that had the cursor gets it back, and
 * so does the control that had the focus, or every change would throw somebody
 * who uses the keyboard back to the top of the page. If that row is gone, the one
 * that took its place gets the focus.
 */
export function redraw(container, draw) {
  const keyed = () => [...container.querySelectorAll("[data-key]")];
  const controls = (row) => [...row.querySelectorAll("button, input, select")];
  const described = (row) => [row, ...row.querySelectorAll("*")].filter((one) => descriptions.has(one));
  const rowAround = (element) => (element && container.contains(element) ? element.closest("[data-key]") : null);

  const active = document.activeElement;
  const held = rowAround(active);
  const place = held && { key: held.dataset.key, row: keyed().indexOf(held), at: controls(held).indexOf(active) };
  const lit = rowAround(container.querySelector(".current"))?.dataset.key;
  const told = rowAround(explained);
  const story = told && { key: told.dataset.key, at: described(told).indexOf(explained) };
  const scroller = container.closest(".content-scroll");
  const top = scroller?.scrollTop ?? 0;

  draw();

  const rows = keyed();
  const find = (key) => rows.find((row) => row.dataset.key === key);
  if (scroller) scroller.scrollTop = top;
  const again = lit === undefined ? null : find(lit);
  (again?.matches(".px-row") ? again : again?.querySelector(".px-row"))?.classList.add("current");
  if (story) {
    const row = find(story.key);
    explained = (row && described(row)[story.at]) ?? null;
  }
  if (place) {
    const same = find(place.key);
    const row = same ?? rows[Math.min(place.row, rows.length - 1)];
    if (row) (controls(row)[same ? place.at : 0] ?? controls(row)[0])?.focus({ preventScroll: true });
  }
  refreshHelp();
}

/* ---- wiring ---- */

/** Every icon the dialogue box can show, fetched before the first one is wanted. */
const ICONS = [
  "ai", "about", "bank", "best", "conflict", "essay", "export", "folder", "key", "review", "settings",
  "shield", "stats", "sync", "theme", "today", "typing",
];

export function installMenu() {
  watchNotices();
  ICONS.forEach((name) => { document.createElement("img").src = `icons/${name}.svg`; });
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("click", onClick);
  document.addEventListener("focusin", (event) => point(event.target));
  document.addEventListener("pointerdown", () => { usingKeys = false; }, true);
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || event.buttons) return;
    point(event.target);
    // Enter must work the item under the cursor, so the focus goes with it.
    const row = rowOf(event.target);
    const stop = event.target.closest?.(STOPS) ??
      (row?.matches("button") ? row : row?.querySelector("button.px-name"));
    const active = document.activeElement;
    if (stop && stop !== active && !stop.disabled && active?.matches?.(STOPS) && !active.matches("select")) {
      stop.focus({ preventScroll: true });
    }
  });
}
