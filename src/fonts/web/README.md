# Screen fonts

`outfit-latin.woff2` is **Outfit**, the one typeface of the interface. It is the
same file that Ankimon's pixel UI ships, one variable file for the whole weight
axis, and `pixel-ui.css` declares it as `"Pixel UI"`.

`inter-latin.woff2`, `inter-latin-ext.woff2` and `inter-greek.woff2` are **Inter**.
Outfit has no phonetic alphabet and few accents, so Inter sets the phonetics and
stands in for any letter that Outfit lacks. The Greek one is there for θ, the sound
in *think*. The files are unmodified Google Fonts builds, and
the `unicode-range` descriptors in `pixel-ui.css` must stay in step with them: an
English bank only fetches the latin file, and pays for the rest when an entry
needs it.

Neither face has an italic here, and `pixel-ui.css` turns synthesis off, so nothing
in the interface is set in italics.

Licences are beside the files: `Outfit-LICENSE.txt` and `Inter-LICENSE.txt`, both
SIL Open Font License 1.1.

Nothing here is fetched from a CDN, and the Tauri build's `default-src 'self'`
covers them without a further rule. The `.ttf` files in the parent directory
are a separate matter — they are embedded into exported PDFs, never rendered on
screen; see `../../vendor/README.md`.
