/**
 * Every knob the typing test has, described once.
 *
 * The settings panel is generated from this schema and so is the validator
 * that reads a stored settings blob back. That is not tidiness for its own
 * sake: thirty-odd settings hand-written twice is thirty-odd chances for the
 * panel to offer a value the engine has never heard of, and the failure looks
 * like "the setting does nothing" rather than like a bug.
 *
 * The names and the defaults follow monkeytype, so muscle memory transfers.
 * These live on the device, not in the bank — they are preferences about a
 * keyboard, and the machine you sync to has a different one.
 */

export const TIME_PRESETS = [15, 30, 60, 120];
export const WORD_PRESETS = [10, 25, 50, 100];

const choice = (key, label, options, fallback, extra = {}) => ({
  kind: "choice",
  key,
  label,
  options,
  fallback,
  ...extra,
});

const toggle = (key, label, fallback, extra = {}) => ({
  kind: "toggle",
  key,
  label,
  fallback,
  ...extra,
});

const number = (key, label, { min, max, step = 1, fallback }, extra = {}) => ({
  kind: "number",
  key,
  label,
  min,
  max,
  step,
  fallback,
  ...extra,
});

/** Each option is [value, label], or [value, label, what it does]. */
const opts = (...list) =>
  list.map(([value, label, help]) => ({ value, label: label ?? String(value), ...(help && { help }) }));

/** Items that share a small heading, in a section long enough to need some. */
const part = (title, ...items) => items.map((item) => ({ ...item, part: title }));

const inQuotes = (s) => s.mode === "quote";
const inWords = (s) => s.mode === "words" || s.mode === "time";

/**
 * `when` hides a setting that cannot apply, rather than showing it greyed out:
 * quote length means nothing in a timed test, and a panel full of dead
 * controls is how a settings screen becomes something people stop reading.
 *
 * `help` is what the dialogue box says while the cursor is on the setting: what
 * the item is for, then what the chosen option does. `detail` stands in for the
 * second line where no single option is chosen. The labels stay short because of
 * it, so an explanation never goes into a label.
 */
