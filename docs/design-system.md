# lexis pixel UI

lexis uses [Ankimon's design system](https://github.com/h0tp-ftw/ankimon/blob/main/docs/design-system.md):
a game menu, dark or light, with stepped pixel corners, one gold cursor and a
dialogue box that explains things. That guide has the rules and the parts, and they
all apply here. This page only says where things are and what lexis does its own way.

| File | What it holds |
| --- | --- |
| [`src/pixel-ui.css`](../src/pixel-ui.css) | Every color and shared part. A port of Ankimon's file, so fix shared rules in both |
| [`src/shell.css`](../src/shell.css) | The frame: sidebar, title row, tabs, page, dialogue box, pop-ups |
| `src/styles.css`, `typing.css`, `stats.css` | Layout of the views. No colors and no `border-radius` |
| [`src/menu.js`](../src/menu.js) | The cursor, the dialogue box, the arrow keys and the battle menu |
| [`src/dropdown.js`](../src/dropdown.js) | The lists of dropdowns, because the system would draw its own |
| [`src/title-menu.js`](../src/title-menu.js) | The menu of places behind the title, in a narrow window |
| [`src/theme.js`](../src/theme.js) | Dark, Light or Match system, before the first paint |
| [`tools/build-icons.mjs`](../tools/build-icons.mjs) | The icons, as 14 × 14 pictures made of letters |

`test/design-system.test.js` checks the parts, both palettes and their contrast.

## Rules worth repeating

1. **Explain in the dialogue box.** Put `data-help="Sentence.|Detail."` on a row, or
   call `describe(element, …)` when the text depends on something. A view says its
   own message with `say()`. Nothing appears in the page that moves it.
   **Only explain what a name can't say**: a word's meaning, what a setting changes,
   what leaves the device, what can't be undone. A button that says "Show answer" needs
   nothing, and explaining it would take away the question.
2. **One gold cursor.** Gold means "you are here" and nothing else.
3. **Blue text can be changed or pressed.** Results and counts are `--text-bright`.
4. **The whole row works.** `menu.js` does this for any `px-row` with a control. It
   never presses a `danger` button or picks between two: a click beside Disconnect
   must not disconnect.
5. **Lists have no scroll bar.** A cut-off row shows that there is more.
6. **Names are two to four words in sentence case.** Descriptions are one sentence.

## What lexis adds

- **Parts of speech are types.** A `px-type` label says Noun or Verb in the color of a
  Pokémon type. `TYPES` in `main.js` maps the dictionary's names to the `--type-*`
  colors. A word with several types shows them in its row, and over their own meanings
  once it is open.
- **Pointing at a word reads it.** The dialogue box shows its first meaning, like an
  entry in the Ankidex.
- **Status lines speak through the dialogue box.** A `<p class="notice" hidden>` in a
  view is never drawn. Set its text, show it, add `error`, and the box says it. A
  result stays for a few seconds, and one that ends in "…" stays until the work is
  done. One that lands while its view is closed is told when it is opened again.
- **The dialogue box has one height at each size**, so that the page above it never
  moves. It holds three lines. A longer meaning is cut there and whole in its entry.
- **The battle menu asks what comes next.** `showCommands()` puts the commands beside
  the dialogue box: the grades in Review, another batch when Today is done, Log uses
  under a word report, and Next test after a typing test. The question stays in the box while somebody chooses, so
  commands have no explanations. With the keyboard in use, the cursor goes to the
  likely answer.
- **`redraw()` keeps the cursor.** Use it for any list that is drawn again after a
  change, and give its rows a `data-key`. If the row is gone, its neighbour gets the
  focus.
- **The title is only a title in a wide window**, because the sidebar lists the same
  places.
- **Phonetics are in Inter.** Outfit doesn't have those letters.

The icons are lexis's own. Ankimon shows item sprites that players download, and
those belong to Nintendo, so they can't be on a public page.

## Before you change a screen

- [ ] It works with the mouse alone and with the keyboard alone.
- [ ] It works in dark and light mode.
- [ ] It works at 1180 × 720, 840 × 590 and 420 × 640, in Chromium, Firefox and
      WebKit. The desktop app is WebKit on macOS and Linux.
- [ ] The view's own stylesheet has layout only.
- [ ] New shared parts are in `pixel-ui.css`, and in Ankimon's too if they fit there.
