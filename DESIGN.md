---
name: Rasa
description: Pencatat suasana hati yang privat dan hangat: kabut berwarna tinta, tinta biru tua, judul serif, dan lima warna suasana hati.
colors:
  bg: "#f3f5f9"
  surface: "#fcfdff"
  raised: "#e8ecf3"
  line: "#d8deea"
  ink: "#1f2a44"
  ink-2: "#4b5468"
  muted: "#586070"
  field: "#7d8392"
  accent: "#1f2a44"
  accent-ink: "#fcfdff"
  danger: "#b4352b"
  up: "#1a7346"
  mood-1: "#8a74d6"
  mood-2: "#5b8fd6"
  mood-3: "#a3a8b4"
  mood-4: "#5fb884"
  mood-5: "#efad35"
  quad-red: "#e0644f"
  quad-yellow: "#e9b33a"
  quad-blue: "#5b8fd6"
  quad-green: "#5fb884"
  dark-bg: "#14181f"
  dark-surface: "#1c212b"
  dark-raised: "#262c38"
  dark-line: "#2e3542"
  dark-ink: "#eef0f4"
  dark-ink-2: "#c4c9d4"
  dark-muted: "#9aa1b0"
  dark-field: "#707889"
  dark-accent: "#f2c35b"
  dark-accent-ink: "#14181f"
  dark-danger: "#ff8a7a"
  dark-up: "#5fb884"
  dark-mood-3: "#8e94a3"
typography:
  display:
    fontFamily: "Fraunces Variable, Georgia, serif"
    fontSize: "32px"
    fontWeight: 650
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Fraunces Variable, Georgia, serif"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1.2
  figure:
    fontFamily: "Fraunces Variable, Georgia, serif"
    fontSize: "28px"
    fontWeight: 650
    lineHeight: 1.05
  card-heading:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 650
    lineHeight: 1.5
  body:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.5
  hint:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  caption:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.3
rounded:
  pill: "999px"
  card: "18px"
  tile: "14px"
  control: "12px"
  small: "10px"
  bar: "8px"
spacing:
  hair: "4px"
  tight: "8px"
  cozy: "12px"
  gap: "14px"
  card: "16px"
  page-top: "20px"
components:
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "16px"
  button:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-danger-solid:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  help-button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "4px 14px"
    height: "32px"
  mood-option:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.tile}"
    padding: "10px 2px 8px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "6px 12px"
  chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
    rounded: "{rounded.pill}"
    padding: "6px 12px"
  text-field:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
  segmented:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    padding: "3px"
  tab-bar:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.muted}"
    padding: "6px"
  rail-item:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "44px"
  rail-item-current:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "44px"
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "20px"
    width: "440px"
---

# Design System: Rasa

This file records the visual system as it is in `src/styles.css` and the views today (mobile-first, one stylesheet, no framework). It describes what exists, on phones and on desktop.

## Overview

**Creative North Star: "The Pocket Journal"**

Rasa looks like a small paper notebook that someone carries in a bag: cool mist-grey pages tinted from the ink, navy ink, a serif for the few words that carry feeling, and a plain sans for everything you have to read fast. Nothing shouts. The only saturated colour on a screen is the mood itself: five hues, one per mood, used for the faces, the calendar days, the chart points and the bars. Chrome stays quiet so a mood colour reads as information, never as decoration.

The density is low and the pace is slow on purpose. People open Rasa in short gaps and sometimes in a bad hour. Cards are soft (18px corners), controls are generous, and surfaces are told apart by tone (page, card, raised panel) and a one-pixel line, not by heavy shadow. In the dark theme the shadow disappears entirely and tone alone does the work, with amber (`#f2c35b`) replacing navy as the accent.

The voice is casual Indonesian addressed to "kamu". Display type is the only place the system lets itself be expressive: Fraunces for the greeting, the check-in question, dialog titles and the big numbers. Everything an interface does (buttons, labels, chips, fields) is Inter.

**Key Characteristics:**
- Cool mist neutrals (`#f3f5f9` page, `#fcfdff` card, `#e8ecf3` raised), tinted from the navy ink (`#1f2a44`) at the same hue (about 222 degrees): tinted neutrals, never pure white or black.
- One accent role: the primary button, the focus ring and the selected state. It is navy in light and amber in dark. Mood colours are a separate, data-only family.
- Serif for expression (Fraunces), sans for work (Inter). Fixed pixel sizes, no fluid type.
- Flat by default: a hairline border and a faint two-layer shadow in light, no shadow in dark.
- Emoji faces are the mood glyphs; they are decorative and always paired with a word.
- Contrast is a tested property of the tokens, not a hope (see Do's and Don'ts).

## Colors