export const SETTINGS_SCHEMA = [
  {
    group: "test",
    title: "Test",
    icon: "typing",
    blurb: "What to type, and how much of it.",
    items: [
      choice(
        "mode",
        "Kind of test",
        opts(
          ["time", "Time", "You type until the clock runs out."],
          ["words", "Words", "You type a set number of words."],
          ["quote", "Quote", "You type a passage worth remembering."],
          ["zen", "Zen", "A blank page takes whatever you type."]
        ),
        "quote",
        { help: "What the test asks of you." }
      ),
      choice(
        "time",
        "Time limit",
        opts(...TIME_PRESETS.map((n) => [n, `${n} seconds`])),
        60,
        {
          when: (s) => s.mode === "time",
          numeric: true,
          help: "How long the test lasts.",
          detail: "The clock starts with your first key.",
        }
      ),
      choice(
        "wordCount",
        "Number of words",
        opts(...WORD_PRESETS.map((n) => [n, `${n} words`])),
        50,
        { when: (s) => s.mode === "words", numeric: true, help: "How many words the test has." }
      ),
      {
        kind: "set",
        key: "quoteLengths",
        label: "Passage length",
        options: opts(["short", "Short"], ["medium", "Medium"], ["long", "Long"], ["thicc", "Thicc"]),
        fallback: ["medium"],
        when: inQuotes,
        help: "How long a passage may be. You can choose several.",
        detail: "Short ends at 100 characters, medium at 300 and long at 600.",
      },
      {
        kind: "set",
        key: "quoteKinds",
        label: "Quote shelves",
        options: opts(
          ["film", "Films"],
          ["tv", "Television"],
          ["book", "Books"],
          ["speech", "Speeches"],
          ["person", "People"],
          ["proverb", "Proverbs"],
          ["prose", "Literature"]
        ),
        fallback: ["film", "tv", "book", "speech", "person", "proverb", "prose"],
        when: inQuotes,
        help: "Which shelves the passages come from. You can choose several.",
        detail: "Films and television are mostly short lines. Speeches and literature have the long ones.",
      },
      choice(
        "quoteSource",
        "Written by",
        opts(
          ["library", "Library", "16,000 quotes, each with its source."],
          ["ai", "AI", "New passages around your bank words. The next few are always ready."],
          ["both", "Both", "Mostly the library, with AI passages in between."]
        ),
        "library",
        { when: inQuotes, help: "Who wrote the passages." }
      ),
      choice(
        "wordSource",
        "Words from",
        opts(
          ["common", "Common words", "The most common words in English."],
          ["bank", "My bank", "Only words that you saved."],
          ["mixed", "Both", "Common words with yours mixed in."]
        ),
        "common",
        { when: inWords, help: "Where the words come from." }
      ),
      toggle("punctuation", "Punctuation", false, {
        when: inWords,
        help: "Adds capitals, commas and full stops.",
      }),
      toggle("numbers", "Numbers", false, { when: inWords, help: "Puts a number here and there." }),
    ],
  },
  {
    group: "bank",
    title: "My words",
    icon: "bank",
    blurb: "Practise the words that you are learning.",
    items: [
      choice(
        "bankFilter",
        "Passages to use",
        opts(
          ["off", "Any passage", "Your words are not needed."],
          ["bank", "With a bank word", "Any word that you saved counts."],
          ["today", "With a word for today", "The words on today’s list count."],
          ["due", "With a due word", "The words that are due for review count."]
        ),
        "off",
        { when: inQuotes, help: "Which of your words a passage must have." }
      ),
      choice("minBankWords", "Words per passage", opts([1, "1 word"], [2, "2 words"], [3, "3 words"]), 1, {
        when: (s) => s.mode === "quote" && s.bankFilter !== "off",
        numeric: true,
        help: "How many of your words a passage must have.",
        detail: "Fewer passages have two or three.",
      }),
      toggle("markBankWords", "Underline my words", true, {
        help: "Marks the words of your bank in the passage.",
      }),
    ],
  },
  {
    group: "behaviour",
    title: "Behaviour",
    icon: "settings",
    blurb: "How strict the test is with you.",
    items: [
      ...part(
        "Mistakes",
        choice(
          "difficulty",
          "Difficulty",
          opts(
            ["normal", "Normal", "Mistakes only cost you accuracy."],
            ["expert", "Expert", "The test fails when you finish a wrong word."],
            ["master", "Master", "The test fails on the first wrong key."]
          ),
          "normal",
          { help: "What a mistake costs you." }
        ),
        choice(
          "stopOnError",
          "Stop on error",
          opts(
            ["off", "Off", "You can type on and leave the mistake."],
            ["letter", "Letter", "A wrong key is refused."],
            ["word", "Word", "Space is refused until the word is right."]
          ),
          "off",
          { help: "Whether you have to fix a mistake before you go on." }
        ),
        choice(
          "confidenceMode",
          "Confidence mode",
          opts(
            ["off", "Off", "You can go back to the last wrong word."],
            ["on", "On", "You can’t go back to a finished word."],
            ["max", "Max", "Backspace does nothing."]
          ),
          "off",
          { help: "How much Backspace can undo." }
        ),
        toggle("freedomMode", "Freedom mode", false, {
          help: "Lets Backspace go into words that you already got right.",
        }),
        toggle("hideExtraLetters", "Hide extra letters", false, {
          help: "Leaves out letters past the end of a word.",
          detail: "They still count as mistakes.",
        })
      ),
      ...part(
        "Keys",
        choice(
          "quickRestart",
          "Quick restart",
          opts(
            ["off", "Off", "No key does."],
            ["tab", "Tab", "With Shift, it brings a new passage."],
            ["esc", "Esc", "With Shift, it brings a new passage."],
            ["enter", "Enter", "With Shift, it brings a new passage."]
          ),
          "tab",
          { help: "Which key starts the test again." }
        ),
        toggle("strictSpace", "Strict space", false, {
          help: "Counts a space before a word as a mistake.",
          detail: "Otherwise it is ignored.",
        }),
        toggle("quickEnd", "Quick end", false, {
          help: "Ends the test as soon as the last word is right.",
          detail: "Otherwise a space ends it.",
        }),
        toggle("lazyMode", "Lazy mode", false, {
          help: "Turns accented letters into plain ones.",
          detail: "Then every letter is on your keyboard.",
        })
      ),
      ...part(
        "Limits",
        number("minWpm", "Minimum speed", { min: 0, max: 250, fallback: 0 }, {
          help: "The test fails when you drop below this speed.",
          detail: "In words per minute. 0 turns it off.",
        }),
        number("minAccuracy", "Minimum accuracy", { min: 0, max: 100, fallback: 0 }, {
          help: "The test fails when you drop below this accuracy.",
          detail: "In percent. 0 turns it off.",
        }),
        number("minBurst", "Minimum burst", { min: 0, max: 250, fallback: 0 }, {
          help: "The test fails when a single word is slower than this.",
          detail: "In words per minute. 0 turns it off.",
        })
      ),
    ],
  },
  {
    group: "appearance",
    title: "Appearance",
    icon: "theme",
    blurb: "What it looks like while you type.",
    items: [
      ...part(
        "Passage",
        number("fontSize", "Text size", { min: 0.8, max: 2.4, step: 0.1, fallback: 1.3 }, {
          help: "How large the passage is, from 0.8 to 2.4.",
          detail: "1 is the size of this text.",
        }),
        number("maxLineWidth", "Line width", { min: 0, max: 120, step: 5, fallback: 65 }, {
          help: "How wide a line of the passage gets, in characters.",
          detail: "0 uses the full width.",
        }),
        choice(
          "highlightMode",
          "Current word",
          opts(
            ["off", "Plain", "It looks like the others until you type it."],
            ["letter", "Bright", "It is brighter than the others."],
            ["word", "Spotlight", "It is brighter, and the others step back."]
          ),
          "off",
          { help: "How the word that you are on looks." }
        ),
        choice(
          "tapeMode",
          "Tape mode",
          opts(["off", "Off"], ["word", "Word"], ["letter", "Letter"]),
          "off",
          { help: "Slides the passage past a caret that stays put.", detail: "Like a ticker tape." }
        ),
        toggle("smoothLineScroll", "Smooth scrolling", true, {
          help: "The passage slides to the next line instead of jumping.",
        })
      ),
      ...part(
        "Caret",
        choice(
          "caretStyle",
          "Caret shape",
          opts(["line", "Line"], ["block", "Block"], ["outline", "Outline"], ["underline", "Underline"], ["off", "None"]),
          "line",
          { help: "The gold mark on the next letter." }
        ),
        choice(
          "smoothCaret",
          "Smooth caret",
          opts(
            ["off", "Off", "It jumps."],
            ["slow", "Slow", "It glides."],
            ["medium", "Medium", "It glides."],
            ["fast", "Fast", "It glides."]
          ),
          "medium",
          { help: "How the caret moves to the next letter." }
        )
      ),
      ...part(
        "Mistakes",
        choice(
          "indicateTypos",
          "Show typos",
          opts(
            ["off", "Color", "The right letter turns red."],
            ["below", "Below", "The word that you typed is also written underneath."],
            ["replace", "Replace", "Your letter takes the place of the right one."]
          ),
          "below",
          { help: "How a wrong letter is shown." }
        ),
        toggle("blindMode", "Blind mode", false, {
          help: "Shows nothing about your mistakes while you type.",
          detail: "The test is scored as usual at the end.",
        }),
        toggle("capsLockWarning", "Caps Lock warning", true, {
          help: "Shows a badge while Caps Lock is on.",
        })
      ),
      ...part(
        "Readouts",
        choice(
          "timerStyle",
          "Show progress",
          opts(
            ["bar", "Bar", "A bar over the passage."],
            ["text", "Number", "The seconds left, or the words so far."],
            ["mini", "Both", "A number and a bar."],
            ["off", "Off", "Nothing over the passage."]
          ),
          "bar",
          { help: "How far along you are." }
        ),
        toggle("liveWpm", "Live speed", false, { help: "Shows your words per minute while you type." }),
        toggle("liveAccuracy", "Live accuracy", false, {
          help: "Shows the share of right keys while you type.",
          detail: "Blind mode hides it.",
        }),
        toggle("liveBurst", "Live burst", false, { help: "Shows the speed of your last word." }),
        toggle("showDecimals", "Decimal places", false, { help: "Shows every number with two decimals." })
      ),
    ],
  },
  {
    group: "sound",
    title: "Sound",
    icon: "settings",
    blurb: "What you hear while you type.",
    items: [
      toggle("soundOnClick", "Key clicks", false, { help: "Plays a click for every key." }),
      toggle("soundOnError", "Mistake sound", false, { help: "Plays a thud for a wrong key." }),
      number("soundVolume", "Volume", { min: 0, max: 100, step: 5, fallback: 40 }, {
        when: (s) => s.soundOnClick || s.soundOnError,
        slider: true,
        help: "How loud the clicks and thuds are.",
      }),
    ],
  },
];

