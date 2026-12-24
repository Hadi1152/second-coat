# Decisions made after the spec

**Field borders use `muted`, not `line`.** The spec asks for 3:1 on field borders but has a single `line` role. At 3:1, every divider and card edge would look heavy. So `line` stays a quiet divider with no contrast rule, and anything that marks a control uses `muted` (4.5:1).

**Status colors have fixed defaults per mode.** They only move in lightness, when the page behind them would make them unreadable.

**`finalists()` was added to the learner.** The last screen in spec 2.1 needs three close variants, and the interface in 5.4 had no way to get them.

**The 24 starting points were all approved** on 2026-12-23. Their colors are frozen in `research/starting-points/approved.json`, and a test fails if a later change moves any of them visibly.

**"Neither" buys an extra round**, up to 6, and pushes less hard than first planned (0.35 to 0.12 in `learner.ts`). The two only help together. In the simulation they lift a picky user from 96.7% to 98.4% (median), and the worst quarter of very picky users from 72% to 86%.

**A locked brand color means 7 rounds, not 12**, because only three axes are left to learn.

**Hidden checks.** The demo slips two unannounced comparisons in after the learning rounds: result vs original, and result vs one of the approved palettes. The first one is the blind test of the phase 2 gate. The real tool runs without them.

**Decoration questions work like the rounds:** 1 with, 2 without, live on the page.

**The name.** The working name was `1or2`. The owner chose **Second Coat** on 2026-12-24: AI did the first coat, the second one is yours. Work kept under the old name is moved over the first time the new version runs.

## Phase 3: any local site

**Coloring by hand** was added at the owner's request (2026-12-23). It is outside the original spec. Click an element, then pick a shade, a suggestion or a hex, everywhere that color is used or on that element only. A choice is never changed behind the user's back: if it is hard to read, the tool says so and offers a fix. Text that sits on a hand-colored background is adjusted.

**`tokens.css` alone gives the full look.** It holds the site's variables, then the rules with raw colors, then the few exceptions. A test loads it on the untouched site and compares the picture, on all eight fixtures. This settles open point 1.

**Text is checked on the page itself**, against what is really behind it, and keeps at least the contrast it had, up to 4.5. When one shared color cannot work everywhere (white used on the page and on a button that became light), only that element gets its own color. This settles open point 3.

**Roles, beyond the spec.** Tints and shades follow their brand color. The far end of a brand gradient moves with it. Red and green next to another brand color keep their meaning. Pale washes of a status color stay. Unused grays move by lightness, so other pages match.

**Not done from the spec:** correcting a detected role by hand on the start screen. Coloring by hand covers most of that need.

**Hiding the mode question.** A real site is recolored in its own mode only. The demo can switch, because all its colors are roles.

## After the first try on a real site (2026-12-23)

The owner's verdict on his own dark site: good hues, bad contrast, hazy. He was right. Three causes:

1. Palettes brought their own background lightness, so near-black became gray. Text went from 17:1 to 10:1 and still passed a 4.5 rule.
2. Switching turned animations off and on, which replayed every entrance effect. The headline vanished for half a second on each press.
3. A hover color inherited the job of the gray border it replaces, so the second brand color was recolored as a gray.

**The page's depth is now off limits.** `fitPalette` takes hue, chroma and tint from the taste, and lightness from the page. Every text keeps at least 88% of the contrast it had (never below 4.5 unless the page itself was). On three pages of that site: 39 versions, 8,788 text checks, no failure, worst case 89%.

**Brand colors turn together.** A gradient from sky to violet stays a gradient between two neighbours. The distance between them changes only as much as the taste asks.

**Colors that tell things apart are left exactly as they are.** One variable with three or more different hues counts as data, even on links. So do cards that each carry their own gradient.

**The main color is the one on the buttons**, by area, not the one used most often in text.

**Suggestions come first, rounds second.** The first screen offers up to five palettes worked out from the logo and the page, each with a reason. No AI is involved. The rounds fine-tune a suggestion (6 rounds) or search from scratch (12). They avoid: hues next to the page's error color, the default violet unless it comes from the logo, and brown grounds behind a cool logo picture.

