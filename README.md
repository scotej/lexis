# lexis.

A minimalist word bank for essay writers. Type a word; lexis fetches a concise
definition from a human-edited dictionary, suggests sophisticated synonyms
suited to analytical writing, and then makes sure the word actually ends up in
your essays — not just in a list.

Built for VCE English, useful anywhere precise vocabulary matters.

It looks and works like a game menu, in dark or light: one gold cursor for the mouse
and the arrow keys, and a dialogue box that explains whatever the cursor is on. The
look is [Ankimon's pixel UI](https://github.com/h0tp-ftw/ankimon/blob/main/docs/design-system.md);
[docs/design-system.md](docs/design-system.md) says how lexis uses it. Pick **Dark**,
**Light** or **Match system** under **Settings → General → Color theme**.

## How it works

**Bank.** Type a word — say *demise* — and lexis looks it up in Wiktionary
(via [dictionaryapi.dev](https://dictionaryapi.dev), falling back to the
Wiktionary REST API). Definitions come from human-edited entries; the one
exception is described under *AI assist*, is offered only where the entry
defines nothing, and says so in the entry itself. When an entry only restates
an adverb as “in a … manner”, lexis clarifies it with common
same-part-of-speech results from Datamuse instead of guessing which of the
adjective's senses applies. Entries render like a print dictionary: headword,
IPA, part of speech, numbered senses. Point at a word to read its first meaning in
the dialogue box, or open it to see everything. Add several words in one go by
separating them with spaces; lexis looks them up a few at a time and adds
every word that resolved as a single change to the bank, naming any that it
could not find rather than throwing the whole list away with them. A word
whose entry does nothing but name another word as the correct spelling is
added under that word instead, and the dialogue box says so. As the bank grows, sort it
by date added, alphabetically, by due date, or by how much you've practised or
used a word in essays. **Search bank** filters saved headwords as you type:
`pr` shows words starting with `pr`, such as *pragmatic*. Matching ignores
case; clear the search (or press `esc` in the box) to see the whole bank again.

**PDF export.** In **Bank**, choose **Export PDF** to save every word and its
complete stored entry: all meanings, definitions, examples, pronunciation,
synonyms, sources, and study history. The A4 document uses white pages, dark
text, muted blue headwords, and page numbers. It includes collapsed entries
too. Choose date added, alphabetical, due date, practice count, essay-use count,
word length, or last-practised order, in either direction; the dialog starts
with the bank's current order. PDF generation runs on your device and works
offline once its PDF assets have loaded, with bundled fonts for accented words,
IPA and foreign-script examples. Rare characters outside the font/renderer
coverage are printed as explicit Unicode values such as `[U+1F600]`. Desktop opens a save
dialog; the web app downloads a `.pdf` file.

Choose **Related meanings (AI)** in either the bank or export order to arrange
words by semantic similarity. It uses your saved AI key, with the `text-embedding-3-small` embedding model
(`openai/text-embedding-3-small` through OpenRouter) (independent
of your chosen chat model). Words, dictionary meanings and synonyms are sent
in batches; a local comparison links the closest remaining meanings across
the whole bank. All words are retained. This is an approximate semantic order,
and neighbours can be related without being interchangeable synonyms.

Every embedding model OpenRouter carries is paid, so a key that has only ever
used free models is refused that request with a 402. Rather than report it as
an exhausted balance — which it is not — lexis falls back to your chosen chat
model, asks it which words belong together, and orders the bank by theme:
groups named alphabetically, with anything the model passed over collected at
the end. Every word still appears exactly once. A 402 that arrives partway
through the embeddings is a balance that genuinely ran out, and says so.

AI ordering shows progress and can be cancelled. The order
is reused in memory for exports and repeat selections during the session;
changing bank membership or dictionary content requires a new sort. Standard
sorting and exporting an existing AI order need no AI request.

**Synonyms for essays.** Each word also gets a short run of synonyms drawn
from [Datamuse](https://www.datamuse.com/api/) (corpus statistics, not AI) and
ranked by an on-device scorer that favours the formal register — uncommon but
usable words, Latinate endings, some length. They're suggestions for your
writing, deliberately *not* added to the bank.

**Stronger words.** Open the **Stronger words** tab in the bank, enter a simple
word such as *good*, and choose from formal alternatives ranked for essays.
This uses Datamuse's synonym list, without an AI key. Open a suggestion to
check its dictionary definition, then add it if it fits; neither the original
word nor the suggestions are saved automatically. Synonyms can differ in
meaning, so the definition matters more than how impressive a word sounds.

**Today.** Every day lexis picks a batch of words — ten by default, most
overdue first — and asks you to work them into that day's writing. Ticking a
word counts as a successful review. If you want a different selection,
**Refresh list** rotates in the next due words without erasing anything you
have already practised, and once a batch is done you can pull in another
without resetting it. The batch size is yours to change in **Settings**.
When an older stored adverb reaches Today, its opaque definition is upgraded
with the same lexical clarification used for newly added words.

**Review.** Classic flashcards over the same schedule: see the word, recall
the meaning, grade yourself *Again / Hard / Good / Easy*. `space` turns the card and
the arrow keys pick the grade. Scheduling is SM-2,
the algorithm behind Anki, simplified to whole days.

**Essay check.** Paste a draft (or open a `.txt` file) and lexis reads it
entirely on this device: which bank words you used, in which sentences,
what's overused, and what's still waiting on today's list. Logging the checked
draft adds every matched occurrence — including bank words outside today's
list — to that word's separate essay-use total. Matches from today's list are
also marked as practised and scheduled to return.

**Type.** A typing test, in the shape typists already know — but built out of
quotes worth typing. Sixteen thousand of them, from about 4,700 sources: film
and television dialogue, novels and plays, philosophy and science, oratory and
proverbs. Every one is attributed, so you always know who said it and where.
Sorted by length (*Short*, *Medium*, *Long*, *Thicc*), and filterable by
shelf — films, television, books, speeches, people, proverbs — alongside timed
and word-count runs and a blank page for zen. Everything monkeytype puts in
its settings is here, under **All settings**: difficulty, stop-on-error, confidence and freedom modes,
strict space, lazy mode, caret styles, tape mode, blind mode, minimum-speed
floors, live wpm.

A mistake is marked once, where monkeytype marks it. The letter you got wrong
turns red, and a word you left with something wrong in it takes a single red
rule underneath — the one you actually notice at speed, once you have scrolled
past the letter. The passages themselves are set as prose, not as a grid: your
own bank words carry a quiet rule of their own, and a red one replaces it if you
mistype one. The caret is the gold cursor: it is where you are.

What it adds is the filter only a word bank can offer: passages **with a bank
word** — or with a word from today's list, or with one that is due for review.
Meeting *demise* in a line of Dickens, at speed, is a different kind of
practice from turning over a card with *demise* on it, and it is the kind that
survives into an essay. The result screen names which of your words you just
typed, and how many tests you have now met each of them in. In the timed and
word-count modes your bank can *be* the word list.

The corpus is chosen to make that filter work. Eight hundred thousand words,
weighted towards the uncommon-but-real vocabulary a student actually banks: a
representative VCE word list turns up in 94% of cases, at a median of nine
quotes per word. Where the shelf still runs out, AI carries on (below).

Speeds, personal bests and preferences stay on the device — they are facts
about a keyboard as much as about a typist — so they are never synced,
uploaded, or sent to a model.

**Stats.** A dedicated view charts your activity — words added and reviews
done per day — alongside running totals for bank size, reviews, streak, and
essay uses. Recorded activity stays in these statistics even after a word is
later removed.

**Quick lookup.** Press `/` (or `⌘K`) anywhere for a definition without
commitment: type a word, read its senses, `esc` to close — or add it to the
bank after all. The eight views answer to the keys `1`–`8` — except while the
typing test has the keyboard, which it needs in order to be a typing test;
`esc` hands it back.

## AI assist (optional, via OpenAI or OpenRouter)

Everything above works offline and always will. On top of it, lexis offers a
layer of AI help for the parts a dictionary can't answer — and it stays off
until you hand it a key.

Paste an [OpenAI](https://platform.openai.com/api-keys) or
[OpenRouter](https://openrouter.ai/keys) API key into **Settings → AI assist**.
Lexis detects OpenRouter's `sk-or-` keys and OpenAI's other `sk-` keys locally;
a failed key is never tried against another provider. Requests go directly
to the detected provider. Leave the model blank for `gpt-5.4-mini` on OpenAI,
or `openrouter/auto` on OpenRouter. For OpenAI, use a model that supports Chat
Completions; related-meaning sorting uses `text-embedding-3-small` separately.

OpenAI keys use the same encrypted local storage as OpenRouter keys. The key
check reads the model catalogue, without making a paid generation request;
it does not prove that generation permissions or billing are enabled. OpenAI
account spending is available in its dashboard; Lexis shows session token
counts without inventing a dollar cost. OpenRouter's strict privacy routing
only applies to OpenRouter. OpenAI chat requests set `store: false`; this does
not enable zero data retention. OpenAI's [data controls](https://developers.openai.com/api/docs/guides/your-data)
explain the default abuse monitoring retention and eligible account controls.

Either provider unlocks these:

- **Essay feedback.** **AI feedback**, beside **Check essay**, sends the draft
  for structured feedback: what already works, the few changes that would
  lift it most, and what to practise next — with your bank's headwords in
  view so it can point out where your own vocabulary belongs.
- **Similar words.** Each entry and lookup grows two buttons. *Similar words*
  asks for near-neighbours suited to analytical writing, each with a note on
  what makes it different from the headword; any row's **Compare** splits the pair
  apart properly — which word implies what, where each would feel wrong, and
  which to prefer in an essay.
- **Example sentences.** The second button writes three sentences using the
  word the way an analytical essay would — drawing on your open draft when
  there is one, so the examples speak about your text rather than a generic
  novel.
- **Spelling rescue.** When no dictionary has heard of a word you typed —
  and only then, never when a dictionary is merely slow or down — the model is
  asked which word you meant. Its answer is looked up like any other word and
  used only if a dictionary recognises it, and it has to be a spelling fix
  rather than a different word: “recieve” can become “receive”, “xqzt” cannot
  become “quartz”. The word goes into your bank under the corrected spelling,
  and lexis tells you it did that.
- **Definitions that were only signposts.** Some entries define a word by
  naming another one: *gases* is “plural of gas”, *interestingly* is “in an
  interesting way”. That is true and it is not a meaning. Where an entry says
  nothing else, lexis fetches the entry for the root word and asks the model to
  write out what the derived form actually means — working from Wiktionary's
  own words rather than from memory. If the root's own entry turns out to be
  another signpost, as *realise* → *realize* is, it follows that one too; if
  there is still nothing to work from, the model is not asked at all. The entry
  records that it was written this way. Adverbs are usually settled before this
  ever runs, by the Datamuse cross-check above, which costs nothing and needs
  no key; and if the model returns another signpost, or anything goes wrong,
  the editor's original text stays.
- **Resolving conflicts.** The conflicts list (below) offers *Resolve with
  AI*: the model reads both copies of each word and says, one at a time, which
  to keep and why. Each verdict is applied through the same “Use other
  copy” path you would have used by hand, so nothing happens that you could
  not undo yourself. One pass asks about a dozen words at most, and about each
  word once; anything it does not answer for stays in the list, and the line
  under it says how many.
- **Passages to type.** In **Type**, set *Written by* to **AI** (or **Both**)
  and the model writes passages built around your bank words, at whichever
  length you asked for. They are written *ahead* of being wanted — three sit
  ready at all times, and taking one starts the next — so a test still begins
  the moment you press a key. There is one wait, when the queue first fills,
  and the view says so while it happens. If the key is missing or the model
  fails, the library carries on and the dialogue box says which.

The key is a credential like the sync token: stored only as ciphertext on the
device that holds it, never synced to GitHub or the backup folder, never
baked into any build, and sent only to the detected provider (`api.openai.com` or `openrouter.ai`). Requests go
straight from the app to the selected provider — there is no lexis server in between.
What you send is what the feature needs, and no more: essay feedback sends the
draft along with your bank's headwords; related ordering sends headwords,
dictionary senses and synonyms (up to 6,000 characters per word), without
study history or account settings; example sentences send the word and the
opening of whatever draft is in the essay view, so they can speak about your
text; passages to type send your bank's headwords and a length; similar words,
**Compare**, and a spelling rescue send the words alone; writing out a signpost
definition sends the word, its unhelpful gloss, and the dictionary's entry for
the root; resolving conflicts sends both copies of each conflicted word — their
definitions, synonyms, and how far each one's practice has got — and never your
review dates or anything about your essays. Nothing you type *into* the typing
test is sent anywhere — the scoring is arithmetic, done here.

**Know what leaves the device.** Everything else in lexis is analysed here;
these features are not, and cannot be. With an OpenRouter key, your draft goes
to OpenRouter, which forwards it to whichever provider serves the model you chose — and some
providers keep what they are sent, or train on it.

For OpenRouter, **Strict privacy** is on by default, and every request carries it:
providers that collect or retain prompts are excluded from the routing, and
lexis would rather fail to find a model than quietly use one of them. A
narrowly-hosted model — free ones especially — may have no provider that
qualifies; when that happens the error says exactly that and points at the
switch, so turning it off is a decision you make rather than a default you
fall into. Your own account settings at
[openrouter.ai/settings/privacy](https://openrouter.ai/settings/privacy)
still apply on top. Worth reading before you send work that is being
assessed. The settings panel also shows what this session has spent, so the
reported OpenRouter costs are visible. For direct OpenAI requests, consult
the OpenAI usage dashboard for costs; Lexis shows session token counts.

## Two ends, one app

lexis runs as a desktop app and as a web app, with the same features in both.
That isn't a promise to keep two codebases in step — it's structural. All the
logic (scheduling, lookups, essay analysis, merging) lives in one shared
JavaScript core under `src/core`, which both ends run unchanged. The only
difference is where the bank is kept: a JSON file on the desktop, encrypted
browser storage on the web.

The web version lives on GitHub Pages and is optional. The desktop app works
on its own, offline, exactly as before.

## CachyOS / Arch Linux

Use the signed `amd64.AppImage` from the
[latest release](https://github.com/scotej/lexis/releases/latest). The AppImage
is the cross-distribution build and keeps in-app updates working when it is
stored in a user-writable location. CachyOS is currently supported on x86_64.

```sh
sudo pacman -S --needed fuse2
install -Dm755 lexis_*_amd64.AppImage ~/.local/bin/lexis.AppImage
~/.local/bin/lexis.AppImage
```

`fuse2` is only needed to mount AppImages; skip the first command if it is
already installed.

## Sync

Sync is opt-in and costs nothing to run: GitHub hosts the page, and your bank
lives as a single encrypted file in a private repository of your own.

**Setting it up**

1. Create a private repository — say `lexis-data`. It can be empty.
2. Make a [fine-grained personal access
   token](https://github.com/settings/tokens?type=beta) scoped to *only* that
   repository, with **Contents: Read and write**. Nothing else.
3. Open lexis (web or desktop), go to **Sync**, and enter the owner, the
   repository, the token, and a password.
4. Do the same on your other device, with **the same password**.

From then on both ends pull on launch and push a few seconds after you change
anything. Add a word on your laptop, tick it off in the browser at school.

**A second copy, on your own network.** lexis can also keep an encrypted copy
in a folder you already sync between machines — a Syncthing folder, or anything
else that carries a directory across. (lexis looks for Syncthing's `.stfolder`
marker and says so if it can't find one; that notice is informational and can
be silenced.)

Set it up per machine, after GitHub sync is connected on that machine — the
folder section only appears once it is, because it is sealed with the same
password-derived key:

1. Connect GitHub sync as above, with **the same password** as your other device.
2. Go to **Sync → Backups** and nominate the folder *on this machine*: the
   desktop app takes a path (say `~/Documents/Crossing`); a browser opens a
   folder picker instead, because a page can be handed a directory but cannot
   open one by name.
3. Repeat on the other machine. The path is usually different there; take it
   from that machine's own Syncthing, not from this one.

From then on every change is written there as well as to GitHub.

**The browser can do this too.** Chrome and Edge let a page hold onto a folder
you give it — choose *Allow on every visit* at the prompt (or install lexis as
an app) and it reconnects by itself from then on. If a browser revokes that
access, which Chrome does to backgrounded tabs, the panel says so and offers a
button rather than failing quietly. Safari and Firefox ship no picker at all;
there the same file travels by hand.

**By hand, anywhere.** **Sync → Backups → By hand** saves the identical encrypted
envelope as a file, and opens files back. It is the fallback for browsers with
no picker, and the way to read a backup the folder itself considers too old —
a file taken out of the folder and a file saved here are the same format, so
either can be fed to the other. Keep the filename lexis gives it: a browser's
`… (1).json` copy is not one lexis will read.

It is a genuine second channel, not a mirror of the first. Two machines on the
same desk reconcile through the folder with no internet at all, and they do it
in seconds rather than minutes: the folder is checked every eight seconds for
the price of a directory listing, where GitHub is polled every five minutes. If GitHub
is unreachable your work still crosses; if the folder is unreachable — an
unmounted drive, a machine that is off — GitHub still carries it. Turn the
folder off and nothing else changes.

**One file per device.** Each machine writes only `bank.<device>.lexis.json`
inside a `lexis` subfolder, and reads everyone else's. That is deliberate: one
shared file with two writers is exactly what Syncthing cannot resolve, and
would sprout `.sync-conflict-…` copies every time both machines were edited
while apart. With a single writer per file there is nothing to conflict over.
Conflict copies are still handled if they do appear — they are decrypted,
merged in like any other peer, and removed only once their contents are safely
in your bank. A peer file older than six months is left alone rather than
merged, since it may hold words every live machine has since deleted.

**How conflicts resolve.** Each word carries the time it was last edited, and
deletions leave a tombstone, so devices reconcile without a server: the most
recent edit of a word wins, a copy with review history beats a freshly retyped
one, a delete beats an older edit, re-adding a word beats an older delete, and
ticks made on both devices the same day are merged rather than overwritten.
Writes to GitHub use the file's blob SHA, so a device that committed while you
were offline is never silently clobbered.

**And when resolving costs something, it says so.** A merge always produces an
answer, but sometimes the answer discards real work — a definition you edited
on one machine, a fortnight of reviews on the other. Those are listed under
**Sync → Conflicts**, naming which copy was kept, which channel it came from,
and in broad terms what the discarded one held: a further-along review
schedule, more practice, different synonyms, or a different definition.

A word's dictionary and its review schedule are resolved on separate clocks, so
the two can be kept from *different* machines — and they are listed, and undone,
separately. Each entry offers the discarded copy back: *Use other copy*
reinstates the record, *Use other definition* replaces only the dictionary
entry. Either is applied as an edit made now, so it propagates through GitHub
and the folder by the ordinary rules.

With an AI key saved, the list also offers *Resolve with AI*: the model reads
both copies of every word listed and works down them one at a time, saying for
each which copy it chose and why. A verdict to restore takes the same path
your own click would have; a verdict to keep leaves the merge's answer alone.
Either way the entry is marked dealt with, and either way you can still undo
it by hand.

Undoing never costs you scheduling. Whichever copy is further along keeps the
review history, because the schedule is not what a restore is for and it is the
one thing that cannot be recovered once dropped — so *Use other copy* takes
the discarded synonyms and practice count without rewinding spaced repetition.

It leaves the definition where it is. A definition that differs is raised as
its own conflict with its own button, so a word can have two of them open at
once; restoring the record half would otherwise carry the rejected dictionary
back in behind your back, and overrule the choice you had just made about it.

## Privacy

**On the desktop, nothing changes.** Without sync and without an AI key, the
only network requests are dictionary and thesaurus lookups when you add a
word — including the second lookup that follows a “misspelling of …” entry to
the word it names, which is a dictionary request like any other. Your bank, your review history, and every essay you check stay on your
machine in a single JSON file in the app data directory.

**With sync on**, your bank — and only your bank — is copied to the private
GitHub repository you nominate. It is encrypted on your device first, with a
key derived from your password (PBKDF2-SHA256, then AES-256-GCM). GitHub
stores ciphertext and never holds the key. Essays are never synced or
uploaded; they are analysed locally and never leave the device. Neither are
typing speeds, personal bests, or typing preferences: those stay on the
device that made them.

**With an AI key saved**, your work leaves for the detected provider when you ask
for essay feedback or the vocabulary tools, and only with what that feature
needs (see *AI assist* above). Two of those asks are made as part of adding a
word rather than at a button — the spelling rescue and the written-out
definition — and both happen only where a dictionary has already failed to
answer the question. The first sends the mistyped word alone; the second
sends the word, the unhelpful gloss, and the dictionary's entry for the root
it names. The typing test asks on its own account, but
only once you have set *Written by* to **AI**, and only ever for passages
built from your bank's headwords — never for anything you have typed.
OpenRouter requests use strict privacy routing by default; direct OpenAI
requests use the data controls described above. The other automatic requests
are key and model-catalogue checks (plus a balance check for OpenRouter) when you open **Settings → AI assist** —
it carries the key and nothing else, and it happens when you open that panel,
not when the app starts.

The key itself is stored encrypted at rest: sealed under your
password-derived session key on the web, and under a random per-device key
held in a `0600` file beside the bank on the desktop. That protects it from
other accounts on the machine and from file copies; nothing stored on your
behalf can protect it from malware already running as you, on this or any
app. Removing the key in settings erases the stored ciphertext entirely — and
so, on the web, do *use a different account* and *disconnect this device*,
since both discard the session key that sealed it at the same moment. On the
desktop neither touches it: the device key it is sealed under has nothing to
do with sync.

**The local backup folder is held to the same standard**, and for the same
reason: a synced folder is a plain directory on two machines with possibly an
untrusted relay in between. It gets the identical envelope under the identical
key, so it holds ciphertext and a README explaining as much — Syncthing carries
bytes it cannot read, and neither can anyone who copies the folder.

What the folder does *not* hide is metadata: anyone who can see the directory
learns that you use lexis, how many devices you sync, each device's random id,
and roughly how often and how much you write, from the file names, sizes, and
timestamps. Only the contents are encrypted.

In a browser, the folder you nominate is remembered as a handle in this
origin's storage, and the folder's name is not encrypted the way the bank is —
a handle cannot be. **Disconnect** and the gate's **Use another account**
both drop it, so nothing that can reach your disk outlives them.

**About the password, honestly.** GitHub Pages on a free account cannot serve
a private page — the HTML and JavaScript are public no matter what, so a login
that merely hid the interface could be walked straight past with view-source.
So the password here is not a curtain over the UI; it is the encryption key.
Someone who reads the page source learns nothing about your bank, and the
token that reaches GitHub is itself stored encrypted on your device, never
committed and never baked into the build.

The cost of that design: **a forgotten password cannot be reset.** Nothing,
anywhere, can decrypt without it.

## Development

Prerequisites: [Rust](https://rustup.rs) and Node. Then:

```sh
npm install
npm test             # the shared core, the views and the design system
npm run web          # serve the web build at localhost:5173
npm run tauri dev    # run the desktop app
npm run tauri build  # build installers
cargo test --manifest-path src-tauri/Cargo.toml
```

The quote corpus in `src/data/` is generated and committed, so nothing about a
normal build touches the network:

```sh
node tools/harvest/wikiquote.mjs    # fetch the shelves into .quote-cache/
node tools/harvest/wikisource.mjs   # speeches and essays, for the long lengths
node tools/build-quotes.mjs         # assemble them into src/data/quotes.js
```

Harvesting and choosing are deliberately separate. The harvesters know one
source each and its quirks; `build-quotes.mjs` applies one set of standards to
everything they return, so a line from a film and a line from a philosopher are
held to the same bar.

What to fetch lives in `tools/harvest/shelves.mjs`, and it is a curated list
rather than a crawl — that is the single biggest lever on quality. Wikiquote
will hand over eight hundred thousand television lines, and the large majority
are scene filler from shows nobody has heard of; naming ~700 works instead
yields 170,000 candidates worth choosing between. Adding a title to that file
is how the corpus grows.

The selection stage then balances three things that will not balance
themselves — length, kind, and source — because supply is wildly uneven (there
are 95,000 short quotes available and 6,000 long ones), rejects anything that
is not typeable, not English, not a whole sentence, or not fit for a school
screen, and caps how much any one work may contribute.

The interface follows a design system, described in
[docs/design-system.md](docs/design-system.md): shared colors and parts in
`src/pixel-ui.css`, the frame in `src/shell.css`, and only layout in the other
stylesheets. `test/design-system.test.js` holds it to that. The icons are drawn as
text in `tools/build-icons.mjs`:

```sh
node tools/build-icons.mjs          # write src/icons/*.svg
```

The typefaces travel with the app, in `src/fonts/web/`: Outfit for everything and
Inter for phonetics and accents, both SIL Open Font License 1.1. They are there
rather than named and hoped for because a system stack resolves to something else on
every machine. Nothing is fetched from a CDN, and an English bank downloads only the
latin files.

The frontend is plain HTML/CSS/JS — no framework, no bundler, so "building"
the web app is copying `src/`. The Rust backend (Tauri 2) is now a thin shell:
it stores bytes, lends the backup folder a filesystem, keeps the per-device
key that seals AI settings, and runs the updater. Everything else — including
what goes into that folder and how it is sealed — is the shared core.

Web Crypto needs a secure context, so the web build requires `https://` or
`localhost` — opening `index.html` as a `file://` URL won't work.

## Releases

Every push to `main` compiles the app for macOS, Windows, and Linux via
GitHub Actions (bundles are attached as workflow artifacts). A version commit
whose subject matches the version in `package.json` (for example `v0.4.2`)
is tested, tagged, and published automatically. Pushing a matching tag also
publishes a release.

The same push deploys the web build to GitHub Pages. To turn that on once:
**Settings → Pages → Source → GitHub Actions**. The workflow runs the test
suite first and deploys only if it passes. No secrets are involved — the sync
token is typed into the running page, never into the repository.

### "lexis is damaged" on macOS

The app isn't damaged — it's unsigned (signing requires a paid Apple
Developer account), and macOS quarantines unsigned apps downloaded from the
internet. After copying `lexis.app` to Applications, clear the flag once:

```sh
xattr -cr /Applications/lexis.app
```

Building locally with `npm run tauri build` avoids this entirely — apps you
build on your own machine are never quarantined.