/** Every item in the schema, flattened — the validator's working list. */
export const SETTINGS_ITEMS = SETTINGS_SCHEMA.flatMap((section) => section.items);

export const DEFAULT_TYPING_SETTINGS = Object.freeze(
  Object.fromEntries(
    SETTINGS_ITEMS.map((item) => [
      item.key,
      Array.isArray(item.fallback) ? [...item.fallback] : item.fallback,
    ])
  )
);

/**
 * A stored settings blob, made safe to use.
 *
 * Unknown keys are dropped and unusable values fall back to the default rather
 * than being coerced: a `caretStyle` of "blinky" from a future version must
 * paint *something*, and a half-typed number in a text field must not silently
 * become a test that lasts NaN seconds.
 */
export function normalizeTypingSettings(raw) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const item of SETTINGS_ITEMS) {
    const value = source[item.key];
    out[item.key] = normalizeItem(item, value);
  }
  return out;
}

function normalizeItem(item, value) {
  switch (item.kind) {
    case "toggle":
      return typeof value === "boolean" ? value : item.fallback;
    case "choice": {
      const candidate = item.numeric ? Number(value) : value;
      return item.options.some((option) => option.value === candidate) ? candidate : item.fallback;
    }
    case "set": {
      if (!Array.isArray(value)) return [...item.fallback];
      const allowed = new Set(item.options.map((option) => option.value));
      const kept = [...new Set(value)].filter((entry) => allowed.has(entry));
      // An empty set would filter the corpus down to nothing and leave the
      // typist staring at "no passages match". Treat it as "not chosen yet".
      return kept.length ? kept : [...item.fallback];
    }
    case "number": {
      const n = Number(value);
      if (!Number.isFinite(n)) return item.fallback;
      const clamped = Math.min(item.max, Math.max(item.min, n));
      // Steps below 1 are fractional font sizes; keep one decimal, not fifteen.
      return item.step < 1 ? Math.round(clamped * 10) / 10 : Math.round(clamped);
    }
    default:
      return item.fallback;
  }
}

