/**
 * Draws the icons in src/icons.
 *
 *     node tools/build-icons.mjs
 *
 * Each icon is a 14 × 14 picture, one letter for each pixel. They are shown at
 * 21, 28 and 42px, so a pixel is always 1.5, 2 or 3px. The outline is a mid blue
 * because a dark one would vanish on the dark page and a white one on the light.
 * Every icon is lexis's own: Ankimon's item sprites belong to someone else.
 */

import { mkdir, writeFile } from "node:fs/promises";

const COLORS = {
  o: "#4a6b96", // outline
  k: "#1b2a40", // ink, only ever inside something light
  w: "#f1f5fb",
  s: "#b9c8dc",
  b: "#58a6ff",
  B: "#2f6fb5",
  t: "#5fd3c8",
  T: "#2f938c",
  g: "#6fd07a",
  G: "#3b9455",
  y: "#ffd97a",
  Y: "#d0902a",
  r: "#ff8078",
  R: "#c04a52",
  p: "#b999f5",
  P: "#7f5fc9",
};

const ICONS = {
  lexis: `
..............
..............
.oooo....oooo.
owwwwo..owwwwo
owssswoowssswo
owwwwwoowwwwwo
owssswoowssswo
owwwwwoowwrrwo
owssswoowsrrwo
owwwwwoowwrrwo
obbbbwoowbrrbo
oBBBBBooBBrrBo
.ooooooooorro.
..........oo..`,
  bank: `
..............
..oooooooooo..
.oBbbbbbbbbbo.
.oBbbbbbbbbbo.
.oBbbwwwwwbbo.
.oBbbwsssobbo.
.oBbbwwwwwbbo.
.oBbbbbbbbbbo.
.oBbbbbbbbbbo.
.oBbbbbbbbbbo.
.oBoooooooooo.
.oBwswswswswo.
..ooooooooooo.
..............`,
  today: `
...oo....oo...
...os....os...
.oooooooooooo.
.orrrrrrrrrro.
.oRRRRRRRRRRo.
.owwwwwwwwwwo.
.owwwwwwwwGwo.
.owwwwwwwGGwo.
.owGwwwwGGwwo.
.owGGwwGGwwwo.
.owwGGGGwwwwo.
.owwwGGwwwwwo.
.osssssssssso.
.oooooooooooo.`,
  review: `
..............
....ooooooooo.
....opppppppo.
.oooooooooppo.
.owwwwwwwoppo.
.owwPPPwwoppo.
.owPwwwPwoppo.
.owwwwwPwoppo.
.owwwPPwwoppo.
.owwwwwwwoPPo.
.owwwPwwwoooo.
.osssssssso...
.oooooooooo...
..............`,
  typing: `
..............
..oooooooooo..
.otttttttttto.
.otwwwwwwwwto.
.otwkkkkkkwto.
.otwwwkkwwwto.
.otwwwkkwwwto.
.otwwwkkwwwto.
.otwwwwwwwwto.
.otttttttttto.
.oTTTTTTTTTTo.
.oTTTTTTTTTTo.
..oooooooooo..
..............`,
  stats: `
..............
..........ooo.
..........ogo.
......ooo.ogo.
......obo.ogo.
......obo.ogo.
......obo.ogo.
..ooo.obo.ogo.
..oro.obo.ogo.
..oro.obo.ogo.
..oro.obo.ogo.
..oRo.oBo.oGo.
.ooooooooooooo
..............`,
  essay: `
..........oo..
.ooooooo.orro.
.owwwwwoorrrro
.owssswoyyrro.
.owwwwoyyyyo..
.owssoyyyyo...
.owwoyyyyo....
.owsoyyyoo....
.owoyyyosw....
.owokyoswwo...
.owoooswwwo...
.owwwwwwwwo...
.osssssssso...
.oooooooooo...`,
  sync: `
..............
....ooooo.oo..
...obbbbbobo..
..obbbbbbbbo..
.obbooo.obbo..
.obbo..obbbo..
.oBBo..ooooo..
..ooooo..oTTo.
..ottto..otto.
..otto.oootto.
..ottttttttoo.
..ototttttoo..
..oo.ooooo....
..............`,
  settings: `
.....oooo.....
..oo.osso.oo..
.osoossssooso.
.osssswwsssso.
..oswwwwwwso..
ooswwoooowwsoo
osswwo..owwsso
osswwo..owwsso
ooswwoooowwsoo
..oswwwwwwso..
.osssswwsssso.
.osoossssooso.
..oo.osso.oo..
.....oooo.....`,
  theme: `
......oo......
..oo..oo..o...
..oyoooooo....
...oyyykkkoo..
..oyyyykkwkko.
..oyyyykkkkko.
oooyyyykkkkkoo
oooyyyykwkkkoo
..oyyyykkkkko.
..oyyyykkkwko.
...oyyykkkoo..
..oyoooooo....
..oo..oo..o...
......oo......`,
  key: `
..............
..............
...oooo.......
..oyyyyo......
.oyyooyyo.....
.oyo..oyoooooo
.oyo..oyyyyyyo
.oyo..oYYYYyYo
.oyyooyyoooyoo
..oyyyyo..oYo.
...oooo...ooo.
..............
..............
..............`,
  shield: `
..............
.oooooooooooo.
.oggggggGGGGo.
.oggggggGGGGo.
.ogggggwGGGGo.
.owggggwwGGGo.
.owwggwwGGGGo.
.oggwwwwGGGGo.
.ogggwwGGGGGo.
..oggggGGGGo..
..oggggGGGGo..
...ogggGGGo...
....oogGoo....
......oo......`,
  folder: `
..............
..............
.ooooo........
.obbbbo.......
.obbbbooooooo.
.oBBBBBBBBBBo.
.oooooooooooo.
.obbbbbbbbbbo.
.obbbbbbbbbbo.
.obbbbbbbbbbo.
.obbbbbbbbbbo.
.oBBBBBBBBBBo.
.oooooooooooo.
..............`,
  conflict: `
..............
.oooooooo.....
.owwwwwwo.....
.owsssswo.....
.owwwwooooooo.
.owsswowwwwwo.
.owwwwowRwRwo.
.owsswowwRwwo.
.owwwwowRwRwo.
.osssoowwwwwo.
.ooooowsssswo.
.....owwwwwwo.
.....oooooooo.
..............`,
  export: `
..............
..oooooooo....
..owwwwwwoo...
..owsssswwoo..
..owwwwwwwwo..
..owsssssswo..
..owwwooowwo..
..owwworowwo..
..owoooroooo..
..owworrrrro..
..osssorrro...
..ooooooro....
........o.....
..............`,
  ai: `
......oo......
......oo......
..oooooooooo..
.oppppppppppo.
.oppppppppppo.
oopkkppppkkpoo
oopkwppppkwpoo
oopkkppppkkpoo
.oppppppppppo.
.oppkkkkkkppo.
.oPPPPPPPPPPo.
..oooooooooo..
....oo..oo....
..............`,
  best: `
..............
..oooooooooo..
ooowyyyyyyYooo
oyowyyyyyyYoYo
oyowyyyyyyYoYo
.oyowyyyyYoYo.
..ooowyyYooo..
....owyyYo....
.....oyYo.....
......oo......
.....oyYo.....
....oyyyYo....
...oooooooo...
..............`,
  about: `
..............
...oooooooo...
..obbbbbbbbo..
.obbbbwwbbbbo.
.obbbbwwbbbbo.
.obbbbbbbbbbo.
.obbbwwwbbbbo.
.obbbbwwbbbbo.
.obbbbwwbbbbo.
.obbbbwwbbbbo.
.oBBBwwwwBBBo.
..oBBBBBBBBo..
...oooooooo...
..............`,
};

/** One rectangle for each run of a color in a row, one path for each color. */
function svg(name, picture) {
  const rows = picture.trim().split("\n");
  if (rows.length !== 14 || rows.some((row) => row.length !== 14)) {
    throw new Error(`${name} is not 14 × 14: ${rows.map((row) => row.length).join(" ")}`);
  }
  const paths = {};
  rows.forEach((row, y) => {
    for (const run of row.matchAll(/([^.])\1*/g)) {
      if (!COLORS[run[1]]) throw new Error(`${name} uses an unknown color: ${run[1]}`);
      (paths[run[1]] ??= []).push(`M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`);
    }
  });
  const body = Object.entries(paths)
    .map(([color, parts]) => `<path fill="${COLORS[color]}" d="${parts.join("")}"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" width="42" height="42" shape-rendering="crispEdges">${body}</svg>\n`;
}

const folder = new URL("../src/icons/", import.meta.url);
await mkdir(folder, { recursive: true });
for (const [name, picture] of Object.entries(ICONS)) {
  await writeFile(new URL(`${name}.svg`, folder), svg(name, picture));
}
console.log(`${Object.keys(ICONS).length} icons`);