A cool mist-and-navy base with five mood hues and four emotion-quadrant hues. All values live as CSS custom properties on `:root`; the dark theme redeclares them under `:root[data-theme="dark"]` and, for "auto", under `:root:not([data-theme="light"])` inside `prefers-color-scheme: dark`. The two dark declarations must stay identical (a unit test enforces it).

### Primary
- **Navy Ink** (`#1f2a44`, `--ink` and `--accent`): body text, headings, the primary button fill, the focus ring, the selected chip. In light, ink and accent are the same value. In dark, ink becomes **Moonlit Paper** (`#eef0f4`) and accent becomes **Lamplight Amber** (`#f2c35b`) with `#14181f` text on it.

### Secondary
- **Slate Text** (`#4b5468`, `--ink-2`): secondary copy, the subtitle under the greeting, mood labels, supporting paragraphs. Dark: `#c4c9d4`.
- **Quiet Slate** (`#586070`, `--muted`): hints, timestamps, inactive tab labels, placeholders, calendar weekday letters. Chosen as the lightest grey that still reaches 4.5:1 on page, card and raised panel. Dark: `#9aa1b0`.

### Tertiary: mood colours (data only)
- **Dusk Violet** (`#8a74d6`, `--m1`): "buruk sekali" (1), face 😣.
- **Cornflower** (`#5b8fd6`, `--m2`): "kurang baik" (2), face 😕.
- **Stone** (`#a3a8b4`, `--m3`): "biasa" (3), face 😐. A cool neutral in light, so the mark belongs to the same family as the Mist ground (it was a warm taupe, `#a8a196`). Dark is `#8e94a3`, also cool (it was a warm grey, `#8d8a84`, which read as brown beside the blue-black surfaces). Both reach 3:1 on a card and a raised panel; `contrast.test.ts` enforces it.
- **Soft Green** (`#5fb884`, `--m4`): "baik" (4), face 🙂.
- **Marigold** (`#efad35`, `--m5`): "sangat baik" (5), face 😄.
- **Emotion quadrants** (`--q-red #e0644f`, `--q-yellow #e9b33a`, `--q-blue #5b8fd6`, `--q-green #5fb884`): the four circumplex quadrants. Used for emotion-word chips when selected, and for the four tinted cells in Insights. Selected quadrant chips carry fixed dark text (`#1f2a44`, `#10261a`, `#14181f`) chosen to reach 4.5:1 on each hue.

### Neutral
- **Mist Page** (`#f3f5f9`, `--bg`): the page, text-field fill, the opaque tab bar. Dark: `#14181f`.
- **Mist Card** (`#fcfdff`, `--surface`): cards, dialogs, the install sheet, the help button. Dark: `#1c212b`.
- **Raised Haze** (`#e8ecf3`, `--raised`): the second tonal layer: inactive mood tiles, segmented controls, notes, definition panels, the offline bar, static chips, bar tracks. Dark: `#262c38`.
- **Hairline** (`#d8deea`, `--line`): card borders, dividers between entries, grid lines. Dark: `#2e3542`.
- **Field Edge** (`#7d8392`, `--field`): borders of text fields only, 3:1 against page and card (WCAG 1.4.11). Dark: `#707889`.
- **Rust Danger** (`#b4352b`, `--danger`): errors, destructive text buttons, the solid 112 button, negative deltas. Dark: `#ff8a7a`.
- **Moss Up** (`#1a7346`, `--up`): positive deltas in Insights. Dark: `#5fb884`.

### Light ground: Mist
The light ground used to be a cream (`--bg #f7f4ee`), the one thing `impeccable detect` flagged in the app (`cream-palette` on `body`, light theme only). It was replaced with neutrals tinted from the ink hue (about 222 degrees), so light and dark are one cool family: `--bg #f3f5f9`, `--surface #fcfdff`, `--raised #e8ecf3`, `--line #d8deea`, and the text on primary and solid danger buttons `--accent-ink #fcfdff`. Everything else, dark theme included, did not change. The same value is in `index.html` (`theme-color`, light) and `public/manifest.webmanifest` (`background_color`).

### Named Rules
**The Mood Is The Only Loud Colour Rule.** Saturated colour belongs to moods and emotion quadrants. Chrome (borders, buttons, nav) stays on the mist/navy neutrals. A new surface that wants a colour must be showing a mood or a quadrant.

**The Tinted Neutral Rule.** Neutrals are tinted from the ink hue in both themes: mist in light, blue-black in dark. No cream or beige. Never `#fff` for a surface and never `#000` for text on screen. (Print is the one exception: the print block forces white and black.)

**The Words Beside The Colour Rule.** A mood is never shown by colour alone. Every mood colour is paired with its face and its word, charts carry text labels and a data table, and calendar cells carry an accessible name.

