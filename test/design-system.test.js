/**
 * Keeps every screen on the pixel UI.
 *
 * The rules are in docs/design-system.md: colors and parts live in pixel-ui.css, the
 * other stylesheets only do layout, corners are stepped, nothing comes from the
 * internet, and both themes can be read. A stylesheet or icon that is new in src/ is
 * checked without being listed here.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { JSDOM } from "jsdom";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path) => readFileSync(join(SRC, path), "utf8");
const filesIn = (folder, ending) =>
  readdirSync(join(SRC, folder)).filter((name) => name.endsWith(ending)).sort().map((name) => join(folder, name));

const PARTS = "pixel-ui.css";
const PAGE = read("index.html");
const page = new JSDOM(PAGE).window.document;
// Not vendor/ and data/: neither draws anything.
const SCRIPTS = [".", "core", "platform"].flatMap((folder) => filesIn(folder, ".js"));

/** Fails with one line for each thing that breaks a rule. */
function none(problems, rule) {
  assert.ok(!problems.length, `${rule}\n  ${problems.join("\n  ")}`);
}

/* ---- reading a stylesheet ---- */

/**
 * The blocks of a stylesheet: { selector, inside, line, declarations }. `inside` is
 * what they are nested in, such as a media query. The frames are data URLs, so a
 * brace or semicolon only counts outside quotes and parentheses.
 */
function parse(css, name) {
  const blocks = [];
  const open = [{ declarations: [] }];
  let from = 0;
  let quote = "";
  let depth = 0;
  const take = (end) => {
    const text = css.slice(from, end);
    const start = from + text.length - text.trimStart().length;
    from = end + 1;
    return { text: text.trim(), line: css.slice(0, start).split("\n").length };
  };
  const declare = (end) => {
    const { text, line } = take(end);
    const colon = text.indexOf(":");
    if (colon > 0) open.at(-1).declarations.push({ name: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim(), line });
  };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth) continue;
    else if (c === ";") declare(i);
    else if (c === "{") {
      const { text, line } = take(i);
      const block = { selector: text, inside: open.slice(1).map((outer) => outer.selector), line, declarations: [] };
      blocks.push(block);
      open.push(block);
    } else if (c === "}") {
      declare(i);
      open.pop();
      assert.ok(open.length, `${name} has a } without its {`);
    }
  }
  assert.equal(open.length, 1, `${name}:${open.at(-1).line} has a { without its }`);
  return blocks;
}

// Comments leave their lines behind, so that a problem can say where it is.
const SHEETS = filesIn(".", ".css").map((name) => {
  const text = read(name).replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  const blocks = parse(text, name);
  return {
    name,
    text,
    blocks,
    declarations: blocks.flatMap((block) => block.declarations.map((declaration) => ({ ...declaration, block }))),
  };
});
const parts = SHEETS.find((sheet) => sheet.name === PARTS);
const LAYOUTS = SHEETS.filter((sheet) => sheet !== parts);
const at = (sheet, { line, name, value }) => `${sheet.name}:${line} ${name}: ${value}`;

/** The variables that a selector of pixel-ui.css defines. */
function variables(selector) {
  return Object.fromEntries(
    parts.declarations
      .filter(({ block, name }) => block.selector === selector && !block.inside.length && name.startsWith("--"))
      .map(({ name, value }) => [name, value])
  );
}
const DARK = variables(":root");
const LIGHT = variables(':root[data-theme="light"]');

/* ---- reading colors ---- */

const NAMED = `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
  blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan
  darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen
  darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
  darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite
  forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink
  indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral
  lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
  lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
  maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
  navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
  paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red
  rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
  slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
  whitesmoke yellow yellowgreen`.split(/\s+/);
const COLOR = new RegExp(
  `#[\\da-f]{3,8}\\b|(?<![\\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\\((?:[^()]|\\([^()]*\\))*\\)|(?<![\\w-])(?:${NAMED.join("|")})(?![\\w(-])`,
  "gi"
);