/** Whether a setting applies given the rest of them. */
export function settingApplies(item, settings) {
  return typeof item.when === "function" ? Boolean(item.when(settings)) : true;
}

/**
 * The subset the engine cares about. Passing the whole blob would work, but
 * this keeps the engine's contract visible: appearance cannot change a score.
 */
export function engineSettings(settings) {
  return {
    difficulty: settings.difficulty,
    stopOnError: settings.stopOnError,
    confidenceMode: settings.confidenceMode,
    freedomMode: settings.freedomMode,
    strictSpace: settings.strictSpace,
    quickEnd: settings.quickEnd,
    hideExtraLetters: settings.hideExtraLetters,
    lazyMode: settings.lazyMode,
    minWpm: settings.minWpm,
    minAccuracy: settings.minAccuracy,
    minBurst: settings.minBurst,
  };
}

/**
 * The key a personal best is filed under.
 *
 * Two tests are comparable only if they asked the same thing of you, so the
 * key carries everything that changes the difficulty of the run — but not
 * appearance, and not which passage came up.
 */
export function testKey(settings) {
  const parts = [settings.mode];
  if (settings.mode === "time") parts.push(String(settings.time));
  if (settings.mode === "words") parts.push(String(settings.wordCount));
  if (settings.mode === "quote") {
    parts.push([...settings.quoteLengths].sort().join("+"));
    // A best set on film one-liners is not a best on speeches, so the shelf is
    // part of what makes two tests comparable.
    if (settings.quoteKinds.length < 7) parts.push([...settings.quoteKinds].sort().join("+"));
  }
  if (settings.mode === "words" || settings.mode === "time") {
    parts.push(settings.wordSource);
    if (settings.punctuation) parts.push("punct");
    if (settings.numbers) parts.push("nums");
  }
  if (settings.difficulty !== "normal") parts.push(settings.difficulty);
  return parts.join(":");
}

const LENGTH_NAMES = [["short", "short"], ["medium", "medium"], ["long", "long"], ["thicc", "thicc"]];

/** A short human label for that key, for the result screen. */
export function describeTest(settings) {
  switch (settings.mode) {
    case "time":
      return `${settings.time} seconds`;
    case "words":
      return `${settings.wordCount} words`;
    case "zen":
      return "Zen";
    default: {
      const names = LENGTH_NAMES.filter(([length]) => settings.quoteLengths.includes(length)).map(([, name]) => name);
      if (names.length === LENGTH_NAMES.length) return "Quotes of any length";
      const last = names.pop();
      const text = `${names.length ? `${names.join(", ")} and ` : ""}${last} quotes`;
      return text.charAt(0).toUpperCase() + text.slice(1);
    }
  }
}