**The Data Edge Rule.** Pale mood colours reach 3:1 on a light card only with an edge. `--edge-w` is `1px` in light and `0px` in dark, and bars, chart points and calendar marks draw their edge as `color-mix(in srgb, var(--c) 40%, var(--ink))`.

## Typography

**Display Font:** Fraunces Variable (fallback Georgia, serif), with the optical-size axis (`opsz.css`).
**Body Font:** Inter Variable (fallback system-ui, -apple-system, Segoe UI, Roboto, sans-serif), with the optical-size axis.

**Character:** A soft, wonky serif for the moments that carry feeling, paired with a neutral, highly legible sans for the work. The pairing is the brand: Fraunces never appears on a button, a label or a data cell, except for the big figures (they are numbers that carry feeling).

### Hierarchy
- **Display** (Fraunces 650, 32px, 1.15, -0.01em): the screen `h1` (greeting, "Riwayat", "Wawasan", "Pengaturan", the consent title, the summary sheet title). `text-wrap: balance`.
- **Title** (Fraunces 600, 21px, 1.2): the check-in question ("Bagaimana perasaanmu?") and dialog titles.
- **Figure** (Fraunces 650, 28px / 26px / 22px, tabular numerals): the three stats in the Insights strip (28px), quadrant percentages (26px), summary stats (22px).
- **Prose headings** (Fraunces 600, 20px for the privacy notice `h2`; 17px for summary-sheet `h2`): long-form reading only.
- **Card heading** (Inter 650, 15px, 10px below): the `h2` of every card. Entry day headings are Inter 600 13px in `--ink-2`.
- **Body** (Inter 400, 15px, 1.5): everything else. Long-form prose runs at 1.6 line height. `text-wrap: pretty` on paragraphs and list items.
- **Label** (Inter 600, 14px): field legends and buttons. Buttons are Inter 600 14px (13px for `.small`).
- **Hint / note** (Inter 13px and 13.5px, `--muted`): helper text, notes in a raised panel.
- **Caption** (Inter 11.5px to 12.5px): tab labels (11.5px), mood labels, weekday letters, bar labels, bar values (600), stat terms (12.5px).

### Named Rules
**The Fixed Scale Rule.** Sizes are fixed pixel values. There is no `clamp()` and no viewport-based type. A wider screen gets more room, not bigger letters.

**The Tabular Numbers Rule.** Dates, times, counts and averages use `font-variant-numeric: tabular-nums` so columns of numbers do not jitter.

**The Serif Is For Feeling Rule.** Fraunces is reserved for headings and big figures. Interface text is Inter.

## Layout

The shell and the screens inside it change with width. One DOM order serves every width: skip link, status bar and notices, `.rail` (the top bar with the brand and the "Butuh bantuan sekarang?" pill, then the navigation), `main#main` (carrying `data-screen`), then the install sheet. Only CSS changes how it is laid out, never different markup per viewport.

**Below 768px (phones, 320 and 390 included).** A single scrolling column. `.rail` is `display: contents`, so the top bar and the tab bar behave as if it were not there. `main.page` is a flex column with a `14px` gap, `max-width: 620px`, centred, `16px` side padding (588px of content at most), `20px` top padding plus the top safe-area inset, and a bottom padding of `96px` plus the bottom safe-area inset so the last card clears the fixed tab bar (`240px` while the install sheet is up). A sticky `.statusbar` (z-index 9) holds the live region for "offline" and the "waiting to sync" pill. The top bar is one right-aligned help pill (`max-width: 620px`). The tab bar is `position: fixed` at the bottom, four equal columns, side padding `max(8px, calc(50vw - 310px))`. Pixel diffs against the pre-shell build at 320 and 390 are zero in both themes.

**768 to 1023px (tablet portrait).** Same structure, wider page: `main.page` `max-width: 784px` with `32px` side padding (720px of content), the screen heading (and its buttons) has no side inset so it starts at the card edge, the top bar and the tab bar follow that column, notices are at most `720px`. The status bar stays sticky and the tab bar stays at the bottom.

**1024px and up.** A side rail replaces the tab bar. `.app` becomes a grid of `--rail-w` (`232px`) and `minmax(0, 1fr)`, at most `1512px` wide and centred, so wider windows get empty margins in `--bg` rather than stretched cards (the middle of the content column is always `50% + --rail-w / 2`). `.rail` is a sticky, full-height (`100dvh`) column with `overflow-y: auto`, `28px 16px 24px` padding, a `1px --line` right border and an opaque `--bg` fill, holding, top to bottom: the brand (28px icon and "Rasa" in Fraunces 600 22px, not a heading or a link), the help pill at full rail width (`40px` tall, may wrap to two lines) and the navigation. Navigation items are `44px` tall, icon (20px) left of a 15px label, `12px` radius; inactive `--ink-2` 500, hover a half-strength `--raised`, current `--raised` with `--ink` 600 and `aria-current="page"`. The status bar and notices are static rows across the whole grid (a sticky bar at the top would cover the brand and the help pill). `main.page` is `max-width: 800px` with `--gutter` (`40px`) side padding and `32px` top, `64px` bottom padding (`200px` while the install sheet is up). `--rail-w` and `--gutter` are declared inside the media query, never in the first `:root` block.