## The page follows, and three ways to open it (2026-12-23)

**Following is worked out from one color, by rules.** The changed color never moves. Around it: its own family, a counterpart from the other side of the wheel, or no color at all. A gray, black or white has three ways of its own. The depth of the page and the 88% rule hold here too, except when someone turns a dark page light by hand: then text gets 7:1 and brand colors 4.5:1, because asking for the old 11:1 would turn every brand color black.

**Between two opposite brand colors there is no third one.** Colors between the two anchors go to the nearer side. Otherwise orange and teal would put olive on the links.

**A click on an empty spot means that section.** Before, it changed the background of the whole page. A gradient background can now be painted over, on that element only.

**A color set on a button does not make links unreadable.** Both can share one color. The user chose it for the button, so text elsewhere in that color is still checked.

**Colors the page mixes itself (`color-mix`) are checked after painting**, because they cannot be foreseen. Two texts on the owner's site were missed before this.

**One engine, three doors.** The extension, the double-click page and the command share the code that finds and starts a project (`packages/cli/src/project.ts`, `run.ts`). None of them opens a site that is not known to belong to the project without asking, because the result would be saved in the wrong folder.

**The start page can start programs, so only it may ask.** It checks the origin, the host and a token made for each run, and only opens folders the person added or whose site is running.

**Windows** differs in the folder window, stopping a project, and telling which project a port belongs to. The owner uses it there.

## One panel, no steps (2026-12-24)

**The rounds were a funnel.** The owner said the tool squeezed people: choose one, choose two, neither, again. Now everything is in one panel and acts on the page at once. "1 or 2" is still there for people who cannot decide, behind "More control", and can be left at any moment. The setup screen, the finalists and the hidden checks are gone.

**Freedom is a slider.** It sets how far the ready colors may go from where the page stands now. At the low end they are neighbours of the current color. At the high end any hue and the strongest color a screen can show are allowed. Readability does not depend on it.

**A slider moves only its own axis.** Everything else stays exactly as the page has it. Lightness of the brand color comes from the page again on every move, or it would creep.

**A slider for the page takes hand-set colors along** when they have that job (all buttons, the page background). Otherwise it would move everything except the thing the person cares about. Changes to one single element stay.

**The X hides, it does not close.** Colors stay, `Alt+1` or the tab at the edge brings the panel back. While the panel is hidden the page works as usual, which replaces the old "Browse" switch.

**Unsaved work is kept outside the project**, in the user's own data folder, one file per project, so nothing appears in git. When the page's own colors changed since, it is dropped: they were probably put into the code.

**Colors travel between pages, lightness does not.** Pages of one site can differ in depth. Hue, strength and tint come along, light and dark stay with each page.

**Names say what happens.** "Let it lead" (in Arabic "he is the star") made the owner laugh. It is now "Everything else quiet".

## Open, waiting for the owner

0. **Who applies the saved colors to the source?** Proposal: the tool itself, after showing the changes, with undo. The spec says it never edits the user's files, so this needs a clear yes.

1. **Phase 2 gate.** "2 wins out of 3" passes half the time by pure chance. Proposal: 5 of 6 (about 11% by chance), plus one judge who has never seen the original. The demo keeps count either way.

The owner asked to go on to phase 3 before finishing that count, and to improve along the way.

## 0.3

**One save, every page.** Saving used to cover the open page, and on plain HTML sites the next page overwrote it. Now the other pages are opened in a hidden frame on the same local address, colored from the same kept work, and read there. Reading them any other way would miss what only the browser knows: which color each element really shows. Links that could do something (sign out, delete, pay, download) are never opened, and there is a limit of 24 pages.

**Two ways to put pages together.** In an app, styles loaded once stay loaded, so a color gets one value everywhere and the open page decides. On plain pages the same variable name can mean another color next door, so `tokens.css` holds only what every page agrees on, and the rest goes in a file per page.

**Hard to read, all at once.** The page is measured as it is painted, not as it is written. A shared color is changed when that leaves every other text in it at least as readable. Otherwise only the texts in question change. After applying, everything is measured again. Text on a picture is counted and left to the eye.