/** The colors that a value spells out. A picture's colors count, a font's name doesn't. */
function colorsIn(value) {
  const plain = value.replace(/"[^"]*"|'[^']*'/g, (text) => (/^.data:/.test(text) ? text.replace(/%23/g, "#") : ""));
  return plain.replace(/url\(#[^)]*\)/g, "").match(COLOR) ?? []; // url(#face) is a name
}

/**
 * Takes the fallbacks out of `var(--name, fallback)`, from the inside out, so that a
 * color in a nested one belongs to the name right before it.
 */
function splitFallbacks(value) {
  const fallbacks = [];
  const inner = /var\(\s*(--[\w-]+)\s*,((?:(?!var\([^()]*,)[^()]|\([^()]*\))*)\)/g;
  for (let before; before !== value; ) {
    before = value;
    value = value.replace(inner, (_, name, fallback) => {
      fallbacks.push({ name, value: fallback.trim() });
      return `var(${name})`;
    });
  }
  return { rest: value, fallbacks };
}

const isColor = (value = "") => colorsIn(value).length > 0;
const PALETTE = new Set(Object.entries({ ...DARK, ...LIGHT }).filter(([, value]) => isColor(value)).map(([name]) => name));

/* ---- the page ---- */

test("the page loads the shared parts first, then the layout", () => {
  const sheets = [...page.querySelectorAll('link[rel~="stylesheet"]')].map((link) => link.getAttribute("href"));
  assert.equal(sheets[0], PARTS);
  assert.ok(sheets.length > 1, "the layout is missing");
  assert.ok(page.body.classList.contains("pixel-ui"), 'put class="pixel-ui" on <body>');
  assert.equal(page.querySelector("style"), null, "a <style> belongs in a stylesheet");
});

test("the theme is set before the first paint, by a script that the desktop allows", () => {
  const scripts = [...page.querySelectorAll("script")];
  const [theme, main] = ["theme.js", "main.js"].map((name) => scripts.find((script) => script.getAttribute("src") === name));
  assert.ok(theme && main, "theme.js and main.js are both linked");
  assert.equal(theme.parentElement, page.head);
  // A module, async and defer all wait until the page has been parsed or painted.
  for (const wait of ["type", "async", "defer"]) assert.ok(!theme.hasAttribute(wait), `theme.js has ${wait}`);
  assert.equal(main.type, "module");
  assert.ok(scripts.indexOf(theme) < scripts.indexOf(main), "theme.js comes first");
  // The desktop build's CSP is default-src 'self', so neither of these would run.
  none(scripts.filter((script) => !script.hasAttribute("src")).map((script) => script.textContent.trim().slice(0, 60)), "Move the inline script to a file:");
  const handlers = [...page.querySelectorAll("*")].flatMap((element) =>
    element.getAttributeNames().filter((name) => name.startsWith("on")).map((name) => `<${element.localName} ${name}>`)
  );
  none(handlers, "Move the inline handler to a file:");
});

test("the saved choice picks the palette", () => {
  const run = (saved, systemIsLight) => {
    const root = { dataset: {} };
    const screen = {
      document: { documentElement: root, querySelector: () => null },
      localStorage: { getItem: () => saved },
      matchMedia: () => ({ matches: systemIsLight }),
      getComputedStyle: () => ({ getPropertyValue: () => "" }),
      addEventListener() {},
    };
    vm.runInNewContext(read("theme.js"), screen);
    return { theme: root.dataset.theme, choices: [...screen.lexisTheme.choices] };
  };
  for (const [saved, systemIsLight, expected] of [
    ["dark", true, "dark"],
    ["light", false, "light"],
    ["auto", true, "light"],
    ["auto", false, "dark"],
    ["sepia", true, "light"],
    [null, false, "dark"],
  ]) {
    assert.equal(run(saved, systemIsLight).theme, expected, `${saved} on a ${systemIsLight ? "light" : "dark"} system`);
  }
  const offered = [...page.querySelectorAll("#settings-theme option")].map((option) => option.value);
  assert.deepEqual(offered.sort(), run("auto", false).choices.sort(), "Settings offers every choice");
  assert.equal(page.querySelector('meta[name="theme-color"]').content, DARK["--bg-dark"], "the bar around the page starts in the page's color");
});

/* ---- parts ---- */

test("every px- class is a part of pixel-ui.css", () => {
  const known = new Set(parts.blocks.flatMap(({ selector }) => [...selector.matchAll(/\.(px-[\w-]+)/g)].map((match) => match[1])));
  assert.ok(known.size > 20, "pixel-ui.css defines the parts");
  const unknown = ["index.html", ...SCRIPTS, ...LAYOUTS.map((sheet) => sheet.name)].flatMap((file) =>
    [...new Set(read(file).match(/(?<![\w-])px-[a-z][\w-]*/g))].filter((name) => !known.has(name)).map((name) => `${file}: ${name}`)
  );
  none(unknown, "Add the part to pixel-ui.css, or use one that is there:");
});

test("the frames share one outline", () => {
  const picture = (value) => ({
    outline: [...value.matchAll(/ d='([^']+)'/g)].map((match) => match[1]),
    line: value.match(/fill='(%23\w{6})'/)[1],
    uncolored: value.replace(/%23[\da-f]{6}/g, ""),
  });
  const [dark, light] = [DARK, LIGHT].map((theme) => ({ frame: picture(theme["--frame"]), menu: picture(theme["--menu-frame"]) }));
  assert.equal(dark.frame.outline.length, 2, "an outline and an inside");
  assert.equal(dark.frame.uncolored, light.frame.uncolored, "light only changes the colors of the frame");
  assert.equal(dark.menu.uncolored, light.menu.uncolored, "light only changes the colors of the menu's frame");
  // The menu's frame only adds a gradient.
  for (const { frame, menu } of [dark, light]) {
    assert.deepEqual(menu.outline, frame.outline);
    assert.equal(menu.line, frame.line);
  }
});

test("Inter is asked for the letters that Outfit lacks", () => {
  const ranges = parts.blocks
    .filter(({ selector, declarations }) => selector === "@font-face" && declarations.some(({ value }) => value === '"Inter"'))
    .flatMap(({ declarations }) => declarations.find(({ name }) => name === "unicode-range").value.split(","))
    .map((range) => range.trim().slice(2).split("-").map((code) => parseInt(code, 16)));
  // Phonetics, and the accents of borrowed words. A letter in no range falls back to
  // the system's face, in the middle of a word.
  const missing = [..."θˈˌːəɚɝæɑɒɔɛɜɪʊʌɐʃʒðŋɡɹɾʔɫʍçéèêëñöüïôœ"].filter((letter) => {
    const code = letter.codePointAt(0);
    return !ranges.some(([first, last = first]) => first <= code && code <= last);
  });
  none(missing, "In no unicode-range:");
});

/* ---- rules for each stylesheet ---- */

for (const sheet of SHEETS) {
  test(`${sheet.name}: corners are stepped and nothing loads from the internet`, () => {
    none(
      sheet.declarations
        .filter(({ name, value }) => /^border-(?:.+-)?radius$/.test(name) && !/^0(?:\s+0)*(?:\s*!important)?$/.test(value))
        .map((declaration) => at(sheet, declaration)),
      "Use px-notch, or no corner:"
    );
    // With comments gone, only an address has two slashes in a row.
    const remote = sheet.text.replace(/xmlns='[^']*'/g, "").match(/[^\s"'(]*\/\/[^\s"')]*/g) ?? [];
    none(remote, `${sheet.name} loads:`);
  });
}

const stillWhen = (preference) => ({ inside }) =>
  inside.some((query) => query.startsWith("@media") && new RegExp(`prefers-reduced-motion:\\s*${preference}`).test(query));
const movement = (name) => name.match(/^(?:-webkit-)?(animation|transition|scroll-behavior)(?:-name|-property|-duration)?$/)?.[1];
const isStill = (value) => /^(?:none|auto|0m?s)(?:\s*!important)?$/.test(value);

/** What moves even for somebody who asked for less movement. */
function restless(sheet) {
  return sheet.declarations.filter(({ name, value, block }) => movement(name) && !isStill(value) && !stillWhen("no-preference")(block));
}

const selectorsOf = (block) => block.selector.split(/,(?![^()]*\))/).map((selector) => selector.trim());
const subject = (selector) => selector.split(/[\s>+~]+/).at(-1);

/**
 * Whether `prefers-reduced-motion: reduce` takes a movement back. The typing test sets
 * its speeds from the settings, inline, so zeroing a speed there needs !important. So
 * does a shorter selector than the one that moves.
 */
function takenBack(sheet, moving) {
  const calm = sheet.declarations.filter(({ block }) => stillWhen("reduce")(block));
  const speeds = [...moving.value.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]);
  const zeroed = (speed) => calm.some(({ name, value }) => name === speed && /^0m?s\s*!important$/.test(value));
  if (speeds.length && !/\d(?:ms|s)\b/.test(splitFallbacks(moving.value).rest) && speeds.every(zeroed)) return true;
  return selectorsOf(moving.block).every((selector) =>
    calm.some(
      ({ name, value, block, line }) =>
        movement(name) === movement(moving.name) &&
        isStill(value) &&
        selectorsOf(block).some((still) =>
          value.includes("!important") ? ["*", subject(selector)].includes(subject(still)) : still === selector && line > moving.line
        )
    )
  );
}

for (const sheet of SHEETS) {
  test(`${sheet.name}: holds still for somebody who reduces motion`, () => {
    // The caret and the passage follow the typist, so typing.css may also move them
    // first and stop them under `reduce`.
    const moving = restless(sheet).filter((declaration) => sheet.name !== "typing.css" || !takenBack(sheet, declaration));
    none(moving.map((declaration) => at(sheet, declaration)), "Move it into @media (prefers-reduced-motion: no-preference):");
  });
}

const DEFINED = new Set(SHEETS.flatMap((sheet) => sheet.declarations.map(({ name }) => name)));
for (const file of ["index.html", ...SCRIPTS]) {
  for (const [, name] of read(file).matchAll(/["'`;\s](--[\w-]+)(?=["'`:])/g)) DEFINED.add(name);
}

for (const sheet of SHEETS) {
  test(`${sheet.name}: every variable exists`, () => {
    // A mistyped name, or one from before the pixel UI, silently draws nothing.
    const missing = sheet.declarations.flatMap((declaration) => {
      const { rest, fallbacks } = splitFallbacks(declaration.value);
      return [...rest.matchAll(/var\(\s*(--[\w-]+)/g)]
        .map((match) => match[1])
        .filter((name) => !DEFINED.has(name) && !fallbacks.some((fallback) => fallback.name === name))
        .map((name) => `${sheet.name}:${declaration.line} ${name}`);
    });
    none(missing, "Not defined in any stylesheet or script, and without a fallback:");
  });
}

for (const sheet of LAYOUTS) {
  test(`${sheet.name}: only does layout`, () => {
    none(
      sheet.declarations
        .filter(({ value }) => isColor(splitFallbacks(value).rest))
        .map((declaration) => at(sheet, declaration)),
      "Use a color variable of pixel-ui.css:"
    );
    // --fill and --type are how a part is told its color, so those may be set.
    const settings = new Set([...parts.text.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]).filter((name) => !PALETTE.has(name)));
    const named = ({ value }) => isColor(value) || [...value.matchAll(/var\((--[\w-]+)/g)].some((match) => PALETTE.has(match[1]));
    none(
      sheet.declarations
        .filter((declaration) => declaration.name.startsWith("--") && (PALETTE.has(declaration.name) || (!settings.has(declaration.name) && named(declaration))))
        .map((declaration) => at(sheet, declaration)),
      "Define the color in pixel-ui.css, for both themes:"
    );
    none(sheet.blocks.filter(({ selector }) => selector === "@font-face").map(({ line }) => `${sheet.name}:${line}`), "Fonts are in pixel-ui.css:");
  });
}

/* ---- both themes ---- */

test("every dark color has a light value", () => {
  const missing = Object.keys(DARK).filter((name) => PALETTE.has(name) && !name.startsWith("--type-") && !(name in LIGHT));
  none(missing, 'Add a value under :root[data-theme="light"]:');
});

test("every fallback color has a light value", () => {
  // `var(--name, <dark color>)` with a mistyped name stays dark on a light page.
  const inSheets = SHEETS.flatMap((sheet) =>
    sheet.declarations.flatMap(({ value, line }) =>
      splitFallbacks(value).fallbacks.map((fallback) => ({ ...fallback, place: `${sheet.name}:${line}` }))
    )
  );
  const elsewhere = ["index.html", ...SCRIPTS].flatMap((file) =>
    splitFallbacks(read(file)).fallbacks.map((fallback) => ({ ...fallback, place: file }))
  );
  const missing = [...inSheets, ...elsewhere].filter(({ name, value }) => isColor(value) && !(name in LIGHT));
  none(missing.map(({ name, place }) => `${place} ${name}`), 'Add a value under :root[data-theme="light"]:');
});

test("a color that both themes share is on purpose", () => {
  // The gold badge, the parts of speech and their shading.
  const shared = new Set(["#2b1c04", "#a9721c", "#ffe0a0", "#0c1118", "rgba(0, 0, 0, 0.28)"]);
  none(
    parts.declarations
      .filter(({ block }) => !block.selector.startsWith(":root"))
      .filter(({ value }) => colorsIn(splitFallbacks(value).rest).some((color) => !shared.has(color)))
      .map((declaration) => at(parts, declaration)),
    "Write var(--name, <dark value>), and give --name a light value:"
  );
});

function luminance(color) {
  const hex = { white: "#ffffff", black: "#000000" }[color] ?? color.replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
  assert.match(hex, /^#[\da-f]{6}$/i, `${color} is not a plain color`);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

for (const theme of ["dark", "light"]) {
  test(`text can be read in the ${theme} theme`, () => {
    /** A variable's colors here. One without a dark value has it in its fallbacks. */
    const valuesOf = (name) => {
      const set = (theme === "light" && LIGHT[name]) || DARK[name];
      if (name === "--frame") return [colorsIn(set).at(-1)]; // its inside
      if (set) return [set];
      const found = SHEETS.flatMap((sheet) => sheet.declarations)
        .flatMap(({ value }) => splitFallbacks(value).fallbacks)
        .filter((fallback) => fallback.name === name && isColor(fallback.value));
      assert.ok(found.length, `${name} has no ${theme} value`);
      return [...new Set(found.map((fallback) => fallback.value))];
    };
    const inkOf = (selector) => parts.blocks.find((block) => block.selector === selector).declarations.find(({ name }) => name === "color").value;
    const dim = [];
    const check = (texts, surfaces, least) => {
      for (const text of texts) for (const surface of surfaces) {
        for (const ink of text.startsWith("--") ? valuesOf(text) : [text]) for (const paper of valuesOf(surface)) {
          const ratio = contrast(ink, paper);
          if (ratio < least) dim.push(`${text} ${ink} on ${surface} ${paper}: ${ratio.toFixed(2)}, needs ${least}`);
        }
      }
    };

    check(["--text-bright", "--text-main", "--text-muted", "--text-off", "--value", "--value-hover", "--danger"], ["--bg-dark", "--bg-side"], 4.5);
    check(["--text-bright", "--text-hint"], ["--bg-darker"], 4.5);
    check(["--on-accent"], ["--accent-blue", "--accent-blue-hover"], 4.5);
    // Inside the dialogue box and the pop-ups
    check(["--text-bright", "--text-main", "--text-muted", "--text-detail", "--value", "--danger"], ["--frame"], 4.5);
    // On what is lit, and in a table
    check(["--text-bright", "--value"], ["--selection", "--nav-current"], 4.5);
    check(["--text-bright", "--text-main", "--text-muted"], ["--table-head", "--band"], 4.5);
    check(["--danger"], ["--danger-fill"], 4.5);
    check([inkOf(".px-badge")], ["--badge"], 4.5);
    const types = Object.keys(DARK).filter((name) => name.startsWith("--type-"));
    assert.ok(types.length, "the parts of speech have colors");
    check([inkOf(".px-type")], types, 4.5);
    // The cursor is a shape, not text.
    check(["--cursor"], ["--bg-dark"], 3);
    none(dim, "Too little contrast:");
  });
}

/* ---- files ---- */

test("every font, picture and stylesheet that is asked for is there", () => {
  const asked = [];
  for (const sheet of SHEETS) {
    const files = sheet.text.replace(/"data:[^"]*"|'data:[^']*'/g, "");
    for (const [, path] of files.matchAll(/url\(\s*["']?([^#"')\s][^"')]*)["']?\s*\)/g)) asked.push([sheet.name, path]);
  }
  // Apart from the servers that a lookup will talk to: those links load nothing.
  for (const element of page.querySelectorAll('link:not([rel="preconnect"], [rel="dns-prefetch"]), [src]')) {
    asked.push(["index.html", element.getAttribute(element.localName === "link" ? "href" : "src")]);
  }
  for (const file of SCRIPTS) {
    const js = read(file);
    for (const [, path] of js.matchAll(/["'`]([\w./-]+\.(?:css|svg|png|woff2))["'`]/g)) asked.push([file, path]);
    // The PDF's own fonts. The names it gives them inside the PDF are not files.
    for (const [, name] of js.matchAll(/(?<!add(?:FileToVFS|Font)\()["']([\w-]+\.ttf)["']/g)) asked.push([file, `fonts/${name}`]);
  }
  assert.ok(asked.length > 10);
  none(asked.filter(([, path]) => /^\w+:|^\/\//.test(path)).map((ask) => ask.join(": ")), "Keep it in the app:");
  none(asked.filter(([, path]) => !existsSync(join(SRC, path))).map((ask) => ask.join(": ")), "Not in src/:");
});

/** Every icon that a screen asks for by name, and where. */
function iconsAskedFor() {
  const asked = new Map();
  const add = (name, file) => asked.set(name, [...(asked.get(name) ?? []), file]);
  for (const element of page.querySelectorAll("[data-icon]")) add(element.dataset.icon, "index.html");
  // The dialogue box shows the icon of the place that the cursor is on.
  for (const element of page.querySelectorAll(".px-nav[data-view]")) add(element.dataset.view, "index.html");
  for (const file of ["index.html", ...SCRIPTS, ...SHEETS.map((sheet) => sheet.name)]) {
    const text = read(file);
    for (const form of [
      /icons\/([\w-]+)\.svg/g,
      /\bicon:\s*"([\w-]+)"/g,
      /\.dataset\.(?:icon|view) = "([\w-]+)"/g,
      /\bsay\([^;]*?,\s*"([\w-]+)"\s*,?\s*\);/g, // say(text, detail, icon)
    ]) {
      for (const [, name] of text.matchAll(form)) add(name, file);
    }
    for (const [, choice] of text.matchAll(/icons\/\$\{([^}]*)\}\.svg/g)) {
      for (const [, name] of choice.matchAll(/"([\w-]+)"/g)) add(name, file);
    }
  }
  return asked;
}

test("every icon that is asked for is there, and every icon is asked for", () => {
  const drawn = filesIn("icons", "").map((path) => path.replace(/^icons.|\.svg$/g, ""));
  const asked = iconsAskedFor();
  none([...asked].filter(([name]) => !drawn.includes(name)).map(([name, files]) => `${name} in ${[...new Set(files)].join(", ")}`), "Draw it in tools/build-icons.mjs:");
  none(drawn.filter((name) => !asked.has(name)), "No screen shows it:");
});

test("the icons are what tools/build-icons.mjs draws", () => {
  // It writes beside itself, so a copy of it draws into a folder of its own.
  const folder = mkdtempSync(join(tmpdir(), "lexis-icons-"));
  try {
    const tool = join(folder, "tools", "build-icons.mjs");
    cpSync(fileURLToPath(new URL("../tools/build-icons.mjs", import.meta.url)), tool);
    execFileSync(process.execPath, [tool]);
    const drawn = join(folder, "src", "icons");
    assert.deepEqual(readdirSync(drawn).sort(), readdirSync(join(SRC, "icons")).sort(), "the names match");
    const stale = readdirSync(drawn).filter((name) => readFileSync(join(drawn, name), "utf8") !== read(join("icons", name)));
    none(stale, "Edit the picture in tools/build-icons.mjs and run it, not the file:");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