**Install sheet.** Below 1024px it floats above the tab bar (`left: 50%`, `72px` up). From 1024px it is centred on the content column, `24px` from the bottom, `min(560px, 100vw - rail - 2 gutters)` wide, and it steps aside (`display: none`) while a check-in's details are open, so it never covers Save. The toast is unchanged: it sits inside the check-in card.

**Skip link.** `a.skip-link` is the first Tab stop on every screen, at every width. It is off screen until it has keyboard focus, then drawn like the primary button at the top left. It moves focus to the screen's `h1`, or to `main` when a screen has none, and does not touch the address. Unlike a tab change, which has already scrolled to the top, it lets the browser bring the heading into view, because the page may be scrolled when a keyboard user reaches for it (WCAG 2.4.7).

**Privacy notice.** From 768px the notice, its Back row and its footer line stop at `60ch + 80px` (about 70 characters per line) and are centred.

**The screens, by width.** Columns come from CSS grid on `main[data-screen="…"]`; source order is the visual order (heading, left column, right column), so Tab and a screen reader meet things in the order they are seen. Column gaps are `24px`, row gaps `14px`, and cards in a grid are `align-self: start`, so a card is as tall as its own content and never padded out to its neighbour.

| Screen | Below 768px | 768 to 1023px | 1024 to 1279px | 1280px and up |
|---|---|---|---|---|
| Hari ini | one column | one column | one column | `7fr` check-in, `5fr` today's list; heading and the support card span both |
| Riwayat | one column | one column, calendar days `56px` tall | two equal columns: calendar, list | `5fr` calendar, `7fr` list |
| Wawasan | one column | two equal columns | two equal columns | two equal columns |
| Pengaturan | one column | one column | one column | two equal stacks (Akun, Pengingat, Pasang aplikasi, Tema; Aktivitas, Datamu); heading and footnotes span both |
| Ringkasan | one column | one column | one column | a `300px` column of controls and a sheet of at most `760px`, centred |
| Privasi | one column | reading column, `60ch + 80px` | same | same |
| Consent | one card | one card of at most `680px`, centred, label `10rem` beside text | same | same |

From `1280px` the content column of the five two-column screens is `max-width: 1280px` (1200px of content); Privasi and Consent keep their narrow reading columns. The shell stops growing at `1512px`, so at 1920px the columns are about `686px` and `490px` and the rest is margin in `--bg`.

- **Hari ini.** While a check-in is open, the list of today's check-ins sticks at `24px` and is capped at `100dvh - 48px` with `overflow-y: auto`, so it follows the long form instead of floating in empty space, and a long list or note is scrolled inside it rather than left out of reach. The list asks for a thin scrollbar and draws edge shadows that show only where there is more to scroll to (a `local` background layer covers each shadow once the end is reached), because a system that hides scrollbars until you scroll would otherwise show nothing at rest. Closed, nothing sticks. From `1024px` the Save and Cancel bar sticks to the bottom of the open check-in: opaque `--surface`, a `1px --line` rule above, `12px` padding. It carries the card's bottom spacing, so the card ends where it always did. Mood then Save never needs a scroll.
- **Riwayat.** The calendar sticks at `24px` only when the window is at least `720px` tall; the list scrolls with the page. There is no scroll area inside the screen.
- **Wawasan.** The heading row and the three-number strip span both columns. Below them are two `div.col` stacks, flex columns from `768px` and `display: contents` below it: the trend and the weekday card on the left, the associations and the feelings card on the right. Stacks, not rows, so a tall card in one never opens a gap in the other (the old row grid left up to 200px empty under the shorter card); the left stack is the shorter one, so its last card (the weekday bars) grows to the height of the right stack, and the bars use that height (the track keeps `110px` as a minimum), so both stacks end on the same line. From `768px` each bar shows its average above the day label (Inter 600 12px, `--ink-2`, tabular numerals, `aria-hidden`: the item's `aria-label` already says it, and the bars on a phone stay as they were, with no value drawn). The value's line is a fixed `16px` and is empty for a day without a check-in, so every bar and label sits on the same line. The order is the phone's order, so nothing moves in the DOM. The trend card is never made two columns wide (its chart scales with its width). An opened value table lengthens only the left stack (the weekday card then keeps its natural height). With no check-ins the single message card spans both.
- **Pengaturan.** The two stacks are `div.col` wrappers, `display: contents` below 1280px, so a phone reads the same cards in the same order. The split sits after Tema, not after Pengingat: without an account the first four cards are about as tall as Aktivitas and Datamu together (about 47px apart at 1280px; split after Pengingat they were 578px apart). They are wrappers and not CSS columns because column layout moves a card to the other column whenever one grows (an opened sign-in form, an error).
- **Ringkasan.** `div.summary-layout` is `display: contents` below 1280px and in print. From 1280px the controls column starts on the sheet's top edge (the heading's `8px` top padding is dropped there), Back and Print each take a line and the full `300px` of the column, the edge of the card below, and the column sticks at `24px` when the window is at least `640px` tall. The printed sheet is unchanged.

