import { buildStats } from "./core/stats.js";
import { describe, say } from "./menu.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatDate(date, options) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", options);
}

const plural = (count, noun) => `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

const dayAndMonth = (date) => formatDate(date, { day: "numeric", month: "long" });

/** A number over its name, for what can be read but not changed. */
function fact(value, name) {
  const node = el("div", "fact");
  node.append(el("dd", null, String(value)), el("dt", null, name));
  return node;
}

/**
 * A column for each day. `explain` says how much one day had, for the dialogue
 * box and for screen readers.
 *
 * Every column is a stop for the arrow keys, but only one of them is a stop for
 * Tab, or getting past the charts would take sixty presses.
 */
function chart(title, points, key, explain) {
  const section = el("section", `stats-chart stats-${key}`);
  const heading = el("h3", "px-section", title);
  const total = points.reduce((sum, point) => sum + point[key], 0);
  heading.append(el("span", null, `${total.toLocaleString()} in ${points.length} days`));

  const days = el("div", "stats-days");
  days.setAttribute("role", "group");
  days.setAttribute("aria-label", `${title}, day by day`);
  days.style.setProperty("--days", points.length);

  // A month of one word a day should look steady, not like a row of records.
  const max = Math.max(2, ...points.map((point) => point[key]));
  const last = points.length - 1;
  points.forEach((point, i) => {
    const value = point[key];
    const day = el("span", "stats-day stop");
    const name = formatDate(point.date, { weekday: "long", day: "numeric", month: "long" });
    const text = `${name}: ${explain(value).replace(/^0 /, "no ")}.`;
    day.dataset.key = `${key} ${point.date}`;
    day.tabIndex = i === last ? 0 : -1;
    day.setAttribute("role", "img");
    day.setAttribute("aria-label", text);
    describe(day, { text });
    const column = el("i", value ? null : "off");
    if (value) column.style.setProperty("--level", `${(value / max) * 100}%`);
    day.append(column);
    // One date a week, and the two ends.
    if (i === last || (i % 7 === 0 && last - i > 3)) {
      day.append(el("span", "stats-date", formatDate(point.date, { day: "numeric", month: "short" })));
    }
    days.append(day);
  });

  days.addEventListener("focusin", ({ target }) => {
    for (const day of days.querySelectorAll('[tabindex="0"]')) day.tabIndex = -1;
    target.tabIndex = 0;
  });
  // The focus is the cursor here, for the mouse too. A column that lit up under a
  // resting mouse would be a second one as soon as the arrow keys moved on.
  days.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || event.buttons) return;
    const day = event.target.closest(".stats-day");
    if (day && day !== document.activeElement) day.focus({ preventScroll: true });
  });

  section.append(heading, days);
  return section;
}

export function installStatsView() {
  if (document.getElementById("view-stats")) return;

  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "stats.css";
  style.dataset.lexisStats = "";
  document.head.append(style);

  const link = el("button", "px-nav");
  link.type = "button";
  link.dataset.view = "stats";
  const icon = el("img");
  icon.src = "icons/stats.svg";
  icon.alt = "";
  link.append(icon, el("span", null, "Stats"));
  const links = document.querySelector(".sidebar-nav");
  links.insertBefore(link, links.querySelector('[data-view="essay"]'));

  const view = el("section", "view");
  view.id = "view-stats";
  view.setAttribute("aria-labelledby", "stats-title");
  const bar = el("header", "top-bar");
  const title = el("h2", "page-title", "Stats");
  title.id = "stats-title";
  bar.append(title, el("p", "page-note"));
  const scroll = el("div", "content-scroll");
  scroll.append(el("div", "page-content"));
  view.append(bar, scroll);
  const essayView = document.getElementById("view-essay");
  essayView.parentNode.insertBefore(view, essayView);

  // A press on nothing in particular, such as the gap between two columns, takes the
  // focus away. The dialogue box still explains that day, so the cursor stays on it.
  document.addEventListener("mousedown", (event) => {
    if (!document.activeElement?.matches(".stats-day")) return;
    if (!event.target.closest("button, input, select, textarea, a, label, [tabindex]")) event.preventDefault();
  });
}

export function renderStatsView(bank) {
  const view = document.getElementById("view-stats");
  if (!view) return;

  const stats = buildStats(bank);
  const { totals, window: recent } = stats;
  const note = view.querySelector(".page-note");
  const page = view.querySelector(".page-content");

  // Activity outlives its word, so an empty bank can still have some.
  if (!recent.active_days && !Object.values(totals).some(Boolean)) {
    const empty = el("div", "empty-state");
    const icon = el("img");
    icon.src = "icons/stats.svg";
    icon.alt = "";
    empty.append(icon, el("h3", null, "Nothing to count yet"), el("p", null, "Add words to your bank first."));
    note.textContent = "";
    page.replaceChildren(empty);
    say("You have no activity yet.", "Every word you add or review is counted here.", "stats");
    return;
  }

  note.textContent = `${dayAndMonth(stats.start)} to ${dayAndMonth(stats.end)}`;

  const facts = el("dl", "facts");
  facts.append(
    fact(totals.words.toLocaleString(), "Words"),
    fact(totals.reviews.toLocaleString(), "Reviews"),
    fact(plural(totals.streak, "day"), "Streak"),
    fact(totals.essay_uses.toLocaleString(), "Essay uses")
  );

  // A sync can redraw this at any moment. The cursor stays on its day.
  const held = page.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  page.replaceChildren(
    facts,
    chart("Words added", stats.daily, "added", (count) => `${plural(count, "word")} added`),
    chart("Reviews", stats.daily, "reviews", (count) => plural(count, "review"))
  );

  say(
    recent.active_days
      ? `You were active on ${recent.active_days} of the last ${stats.days} days.`
      : `You weren’t active in the last ${stats.days} days.`,
    stats.history.limited
      ? "Older versions kept only the last review of each word, so earlier ones can’t be counted."
      : "Removing a word keeps what you did with it.",
    "stats"
  );
  if (held) page.querySelector(`[data-key="${held}"]`)?.focus({ preventScroll: true });
}
