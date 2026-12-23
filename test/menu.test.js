/**
 * The cursor and the dialogue box, which every view leans on.
 *
 * jsdom has no layout, so what depends on where things are (the arrow keys going
 * to the closest thing) is checked in a real browser instead. What is here is the
 * bookkeeping: one cursor, who has the dialogue box, and nothing lost on a redraw.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
const dom = new JSDOM(html, { url: "https://lexis.test/", pretendToBeVisual: true });
const { document, Event, KeyboardEvent } = dom.window;
globalThis.document = document;
globalThis.Event = Event;
dom.window.Element.prototype.getClientRects = () => [{}]; // everything is on screen

const menu = await import("../src/menu.js");
menu.installMenu();

const $ = (id) => document.getElementById(id);
const help = () => [$("help-text").textContent, $("help-detail").textContent];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function point(target) {
  const event = new Event("pointermove", { bubbles: true });
  Object.assign(event, { pointerType: "mouse", buttons: 0 });
  target.dispatchEvent(event);
}

function list(...names) {
  const box = document.createElement("div");
  box.append(...names.map((name) => {
    const row = document.createElement("div");
    row.className = "px-row";
    row.dataset.key = name;
    row.innerHTML = `<button class="px-name">${name}</button><button class="px-switch" aria-pressed="false"><span>Off</span></button>`;
    return menu.describe(row, { text: `About ${name}.`, detail: "More." });
  }));
  return box;
}

const page = document.querySelector("#bank-words");

test("the cursor is on one row at a time, and the dialogue box explains that row", () => {
  menu.say("The page’s own message.", "Its detail.");
  assert.deepEqual(help(), ["The page’s own message.", "Its detail."]);
  const box = list("first", "second");
  page.append(box);
  point(box.children[0].querySelector(".px-switch"));
  assert.deepEqual(help(), ["About first.", "More."]);
  point(box.children[1]);
  assert.deepEqual([...document.querySelectorAll(".current")], [box.children[1]]);
  assert.deepEqual(help(), ["About second.", "More."]);
  // The page can say something new, but not over somebody's reading.
  menu.say("Something else.");
  assert.deepEqual(help(), ["About second.", "More."]);
  menu.resetMenu();
  assert.equal(document.querySelector(".current"), null);
  assert.deepEqual(help(), ["", ""], "a new view starts with nothing of the old one");
  box.remove();
});

test("a status line takes the dialogue box, and gives it back when it is hidden", async () => {
  menu.say("The page’s own message.");
  const line = $("add-status");
  line.textContent = "finding “demise”…";
  line.hidden = false;
  await settle();
  assert.deepEqual(help(), ["Finding “demise”…", ""], "in sentence case");
  assert.equal($("dialogue").classList.contains("error"), false);

  const box = list("row");
  page.append(box);
  point(box.children[0]);
  assert.equal(help()[0], "Finding “demise”…", "unfinished work is not talked over");

  line.textContent = "No entry for “xqzt” (the dictionary returned 404)";
  line.classList.add("error");
  await settle();
  assert.deepEqual(help(), ["No entry for “xqzt”.", "The dictionary returned 404"]);
  assert.equal($("dialogue").classList.contains("error"), true);

  line.hidden = true;
  line.classList.remove("error");
  await settle();
  assert.equal(help()[0], "The page’s own message.");
  assert.equal($("dialogue").classList.contains("error"), false);
  box.remove();
});

test("a result that lands after its view was left is told when the view is opened again", async () => {
  menu.say("The bank.");
  const line = $("ai-status");
  line.textContent = "Saved.";
  line.hidden = false;
  await settle();
  assert.equal(help()[0], "The bank.", "it is nobody’s business here");
  const [bank, settings] = [$("view-bank"), $("view-settings")];
  const open = (view) => {
    [bank, settings].forEach((one) => one.classList.toggle("active", one === view));
    menu.resetMenu();
    menu.resumeNotice(view);
  };
  open(settings);
  menu.say("Point at a setting.");
  assert.equal(help()[0], "Saved.");
  open(bank);
  open(settings);
  menu.say("Point at a setting.");
  assert.equal(help()[0], "Point at a setting.", "once is enough");

  line.textContent = "Checking…";
  await settle();
  open(bank);
  open(settings);
  assert.equal(help()[0], "Checking…", "unfinished work still says so");
  line.hidden = true;
  await settle();
  open(bank);
});

test("a finished result makes way for another tab, and unfinished work does not", async () => {
  menu.say("This tab.");
  const line = $("upgrade-status");
  line.textContent = "Finding…";
  line.hidden = false;
  await settle();
  menu.releaseNotice();
  assert.equal(help()[0], "Finding…");
  line.textContent = "Found three.";
  await settle();
  menu.releaseNotice();
  assert.equal(help()[0], "This tab.");
  line.hidden = true;
  await settle();
});

test("a click beside a button presses it only if it is alone and harmless", () => {
  const pressed = [];
  const rowWith = (...buttons) => {
    const row = document.createElement("div");
    row.className = "px-row";
    row.innerHTML = `<button class="px-name">Row</button><div class="control">${buttons.join("")}</div>`;
    row.querySelectorAll(".px-button").forEach((one) => one.addEventListener("click", () => pressed.push(one.textContent)));
    page.append(row);
    row.click();
    row.querySelector(".px-name").click();
    row.remove();
  };
  rowWith('<button class="px-button">View</button>');
  assert.deepEqual(pressed, ["View", "View"]);
  rowWith('<button class="px-button danger">Disconnect</button>');
  rowWith('<button class="px-button">Forget</button>', '<button class="px-button">Reconnect</button>');
  assert.deepEqual(pressed, ["View", "View"]);
  // The rows this is about, as they are in the page
  for (const id of ["sync-disconnect", "mirror-off", "mirror-off-dormant", "gate-reset", "ai-remove"]) {
    assert.ok($(id).matches(".danger"), `#${id} can’t be undone`);
  }
});

test("a click anywhere on a row works its control, once", () => {
  const box = list("row");
  page.append(box);
  const toggle = box.querySelector(".px-switch");
  let clicks = 0;
  toggle.addEventListener("click", () => { menu.setSwitch(toggle, !menu.isOn(toggle)); clicks++; });
  box.children[0].click();
  assert.equal(menu.isOn(toggle), true);
  assert.equal(toggle.textContent, "On", "a switch also says it");
  box.querySelector(".px-name").click();
  toggle.click();
  assert.equal(clicks, 3, "the switch itself is not clicked twice");
  box.remove();
});

test("the arrows of a stepper go round", () => {
  const select = $("settings-theme");
  const seen = [];
  select.addEventListener("change", () => seen.push(select.value));
  select.value = "auto";
  $("theme-row").querySelector(".next").click();
  $("theme-row").querySelector(".next").click();
  $("theme-row").click(); // the row takes the next choice too
  $("theme-row").querySelector(".previous").click();
  assert.deepEqual(seen, ["dark", "light", "auto", "light"]);
});

test("drawing a list again keeps the cursor, the focus and the explanation", () => {
  const box = list("first", "second");
  page.append(box);
  point(box.children[1]);
  box.children[1].querySelector(".px-switch").focus();
  menu.redraw(box, () => box.replaceChildren(...list("second", "third").children));
  assert.equal(document.querySelector(".current").dataset.key, "second");
  assert.equal(document.activeElement, box.children[0].querySelector(".px-switch"));
  assert.equal(help()[0], "About second.");
  menu.redraw(box, () => box.replaceChildren(...list("third").children));
  assert.equal(document.activeElement.closest("[data-key]").dataset.key, "third", "the row is gone, so its neighbour has the focus");
  box.replaceChildren(...list("third").children);
  menu.redraw(box, () => box.replaceChildren());
  assert.equal(document.querySelector("#bank-words .current"), null);
  box.remove();
});

test("what is explained can be inside its row, as the words of the bank are", () => {
  const entry = () => {
    const wrap = document.createElement("article");
    wrap.dataset.key = "demise";
    wrap.innerHTML = '<button class="px-row"><span class="px-name">demise</span></button>';
    menu.describe(wrap.firstChild, { text: "The end of something." });
    return wrap;
  };
  const box = document.createElement("div");
  box.append(entry());
  page.append(box);
  menu.say("The bank.");
  point(box.querySelector(".px-name"));
  menu.redraw(box, () => box.replaceChildren(entry()));
  assert.equal(help()[0], "The end of something.");
  assert.ok(box.querySelector(".px-row").matches(".current"));
  box.remove();
});

test("commands run, and holding Enter does not run them over and over", () => {
  let runs = 0;
  const [first] = menu.showCommands([{ label: "Show answer", run: () => runs++ }, { label: "Skip", run() {} }]);
  assert.equal($("commands").hidden, false);
  first.click();
  assert.equal(runs, 1);
  const held = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
  first.dispatchEvent(held);
  assert.equal(held.defaultPrevented, true);
  menu.showCommands(null);
  assert.equal($("commands").hidden, true);
});

test("the question stays while somebody chooses, and a name that says enough is not explained", () => {
  menu.resetMenu();
  menu.say("Do you remember what “demise” means?", "Press Space to find out.");
  const box = list("first");
  page.append(box);
  point(box.children[0]);
  assert.equal(help()[0], "About first.");
  const [show] = menu.showCommands([{ label: "Show answer", run() {} }]);
  point(show);
  assert.deepEqual(help(), ["Do you remember what “demise” means?", "Press Space to find out."]);
  assert.ok(show.closest(".command").matches(".current"), "it still has the cursor");
  // A description can have nothing to add
  menu.describe(box.children[0], () => null);
  point(box.children[0]);
  assert.equal(help()[0], "Do you remember what “demise” means?");
  menu.showCommands(null);
  box.remove();
});

test("sentence case leaves file names and addresses alone", () => {
  assert.equal(menu.sentence("disk full"), "Disk full");
  assert.equal(menu.sentence("bank.json is not valid JSON"), "bank.json is not valid JSON");
  assert.equal(menu.sentence("api.github.com did not answer"), "api.github.com did not answer");
  assert.equal(menu.sentence(undefined), "");
});

test("the theme is set before anything else, and follows the system until somebody chooses", async () => {
  const source = await readFile(new URL("../src/theme.js", import.meta.url), "utf8");
  const open = (light, saved) => {
    const page = new JSDOM('<meta name="theme-color" content=""><body>', { url: "https://lexis.test/", runScripts: "outside-only" });
    page.window.matchMedia = () => ({ matches: light, addEventListener() {} });
    if (saved) page.window.localStorage.setItem("lexis-theme", saved);
    page.window.eval(source);
    return page.window;
  };
  assert.equal(open(true).document.documentElement.dataset.theme, "light");
  assert.equal(open(false).document.documentElement.dataset.theme, "dark");
  assert.equal(open(true, "dark").document.documentElement.dataset.theme, "dark");
  assert.equal(open(false, "sepia").document.documentElement.dataset.theme, "dark", "an unknown choice is no choice");
  const page = open(false);
  page.lexisTheme.set("light");
  assert.equal(page.document.documentElement.dataset.theme, "light");
  assert.equal(page.localStorage.getItem("lexis-theme"), "light");
});