**Not built yet.** The streak is on Hari ini and Wawasan only, not in the rail (that would make the shell read the entries). Privasi has no sticky table of contents. Riwayat has no separate day-detail panel and no screen has three columns; each of those needs content or interaction that does not exist. Nothing was tested on a physical tablet, only at those widths in a browser. Consent was checked with a render test and with its markup placed in the live shell, never with a signed-in account.

Spacing rhythm: `4px` between small items (calendar cells, nav buttons), `6px` between chips and mood tiles, `8px` between related controls, `12px` inside stacks and form rows, `14px` between cards (`24px` between columns), `16px` card padding, `18px` for section breaks (`.mt`, day groups), `20px` top of page. There is no spacing token set; values are literal.

Other width-dependent rules: below `560px` mood faces are 30px, from `560px` up 36px. The calendar is a 7-column grid with `4px` gaps and `52px` tall days (`56px` from 768px). The mood picker is a 5-column grid. Below `360px` the install sheet drops its icon column.

Accessibility scroll rules: `html` has `scroll-padding-top: 56px` and `scroll-padding-bottom: 96px` so a focused control is never hidden under the sticky status bar or the fixed tab bar (WCAG 2.4.11). From 1024px nothing is stuck above the content, so the top value drops to `24px`; the bottom stays `96px`, and becomes `200px` while the install sheet is up (its height plus its offset). Below 1024px the sheet sits above the tab bar, so while it is up the bottom value is `272px` plus the safe-area inset (tab bar, the 72px gap and the sheet's height), and a focused control stops above all of it. Unit tests require the bottom values to be at least 80px (and, with the sheet, at least its height plus offset).

Layout rules beyond the mobile column are written inside `@media screen and (min-width: …)` only. The printed summary is measured at paper width (A4 is about 794px portrait and 1123px landscape), so a plain `min-width` rule would reach it; `screen` keeps print untouched.

Print: `@media print` hides the rail, tab bar, top bar, offline bar, sync pill, toast and everything marked `.no-print`; forces a white, black-on-white palette; removes the page max-width and padding; removes card borders, padding and shadow; keeps summary tables and sections from breaking across pages.

## Elevation & Depth

Hybrid, leaning flat. Depth is mostly tonal: page (`--bg`), card (`--surface`) and raised panel (`--raised`) are three layers, separated by a one-pixel `--line` border. In light, cards add a faint two-layer shadow; in dark the shadow token is `none` and tone does all the work. Only transient things lift further: the install sheet, the dialog and the toast.

### Shadow Vocabulary
- **Card** (`--shadow`: `0 1px 2px rgb(31 42 68 / 0.05), 0 6px 24px rgb(31 42 68 / 0.05)`): every `.card`. `none` in dark and in print.
- **Selected segment** (`0 1px 3px rgb(0 0 0 / 0.12)`): the chosen option inside a segmented control.
- **Install sheet** (`0 10px 30px rgb(31 42 68 / 0.16), 0 2px 6px rgb(31 42 68 / 0.08)`): the "add to home screen" sheet.
- **Dialog** (`0 20px 60px rgb(0 0 0 / 0.35)` over a `rgb(10 14 24 / 0.55)` backdrop): modal dialogs.

### Named Rules
**The Tone First Rule.** Separate surfaces by tone and a hairline before reaching for a shadow. Shadows are ambient, never directional drama.

**The Opaque Bar Rule.** The tab bar and the side rail are painted with solid `--bg`. No translucency or blur, so label contrast never depends on what scrolls behind it. A unit test enforces this.

## Shapes

Soft and rounded, in a short ladder: `18px` for cards, dialogs and the install sheet (`--radius`); `14px` for mood tiles, quadrant cells, notices and the help-service panels; `12px` for buttons, text fields, segmented controls, notes and entry faces; `10px` for icon buttons and calendar days; `8px` for chart bars; `999px` for chips, the help pill and the toast. Borders are always `1px` (`--line` for surfaces, `--field` for text fields), except the selected mood tile (`1.5px` in its mood colour). The check-in card keeps the same `1px` edge, but once a mood is picked the whole edge shifts toward that mood (`--tint` at 45% over `--line`); there is no thicker stripe on one side, because a coloured band on one edge of a rounded card reads as a flaw. Emoji faces sit in rounded tiles. No sharp corners, no pill-shaped cards.

## Components

### Buttons
- **Shape:** 12px radius, `1px` border, `10px 16px` padding, Inter 600 14px. `.small` is `6px 12px` at 13px.
- **Default:** `--raised` fill, `--line` border, `--ink` text.
- **Primary:** `--accent` fill and border, `--accent-ink` text. One per view or dialog. The check-in Save button has `min-width: 160px`.
- **Ghost:** transparent fill, same border, for the quiet partner of a primary.
- **Danger:** transparent with `--danger` text for destructive text actions; **danger-solid** (`--danger` fill, `--accent-ink` text) for the final confirm in a destructive dialog and for the 112 call button.
- **Icon button:** `34px` square, `10px` radius, `--muted` icon that darkens on hover with a `--raised` fill. Calendar month arrows are `40px`. Inline SVG icons from `Icon.tsx`: 16px (17px inside icon buttons), stroke 2 (1.8 in icon buttons), round caps.
- **States:** `:active` scales to `0.97`; `:disabled` is `0.5` opacity; focus is the global ring.

### Help pill ("Butuh bantuan sekarang?")
- A `32px` tall pill on the top bar (from 1024px: full rail width, `40px` tall, at the top of the rail under the brand): `--surface` fill, `--line` border, Inter 600 13.5px. It is the first control after the skip link, so it is the second Tab stop on every screen, one tap from everywhere. It opens the Help dialog.

### Cards / Containers
- **Corner:** 18px. **Background:** `--surface`. **Border:** `1px --line`. **Shadow:** card shadow. **Padding:** 16px. Cards are the only container: one card per concern (check-in, today's entries, calendar, chart, impact lists, each Settings topic).
- **Support card:** a card tinted with `--m2` (8% fill, 45% border) for the "after a low stretch" prompt, with a primary button that opens Help.
- **Notice:** a raised-panel strip (14px radius) under the status bar for data-layer messages, with a dismiss ghost button.

### Mood picker (signature component)
- Five equal tiles in a 5-column grid with `6px` gaps: face (30px, 36px from 560px up, slightly desaturated at rest), then a 12px word. Each tile is a label around a visually hidden radio, in a `radiogroup`.
- **Selected:** fill is the mood colour at 22% over the card, `1.5px` border in the mood colour, face un-greyed and scaled `1.12`, word goes `--ink` 600. Focus shows the ring on the tile via `:has(:focus-visible)`.
- Picking a mood tints the check-in card's whole edge and reveals the details block (a `0.25s` rise, fade-only under reduced motion). Saving is allowed as soon as a mood is picked. From 1024px the Save bar of the open details sticks to the bottom of the card (see Layout).

### Chips
- **Style:** pill, `1px --line` border, `--surface` fill, Inter 13.5px, `6px 12px`. Hover darkens the border to `--ink-2`.
- **Selected:** `--ink` fill with `--bg` text for activities; emotion words fill with their quadrant colour and fixed dark text. Always exposed as `aria-pressed` buttons.
- **Static** (read-only counts, tags in Settings): `--raised` fill, no border, count in bold `--muted`. A remove "x" is a 24px minimum target.
- **Info button:** a 24px round "i" beside each emotion word that opens its short definition in a raised panel (`aria-expanded`, polite live region). The icon is `--muted` at full strength (at least 5.3:1 on the card) and goes `--ink` on hover and focus.

### Segmented control and toggles
- **Seg:** a raised track (`12px` radius, `3px` padding) of 2 to 3 options; the chosen one rises to `--surface` with weight 600 and a small shadow. Built from hidden radios (energy) or `aria-pressed` buttons (theme, summary range).
- **Checkbox rows:** a 24px native checkbox with `accent-color: var(--accent)`, copy in `--ink-2` 14px. On Consent, from 768px, two rows in a row are `8px` apart (a one-line label is only as tall as its box, so they touched). A row's hint (Ringkasan, "Sertakan catatanku") sits `2px` under its label.

### Inputs / Fields
- **Style:** `1px --field` border, `--bg` fill, 12px radius, `10px 12px` padding; labels are 14px 600 legends above. Time inputs size to content. Textareas resize vertically.
- **Focus:** the global `2.5px --accent` outline with `2px` offset; caret in `--accent`.
- **Error:** `--danger` 14px text below the field in a live region; invalid fields carry `aria-invalid` and `aria-describedby`.

### Entry row
- A `40px` rounded face tile tinted by mood (25% over the card), then the mood word and time (right-aligned, tabular), emotion words in `--ink-2` 13.5px, the note (pre-wrap, wraps anywhere), and edit and delete icon buttons. From 1280px the row is a grid (face, text, buttons) and the note takes the text and button columns on its own line, so it is not squeezed beside the buttons; the DOM is the same. Rows separate by a `1px --line` top border. History groups rows under a 13px day heading with a bottom hairline.

### Month calendar (History)
- A 7-column grid, Monday first, `4px` gaps, `52px` minimum day height (`56px` from 768px). From 1024px it sits beside the list and, on a window at least 720px tall, stays in view while the list scrolls. Header: month name (live) with previous and next icon buttons (disabled at the first check-in's month and at the current month).
- **Day states:** blank (aria-hidden), no check-in (muted, `aria-disabled`), filled (mood colour at 24%, 36% on hover, face emoji under the number), today (`1.5px` inset ring in `--ink`, bold number), picked (48% fill and a `2px --ink` outline with `1px` offset).
- **Keyboard:** the grid is one Tab stop (picked day, else today, else the 1st). Arrow keys move a day or a week, Home and End go to the week's ends, PageUp and PageDown change month. A text hint sits underneath.

### Stat strip and charts (Insights)
- **Stat strip:** one card, three columns divided by `1px --line` rules: a Fraunces figure (28px) above a 12.5px term. In the DOM the `dt` comes first (reverse column layout).
- **Trend:** an SVG line with hairline gridlines at the five levels, round line joins, mood-coloured points with a data edge, and an HTML axis (Sangat baik, Biasa, Buruk sekali) so the words keep body size. The line breaks where days are missing. A `details` element offers the same values as a table.
- **Weekday bars:** seven columns, tracks at least `110px` tall (on Wawasan from 768px the track fills the card, which grows to the height of the right stack) and at most `34px` wide, bars filled with the mood colour of the average, a `0.4s` height transition (none under reduced motion).
- **Impact lists:** two-column rows, name left, signed delta right in `--up` or `--danger`, with a one-line correlation caveat.
- **Quadrant grid:** a 2 by 2 of tinted cells (18 to 22% of the quadrant colour) with a Fraunces percentage.

### Navigation (tab bar below 1024px, side rail from 1024px)
- **Rail (from 1024px):** the same four buttons in a column inside the sticky `.rail`, see Layout. Same `aria-current`, same order, same `go(tab)`; only the geometry differs.
- **Tab bar style:** fixed at the bottom, four equal columns, solid `--bg`, `1px --line` top border, each item an `22px` stroke icon over an 11.5px label. Inactive items are `--muted`; the current one is `--ink` weight 600 with `aria-current="page"`. No background pill, no indicator bar.
- **Behaviour:** `go(tab)` swaps the view, rewrites the URL with `?tab=`, scrolls to top, and moves focus to the new screen's `h1` (given `tabindex=-1`). The navigation comes before the screen in the DOM at every width, so Shift+Tab from the heading lands on it. Privacy and Ringkasan are not tabs: they are pages entered from Pengaturan and Wawasan, with a Back button (`go(previous)`).

### Dialog (Help, confirm, local data)
- A modal on a `rgb(10 14 24 / 0.55)` backdrop, centred, `min(440px, 100%)` wide, `100dvh - 32px` tall at most, scrolling inside; 18px radius, 20px padding, 12px gap; Fraunces 21px title, 14.5px `--ink-2` body, actions right-aligned. The background is `inert`, Tab is trapped, Escape closes the top dialog, focus returns to the opener, `data-autofocus` picks the first focus. Destructive confirms use `alertdialog`, the solid danger button and an optional type-the-word field; their form is a flex column with the same 12px gap, so the field and the buttons never touch.
- **Help content:** two `help-service` panels (raised, 14px radius): Healing119 (primary "call" button with `tel:119,8`, a web link) and 112 (solid danger button), a findahelpline.com link and a not-a-medical-device note.

### Install sheet
- A fixed card (`min(560px, 100% - 24px)`) centred above the tab bar (`72px` up; from 1024px centred on the content column, `24px` up, hidden while a check-in is open), `z-index: 11`, with a 44px app icon, title, body or two numbered iOS steps with icons, a primary "Pasang aplikasi" (Chrome and Edge only) and a ghost "Nanti saja", plus a close icon. It slides up (`0.36s`, fade only under reduced motion), appears 1.2s after load, snoozes for 14 days, and is hidden during consent, the local-data question, Help, Privacy, Ringkasan and Pengaturan. It never covers the tab bar.

### Skip link
- A primary-style button (`--accent` fill, `--accent-ink` text, 12px radius, `10px 16px`, Inter 600 14px), `position: fixed` at the top left, translated off screen until `:focus-visible`. Text "Lewati ke konten utama" from the catalogue.

### Toast
- A dark pill (`--ink` fill, `--bg` text, 13.5px 600) that fades and rises into the bottom centre of the check-in card for 1.8s after saving. It is a polite live region; reduced motion keeps the fade and drops the rise.

### Summary sheet (Ringkasan)
- Controls sit in a `.no-print` block (period segment: 7 hari, 30 hari, custom with two date fields; a notes checkbox; the print button), a `300px` column beside the sheet from 1280px. The sheet is an `article.card` of at most `760px`: a title, the period, three summary stats in a 3-column grid (Fraunces 22px), then ranked lists (emotions, quadrants, activities), a daily table, optional notes and a footer. It prints on white with no borders, with sections and tables kept whole.

### Account, consent and settings cards
- Settings is a stack of single-topic cards: Akun, Pengingat, Pasang aplikasi, Tema, Aktivitas, Datamu (two stacks from 1280px, split after Tema, see Layout). Account states (not configured, loading, signed out with email then code steps, signed in with sync status, consent and local-data questions) all live in one card using the same field, button, note and status vocabulary. Consent replaces the whole page (the rail stays) with one card, a definition list of five rows (label beside text from 768px) and two required checkboxes before the primary button enables.

### Motion
- Transitions are 100 to 400ms and carry state only: tile and chip colour (0.15 to 0.2s), the mood tint (0.3s), the detail rise (0.25s), bar growth (0.4s), the toast (0.25s) and the install sheet (0.36s, `cubic-bezier(0.16, 1, 0.3, 1)`). `prefers-reduced-motion: reduce` drops every slide, scale and growth (the install sheet included: its rule comes after the sheet's own `animation`, so it wins), keeps plain fades and colour changes, and sets smooth scrolling to `auto`. In forced-colors mode the current navigation item is underlined, since its fill disappears. The stylesheet has exactly three keyframes: `fade`, `rise`, `sheet-in`; a unit test pins that list.

## Do's and Don'ts

### Do:
- **Do** keep text at 4.5:1 and UI parts (field borders, focus ring, data marks) at 3:1 in both themes. `tests/unit/a11y/contrast.test.ts` computes this from the tokens in `src/styles.css`: `--ink`, `--ink-2`, `--muted` on `--bg`, `--surface` and `--raised`; `--danger` and `--up` on `--bg` and `--surface`; `--accent-ink` on `--accent` and on `--danger`; `--field` and `--accent` at 3:1; each mood mark at 3:1; each quadrant chip's text at 4.5:1.
- **Do** keep every target at least 24 by 24 CSS px (WCAG 2.5.8): 24px checkboxes, 24px chip-remove and info buttons, links inside dialogs at least 24px tall.
- **Do** keep the focus ring visible and un-clipped: `2.5px solid var(--accent)`, `2px` offset, on every interactive element, and keep `scroll-padding-top` and `scroll-padding-bottom` so focus is not hidden under fixed bars.
- **Do** give every screen its own `document.title` and move focus to the new screen's heading on a tab change.
- **Do** put a status message in a live region that is in the page before the text appears.
- **Do** pair every mood colour with its face and word, and give charts a text alternative and a data table.
- **Do** write all UI text in Indonesian, addressed to "kamu"; keep it in `src/i18n.ts`, never as a literal in a view.
- **Do** keep "Butuh bantuan sekarang?" one tap away on every screen, and the streak visible on Hari ini and Wawasan.
- **Do** keep print clean: `.no-print` for controls, white and black palette, no card chrome.
- **Do** write every new layout rule inside `@media screen and (min-width: …)`, and make layouts differ by CSS only, never by rendering different markup per viewport. Keep one DOM order: skip link, help, navigation, screen.

### Don't:
- **Don't** use a mood or quadrant colour for chrome, decoration or a brand accent.
- **Don't** put translucency, blur or a gradient behind the tab bar or any text that must stay readable.
- **Don't** use Fraunces for buttons, labels, chips or table cells.
- **Don't** use fluid type (`clamp()` or viewport units) or sizes below 11.5px.
- **Don't** add a keyframe animation beyond `fade`, `rise` and `sheet-in` without updating the reduced-motion block and its test; no looping or decorative motion.
- **Don't** convey state by colour alone, and don't use `confirm()` or `prompt()`.
- **Don't** require anything but a mood to save a check-in, and don't put a new step in front of the Save button.
- **Don't** introduce a new radius, shadow or accent colour outside the ladders above without recording it here.
- **Don't** silence a detector finding with a detector-disable comment, a config ignore or a rule in this file; change the design instead.
