/**
 * The typing view as somebody works it: the modes, the filters, the settings page
 * and the dialogue box, with the real document under them.
 *
 * What is worth holding on to here is who has the keyboard. The test takes it
 * whenever it can, and every place that must not let it — the settings, a list
 * that is still open, somebody going along the tabs with the arrow keys — was a
 * bug once or would be an easy one to make.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
const SETTINGS_KEY = "lexis-typing-settings";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
async function until(predicate, what, tries = 400) {
  for (let i = 0; i < tries; i++) {
    if (predicate()) return;
    await settle();
  }
  throw new Error(`timed out waiting for ${what}`);
}

const { window } = new JSDOM(html, { pretendToBeVisual: true });
const { document } = window;
const stored = new Map([[SETTINGS_KEY, JSON.stringify({ mode: "words", wordCount: 10, quickRestart: "off" })]]);
globalThis.document = document;
globalThis.localStorage = {
  getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, String(value)),
};
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.innerHeight = 720;
globalThis.innerWidth = 1180;

const view = await import("../src/typing-view.js");
view.installTypingView();
view.initTypingView({
  app: { listWords: () => [], dueWords: () => [], getBank: () => ({ today: { words: [] } }) },
  getAiSettings: () => ({}),
  aiReady: () => false,
});
document.querySelector(".view.active").classList.remove("active");
document.getElementById("view-typing").classList.add("active");

const byId = (id) => document.getElementById(id);
const settings = () => JSON.parse(stored.get(SETTINGS_KEY));
const help = () => byId("help-text").textContent;
const words = () => [...document.querySelectorAll("#tt-words .tt-word")].map((node) => node.textContent);
const settingRow = (key) => document.querySelector(`#tt-settings-list [data-key="${key}"]`);

/** A click with the mouse, or one that a key made. */
function click(node, { mouse = true } = {}) {
  const type = mouse ? "pointerdown" : "keydown";
  node.dispatchEvent(new window.Event(type, { bubbles: true }));
  node.click();
}
const typing = () => document.activeElement === byId("tt-input");

test("going past the view with the arrow keys does not hand over the keyboard", async () => {
  view.renderTypingView({ takeFocus: false });
  await until(() => words().length === 10, "a passage");
  await settle();
  assert.equal(typing(), false);
  assert.equal(help(), "10 common words.");

  view.suspendTypingView();
  view.renderTypingView();
  await until(typing, "the keyboard");
});

test("a mode picked with the mouse is typed next, one picked with the keyboard is not", async () => {
  const tab = (mode) => document.querySelector(`#tt-modes [data-tab="${mode}"]`);
  const engaged = [];
  for (const mouse of [false, true]) {
    byId("tt-input").blur();
    click(tab("time"), { mouse });
    await until(() => help().startsWith("60 seconds"), "the timed test");
    await settle();
    engaged.push(typing());
    click(tab("words"), { mouse });
    await until(() => help().startsWith("10"), "the words test");
  }
  assert.deepEqual(engaged, [false, true]);
  assert.equal(settings().mode, "words");
  assert.equal(document.querySelectorAll("#tt-modes [aria-current]").length, 1);
});

test("the settings take the place of the test, and it does not get the keyboard back early", async () => {
  click(byId("tt-open-settings"));
  assert.equal(byId("tt-settings").hidden, false);
  assert.equal(byId("tt-test").hidden, true);
  assert.equal(typing(), false);

  // A setting that starts another test behind the page.
  const before = words().join(" ");
  const arrow = settingRow("wordCount").querySelector(".px-arrow.next");
  const select = settingRow("wordCount").querySelector("select");
  arrow.focus();
  select.value = "25";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  await until(() => words().length === 25, "the longer test");
  assert.notEqual(words().join(" "), before);
  assert.equal(document.activeElement, arrow, "the focus stays where it was");
  assert.equal(settings().wordCount, 25);
});

test("a change writes into the rows, and draws them again only when they differ", async () => {
  click(document.querySelector('#tt-sections [data-tab="behaviour"]'));
  const row = settingRow("minWpm");
  const input = row.querySelector("input");
  input.value = "999";
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(settings().minWpm, 250, "clamped");
  assert.equal(settingRow("minWpm"), row, "the same row, so that a click on its way still lands");
  assert.equal(input.value, "250", "and it says what was kept");

  click(document.querySelector('#tt-sections [data-tab="sound"]'));
  assert.equal(settingRow("soundVolume"), null);
  settingRow("soundOnClick").querySelector(".px-switch").click();
  assert.equal(settingRow("soundOnClick").querySelector(".px-switch").textContent, "On");
  assert.ok(settingRow("soundVolume"), "the volume appears with the sound");
});

test("the control follows the options", () => {
  click(document.querySelector('#tt-sections [data-tab="appearance"]'));
  assert.ok(settingRow("timerStyle").querySelector(".px-stepper"), "four short names step");
  assert.ok(settingRow("caretStyle").querySelector("select.px-field"), "five are a list");
  assert.ok(settingRow("blindMode").querySelector(".px-switch"));
  assert.ok(settingRow("fontSize").querySelector(".px-field.numeric"));
});

test("Done goes back to the test and types on", async () => {
  click(document.querySelector("#tt-settings .top-tools .primary"));
  assert.equal(byId("tt-settings").hidden, true);
  assert.equal(byId("tt-test").hidden, false);
  assert.ok(typing());
});

test("several lengths can be chosen before the list closes", async () => {
  click(document.querySelector('#tt-modes [data-tab="quote"]'));
  await until(() => /passages? to draw from/.test(help()), "the library", 4000);
  const lengths = document.querySelector("#tt-bar .px-select");
  assert.equal(lengths.textContent, "Medium");
  click(lengths);
  const pick = (name) => [...document.querySelectorAll('.drop-menu [role="option"]')].find((option) => option.textContent === name).pick();
  pick("Long");
  await settle();
  await settle();
  assert.equal(typing(), false, "the test leaves the open list alone");
  assert.equal(document.querySelector("#tt-bar .px-select"), lengths, "and so does the line of filters");
  assert.equal(lengths.textContent, "2 lengths");
  pick("Long");
  pick("Medium");
  assert.deepEqual(settings().quoteLengths, ["medium"], "the last one stays on");
});

test("leaving closes the settings, so a visit starts at the test", () => {
  click(byId("tt-open-settings"));
  view.suspendTypingView();
  assert.equal(byId("tt-settings").hidden, true);
  assert.equal(byId("tt-test").hidden, false);
});
