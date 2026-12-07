---
name: Rasa
description: Pencatat suasana hati yang privat dan hangat. Kain katun tak dikelantang, tinta tarum, lima warna celup alami, dan setiap hari menjadi satu benang.
colors:
  bg: "#f4eee3"
  surface: "#fdf9f1"
  raised: "#ebe2d1"
  line: "#ddd2bd"
  ink: "#1c2350"
  ink-2: "#46465c"
  muted: "#5c5868"
  field: "#857d70"
  accent: "#25307a"
  accent-ink: "#fdf9f1"
  danger: "#a8321f"
  up: "#1d6b40"
  glow: "#e6a52a"
  face-ink: "#1a1d33"
  mood-1: "#8466b8"
  mood-2: "#4f7fc6"
  mood-3: "#aca393"
  mood-4: "#4f9f6c"
  mood-5: "#e6a52a"
  quad-red: "#d9634b"
  quad-yellow: "#e6b03a"
  quad-blue: "#5f8bd0"
  quad-green: "#5aa877"
  dark-bg: "#11121c"
  dark-surface: "#191b29"
  dark-raised: "#232637"
  dark-line: "#2d3044"
  dark-ink: "#f2ecdf"
  dark-ink-2: "#cbc5b8"
  dark-muted: "#a19c92"
  dark-field: "#77736d"
  dark-accent: "#f0b440"
  dark-accent-ink: "#11121c"
  dark-danger: "#ff8b78"
  dark-up: "#62c08a"
  dark-glow: "#f0b440"
  dark-mood-1: "#9b80d6"
  dark-mood-2: "#6a95dc"
  dark-mood-3: "#8d92a5"
  dark-mood-4: "#5fb884"
  dark-mood-5: "#efb340"
typography:
  display:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "34px"
    fontWeight: 400
    lineHeight: 1.1
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "24px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  card-title:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "21px"
    fontWeight: 400
    lineHeight: 1.2
  figure:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "40px"
    fontWeight: 400
    lineHeight: 1
  stat:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "30px"
    fontWeight: 400
    lineHeight: 1.05
  card-heading:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.35
  body:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.5
  hint:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  caption:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.3
rounded:
  pill: "999px"
  card: "20px"
  tile: "16px"
  control: "14px"
  small: "12px"
  icon: "10px"
spacing:
  thread: "3px"
  hair: "4px"
  chip: "6px"
  tight: "8px"
  cozy: "12px"
  row: "14px"
  page: "16px"
  card: "18px"
  section: "20px"
  column: "24px"
components:
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "18px"
  button:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "11px 18px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.control}"
    padding: "11px 18px"
  button-small:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.small}"
    padding: "7px 13px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "11px 18px"
  button-danger-solid:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.control}"
    padding: "11px 18px"
  help-button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "4px 14px"
    height: "34px"
  mood-option:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.tile}"
    padding: "12px 2px 10px"
  mood-mark:
    backgroundColor: "{colors.mood-3}"
    textColor: "{colors.face-ink}"
    rounded: "{rounded.pill}"
    size: "44px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "6px 13px"
  chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
    rounded: "{rounded.pill}"
    padding: "6px 13px"
  text-field:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.small}"
    padding: "10px 12px"
  segmented:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    padding: "4px"
  tab-bar:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.muted}"
    padding: "6px"
  rail-item:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.small}"
    padding: "0 12px"
    height: "44px"
  rail-item-current:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.small}"
    padding: "0 12px"
    height: "44px"
  kain-cloth:
    backgroundColor: "{colors.raised}"
    rounded: "{rounded.control}"
    padding: "10px"
    height: "84px"
  reward-panel:
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 14px"
  grow-meter:
    backgroundColor: "{colors.raised}"
    rounded: "{rounded.pill}"
    height: "10px"
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "22px"
    width: "440px"
---

# Design System: Rasa

This file records the visual system as it ships in `src/styles.css` and the views (mobile-first, one stylesheet, no framework). It describes what exists, on phones and on desktop. Where it states a rule, the rule is in the code, and often in a unit test that is cited.

## Overview

**Creative North Star: "Tenun"**

Rasa is woven cloth. The ground is unbleached cotton with a faint grain. The ink is tarum indigo. The five moods are five natural dyes. Every day a person checks in becomes one thread in that day's dye, and four weeks of threads make a small piece of cloth called Kainmu. A day without a check-in is still there, as an undyed thread. The cloth only grows.

The density is low and the pace is slow on purpose. People open Rasa in short gaps and sometimes in a bad hour. Cards are soft (20px corners), controls are generous (Atkinson Hyperlegible Next at 16px), and surfaces are told apart by tone and a one-pixel line, with a soft pooled shadow in light and none in dark. In dark the cotton becomes an indigo night and the accent turns to turmeric, the same warm light that marks a reward in both themes.

Habit design is part of the visual system, not a layer on top of it. Each part of the loop has a visible form: a cue (the greeting's sub line and a reminder offer), a two-tap action (a face, then Save), an immediate reward that fits the mood, progress that only grows, and gentle recovery after a break. The guardrails are visual too: no guilt in the copy, nothing that loops, nothing in front of Save.

**Key Characteristics:**
- Warm cotton neutrals in light (`bg`, `surface`, `raised`), indigo-black in dark. Never pure white or black on screen.
- One accent role: tarum indigo in light, turmeric in dark. It marks the primary button, the focus ring, the current navigation thread, the open thread for today and progress.
- Five natural-dye mood colours, used for data only, always beside a hand-drawn face and a word.
- Young Serif (400 only) for feeling and figures; Atkinson Hyperlegible Next for everything you read fast.
- Every day is a thread: the cloth, the app icon and the navigation marker all use the same thread form.
- Kind habit loop: cue, two taps, a mood-aware reward, numbers that only grow, an undyed thread for a missed day.
- Contrast and motion limits are tested properties of the stylesheet, not hopes.

## Colors

A warm cotton-and-indigo base, five natural-dye mood colours, four emotion-quadrant colours and one turmeric glow for rewards. All values are CSS custom properties in the first `:root` block of `src/styles.css`. The dark theme redeclares them under `:root[data-theme="dark"]` and, for "auto", under `:root:not([data-theme="light"])` inside `prefers-color-scheme: dark`. The two dark declarations must stay identical (`tests/unit/a11y/contrast.test.ts` enforces it).

### Primary
- **Tarum Ink** (`ink`): body text, headings, the selected activity chip, the edge mix of data marks. In dark it becomes **Cotton Moonlight** (`dark-ink`).
- **Tarum Accent** (`accent`): the primary button, the focus ring, the current navigation thread, the open thread for today, the progress value in the growth card, checkbox `accent-color`, the text caret. A shade brighter than the ink so a filled button reads as an action, not as text. In dark it becomes **Turmeric Lamp** (`dark-accent`), with `dark-accent-ink` text on it.

### Secondary
- **Faded Indigo** (`ink-2`): secondary copy, the greeting's sub line, mood labels, the Kainmu message and goal, the backfill note, reward detail text.
- **Ash Thread** (`muted`): hints, timestamps, inactive tab labels, placeholders, the cloth's date ends, stat terms. The lightest grey that still reaches 4.5:1 on page, card and raised panel.

### Tertiary: the dyes (data only)
- **Telang Violet** (`mood-1`): "buruk sekali" (1).
- **Tarum Blue** (`mood-2`): "kurang baik" (2). Also tints the support card.
- **Undyed Kapas** (`mood-3`): "biasa" (3). A warm natural cotton in light. In dark it is a cool grey (`dark-mood-3`), and a test requires its blue channel to be above its red one, because a warm grey reads as brown beside the indigo-black surfaces.
- **Daun Green** (`mood-4`): "baik" (4).
- **Kunyit Gold** (`mood-5`): "sangat baik" (5). The same value as `glow` in light.
- **Emotion quadrants** (`quad-red`, `quad-yellow`, `quad-blue`, `quad-green`): the four circumplex quadrants. Used for emotion-word chips when selected and for the four tinted cells in Insights. Selected quadrant chips carry fixed dark text (`#1c2350` on yellow, `#0f2418` on green, `#14162a` on red and blue), each tested at 4.5:1.

### Reward
- **Turmeric Glow** (`glow`): the warm light of a reward. It tints the reward panel (16% over the card), fills the reward's check disc, tints the growth card (10%) and colours text selection (40%). It is decorative only and never carries text. Dark: `dark-glow`.
- **Face Ink** (`face-ink`): the strokes of the hand-drawn mood faces, in both themes, because the faces always sit on a dye disc.

### Neutral
- **Unbleached Cotton** (`bg`): the page, text-field fill, the opaque tab bar and rail. Dark: **Night Loom** (`dark-bg`). The same values are in `index.html` (`theme-color` per scheme) and `public/manifest.webmanifest` (`background_color`).
- **Cotton Card** (`surface`): cards, dialogs, the install sheet, mood tiles at rest, chips, the help pill. Dark: `dark-surface`.
- **Linen Raised** (`raised`): the second tonal layer: the cloth's loom, segmented tracks, notes, definition panels, the offline bar, static chips, bar and progress tracks, the current rail item. Dark: `dark-raised`.
- **Warp Line** (`line`): card borders, mood-tile borders at rest, dividers, grid lines. Dark: `dark-line`.
- **Field Edge** (`field`): borders of text fields (3:1, WCAG 1.4.11), hover borders on tiles and chips, and the dashes of an undyed thread. Dark: `dark-field`.
- **Mengkudu Red** (`danger`): errors, destructive text buttons, the solid 112 button, negative deltas. Dark: `dark-danger`.
- **Leaf Up** (`up`): positive deltas in Insights. Dark: `dark-up`.
- **Float** (`--float`, `--float-shadow`): what floats over the page for a moment, the in-app notification banner. Light: `surface` with the install sheet's shadow. Dark: `raised` and no shadow, because a `surface` card over `surface` cards would not separate and dark has no shadows. Aliases of existing tokens, so its text keeps the tested `ink`, `ink-2` and `muted` contrast (`tests/unit/a11y/contrast.test.ts`).

### Named Rules
**The Dye Rule.** Saturated colour belongs to the five mood dyes, the four quadrants and the turmeric glow of a reward. Chrome (borders, buttons, navigation) stays on cotton and indigo. A new surface that wants a colour must be showing a mood, a quadrant or a reward.

**The Tinted Neutral Rule.** Neutrals are tinted in both themes: warm cotton in light, indigo-black in dark. Never `#fff` for a surface and never `#000` for text on screen. Print is the one exception: the print block forces white and black.

**The Words Beside The Colour Rule.** A mood is never shown by colour alone. Every mood colour is paired with its face and its word. Charts carry text labels and a data table. Calendar cells carry an accessible name. The cloth is one image whose name says how many days have a check-in.

**The Data Edge Rule.** Pale dyes reach 3:1 on a light card only with an edge. `--edge-w` is `1px` in light and `0px` in dark. Bars and chart points draw their edge as `color-mix(in srgb, var(--c) 40%, var(--ink))`; filled threads carry a 1px inset edge at 60%.

## Typography

**Display Font:** Young Serif 400 (fallback Georgia, serif), from `@fontsource/young-serif/400.css`.
**Body Font:** Atkinson Hyperlegible Next Variable (fallback system-ui, -apple-system, Segoe UI, sans-serif), from `@fontsource-variable/atkinson-hyperlegible-next/wght.css`.

**Character:** A sturdy, friendly serif with ink-trap warmth for the moments that carry feeling, paired with a sans designed for legibility first. The serif is the voice; the sans is the work.

### Hierarchy
- **Display** (Young Serif 400, 34px, 1.1, -0.015em): the screen `h1` (greeting, Riwayat, Wawasan, Pengaturan, consent and summary titles). `text-wrap: balance`. Privacy prose `h1` is 30px.
- **Title** (Young Serif 400, 24px, 1.2): the check-in question "Bagaimana perasaanmu?". Dialog titles are 22px.
- **Card title** (Young Serif 400, 21px, 1.2): the titles of cards with a voice: Kainmu, the calendar month, privacy `h2`. The support and growth cards use 20px, the tips heading 19px, summary-sheet `h2` 18px. The rail brand "Rasa" is 24px.
- **Figure** (Young Serif 400, 40px, 1, tabular numerals): the two numbers under the cloth (streak and days recorded).
- **Stat** (Young Serif 400, 30px, 1.05): the stat strip in Insights. An average shown as a mood word drops to 21px and wraps to two lines at most. Quadrant percentages are 26px, summary stats 22px.
- **Card heading** (Atkinson 700, 16px, 1.35, 12px below): the `h2` of an ordinary card. Day headings in History are Atkinson 700 14px in `ink-2`. The install sheet title is Atkinson 700 16px.
- **Body** (Atkinson 400, 16px, 1.5): everything else. Long-form prose runs at 1.6. `text-wrap: pretty` on paragraphs and list items. Dialog body and entry notes are 15px.
- **Label** (Atkinson 700, 15px): field legends and buttons. Small buttons are 14px.
- **Hint** (Atkinson 400, 14px, `muted`): helper text, notes, the cloth's goal and stat terms, the backfill note (in `ink-2`).
- **Caption** (Atkinson 600, 12px to 13px): tab labels (12px), bar values (12px), trend axis words (12px), mood labels (13px, 400), weekday letters and bar labels (13px), the cloth's date ends (13px).

### Named Rules
**The Fixed Scale Rule.** Sizes are fixed pixel values. There is no `clamp()` and no viewport-based type. A wider screen gets more room, not bigger letters. Nothing is smaller than 12px.

**The One Weight Serif Rule.** Young Serif ships at 400 only, and every serif declaration says 400, so the browser never fakes a bold. Emphasis in the serif comes from size.

**The Serif Is For Feeling Rule.** Young Serif is for headings with a voice and for big figures. Buttons, labels, chips, fields and table cells are Atkinson.

**The Tabular Numbers Rule.** Dates, times, counts, averages and the cloth's figures use `font-variant-numeric: tabular-nums` so numbers do not jitter.

## Layout

The shell and the screens inside it change with width. One DOM order serves every width: skip link, status bar and notices, the in-app notification banner (only while one shows), `.rail` (the top bar with the brand and the "Butuh bantuan sekarang?" pill, then the navigation), `main#main` (carrying `data-screen`), then the install sheet. Only CSS changes how it is laid out, never different markup per viewport (`tests/unit/ui/shellCss.test.ts` forbids width queries in JS).

**Below 768px (phones, 320 and 390 included).** A single scrolling column. `.rail` is `display: contents`, so the top bar and the tab bar behave as if it were not there. `main.page` is a flex column with a `16px` gap, `max-width: 620px`, centred, `16px` side padding, `16px` top padding plus the top safe-area inset, and a bottom padding of `100px` plus the bottom safe-area inset so the last card clears the fixed tab bar (`240px` while the install sheet is up). A sticky `.statusbar` (z-index 9) holds the live region for "offline" and the "waiting to sync" pill. The top bar is one right-aligned help pill. The tab bar is `position: fixed` at the bottom, four equal columns, side padding `max(8px, calc(50vw - 310px))`.

**768 to 1023px (tablet portrait).** Same structure, wider page: `main.page` `max-width: 784px` with `32px` side padding, the screen heading (and its buttons) has no side inset so it starts at the card edge, the top bar and the tab bar follow that column, notices are at most `720px`. The status bar stays sticky and the tab bar stays at the bottom.

**1024px and up.** A side rail replaces the tab bar. `.app` becomes a grid of `--rail-w` (`232px`) and `minmax(0, 1fr)`, at most `1512px` wide and centred, so wider windows get empty margins in `bg` rather than stretched cards. `.rail` is a sticky, full-height (`100dvh`) column with `overflow-y: auto`, `28px 16px 24px` padding, a `1px` `line` right border and an opaque `bg` fill, holding, top to bottom: the brand (28px icon and "Rasa" in Young Serif 24px, not a heading or a link), the help pill at full rail width (`40px` tall, may wrap) and the navigation. The status bar and notices are static rows across the whole grid. `main.page` is `max-width: 800px` with `--gutter` (`40px`) side padding, `32px` top and `64px` bottom padding (`200px` while the install sheet is up). `--rail-w` and `--gutter` are declared inside the media query, never in the first `:root` block (a test checks it).

**Install sheet.** Below 1024px it floats above the tab bar (`left: 50%`, `72px` up). From 1024px it is centred on the content column, `24px` from the bottom, `min(560px, 100vw - rail - 2 gutters)` wide, and it steps aside (`display: none`) while a check-in's details are open, so it never covers Save.

**Notification banner.** A reminder that arrives while Rasa is open (see Components) is `position: fixed` at `z-index: 12`: above the status bar (9), the tab bar (10) and the install sheet (11), below dialogs (100) and the skip link (200). Below 1024px it sits under the top safe-area inset plus `8px`, centred, `min(560px, 100% - 16px)` wide; for up to 8 seconds it covers the top of the screen, including the help pill, which stays in the DOM and the Tab order. From 1024px it sits top-right, `24px` from the top and `24px` in from the shell's edge (`max(24px, (100% - 1512px) / 2 + 24px)`), `360px` wide. It never covers the tab bar, the install sheet or Save.

**Skip link.** `a.skip-link` is the first Tab stop on every screen, at every width. It is off screen until it has keyboard focus, then drawn like the primary button at the top left. It moves focus to the screen's `h1`, or to `main` when a screen has none, and does not touch the address.

**Privacy notice.** From 768px the notice, its Back row and its footer line stop at `60ch + 80px` (about 70 characters per line) and are centred; the prose card gets `32px 40px` padding.

**The screens, by width.** Columns come from CSS grid on `main[data-screen="…"]`; source order is the visual order, so Tab and a screen reader meet things in the order they are seen. Column gaps are `24px`, row gaps `14px`, and cards in a grid are `align-self: start`, so a card is as tall as its own content.

| Screen | Below 768px | 768 to 1023px | 1024 to 1279px | 1280px and up |
|---|---|---|---|---|
| Hari ini | one column | one column | one column | `7fr` left: check-in, then today's list; `5fr` right: Kainmu spanning both rows, sticky at `24px`; heading and support card span both |
| Riwayat | one column | one column, calendar days `56px` tall | two equal columns: calendar, list | `5fr` calendar, `7fr` list |
| Wawasan | one column | two equal columns; heading, stat strip and growth card span both | same | same |
| Pengaturan | one column | one column | one column | two equal stacks (Akun, Pengingat, Pasang aplikasi, Tema; Aktivitas, Datamu); heading and footnotes span both |
| Ringkasan | one column | one column | one column | a `300px` column of controls and a sheet of at most `760px`, centred |
| Privasi | one column | reading column, `60ch + 80px` | same | same |
| Consent | one card | one card of at most `680px`, centred, label `10rem` beside text | same | same |

From `1280px` the content column of the five two-column screens is `max-width: 1280px`; Privasi and Consent keep their narrow reading columns. The shell stops growing at `1512px`.

- **Hari ini.** On phones the order is heading, support card (only after a low stretch), check-in, Kainmu, today's list. From `1280px` the check-in and today's list sit in the left column and the cloth sits in the right column, spanning both rows, so it is never stretched and the list sits right under the check-in. The cloth is `position: sticky; top: 24px`, so the day's thread stays in view while a long check-in is filled in. Nothing else on the screen sticks (`tests/unit/ui/screenCss.test.ts`). From `1024px` the Save and Cancel bar sticks to the bottom of the open check-in: opaque `surface`, a `1px` `line` rule above, `12px` padding. Mood then Save never needs a scroll.
- **Riwayat.** The calendar sticks at `24px` only when the window is at least `720px` tall; the list scrolls with the page. There is no scroll area inside the screen.
- **Wawasan.** The heading row, the growth card (while it shows) and the three-number strip span both columns. Below them are two `div.col` stacks, flex columns from `768px` and `display: contents` below it: the trend and the weekday card on the left, the associations and the feelings card on the right. The left stack's last card (the weekday bars) grows to the height of the right stack, and the bars use that height (the track keeps `110px` as a minimum). From `768px` each bar shows its average above the day label (Atkinson 600 12px, `ink-2`, tabular, `aria-hidden`, on a fixed `16px` line that is empty for a day without check-ins); on phones the value is not drawn. With no check-ins the single message card spans both.
- **Pengaturan.** The two stacks are `div.col` wrappers, `display: contents` below 1280px, split after Tema so the stacks end close together. Wrappers, not CSS columns, because column layout moves a card whenever one grows.
- **Ringkasan.** `div.summary-layout` is `display: contents` below 1280px and in print. From 1280px the controls column (the period card, then the Laporan PDF card) starts on the sheet's top edge, Back and Cetak each take a full line, and the column sticks at `24px` only when the window is at least `1200px` tall: the column is about `1150px` at its tallest, and a sticky column taller than the window would keep Unduh PDF below it. This is a deliberate trade-off (D32): on laptop-height windows the controls scroll with the page, as they do on a phone, rather than hide the screen's primary action. Making only the period card sticky was rejected, because the PDF card would then slide underneath it.

**Spacing rhythm.** `3px` between threads in the cloth; `4px` between calendar cells and rail items; `6px` between chips; `8px` between mood tiles and related controls (`10px` from 560px, `5px` below 360px); `12px` inside stacks, forms and dialogs; `14px` between cards in a grid; `16px` between cards in the phone column and at the page top; `18px` card padding and between check-in fields; `20px` for section breaks (`.mt`, day groups, the check-in's top padding); `24px` between columns. There is no spacing token set in CSS; values are literal.

**Other width-dependent rules.** Mood faces are SVG at `44px`, `36px` below `360px`. The `min-width: 560px` query only widens the mood gap to `10px`; it is the one bare `min-width` query, and the shell test allows it by name. Below `360px` the install sheet drops its icon column and the mood gap is `5px`. The calendar is a 7-column grid with `4px` gaps and `52px` tall days (`56px` from 768px). The cloth is a 28-column grid at every width.

**Accessibility scroll rules.** `html` has `scroll-padding-top: 56px` and `scroll-padding-bottom: 96px` so a focused control is never hidden under the sticky status bar or the fixed tab bar (WCAG 2.4.11). From 1024px the top value drops to `24px`; the bottom stays `96px` and becomes `200px` while the install sheet is up. Below 1024px, while the sheet is up, the bottom value is `272px` plus the safe-area inset. Unit tests require the bottom values to be at least 80px.

Layout rules beyond the mobile column are written inside `@media screen and (min-width: …)` only, so the printed summary (laid out at paper width) never sees them.

Print: `@media print` hides the rail, tab bar, top bar, offline bar, sync pill, reward panel, the grain and everything marked `.no-print`; forces a white, black-on-white palette; removes the page max-width and padding; removes card borders, padding and shadow; keeps summary tables and sections whole.

## Elevation & Depth

Hybrid, leaning flat, on a textured ground. The page is cotton with a fine grain: `body::before` is a fixed, full-screen SVG `feTurbulence` noise behind everything (`z-index: -1`, `pointer-events: none`) at `--grain-o` opacity (`0.5` in light, `0.25` in dark, hidden in print). It never sits over text. Above it, page (`bg`), card (`surface`) and raised panel (`raised`) are three tonal layers separated by a one-pixel `line`. In light, cards add a soft shadow that pools below them; in dark the shadow token is `none` and tone does the work. Only transient things lift further: the install sheet, the notification banner and the dialog.

### Shadow Vocabulary
- **Card** (`--shadow`: `0 1px 0 rgb(28 35 80 / 0.04), 0 12px 28px -14px rgb(28 35 80 / 0.18)`): every `.card`. `none` in dark and in print.
- **Selected mood** (`0 8px 18px -10px color-mix(in srgb, var(--c) 80%, transparent)`): a soft glow in the picked dye under the selected mood tile.
- **Selected segment** (`0 1px 3px rgb(28 35 80 / 0.14)`): the chosen option inside a segmented control.
- **Thread edge** (`inset 0 0 0 1px color-mix(in srgb, var(--c) 60%, var(--ink))`): a dyed thread's edge, part of the Data Edge Rule.
- **Install sheet** (`0 12px 32px rgb(28 35 80 / 0.18), 0 2px 6px rgb(28 35 80 / 0.08)`): the "add to home screen" sheet. The notification banner reuses it through `--float-shadow` in light; in dark it is `none`.
- **Dialog** (`0 24px 64px rgb(12 14 30 / 0.35)` over a `rgb(12 14 30 / 0.55)` backdrop): modal dialogs.

### Named Rules
**The Tone First Rule.** Separate surfaces by tone and a hairline before reaching for a shadow. Shadows are soft and ambient, never a hard offset.

**The Grain Behind Rule.** Texture lives on the page ground only, behind every surface and never over text. Cards, fields and bars stay plain.

**The Opaque Bar Rule.** The tab bar and the side rail are painted with solid `bg`. No translucency or blur, so label contrast never depends on what scrolls behind them. A unit test enforces this.

## Shapes

Soft and rounded, in a short ladder: `20px` for cards, dialogs and the install sheet (`--radius`); `16px` for mood tiles; `14px` for buttons, segmented tracks, the reward panel, the cloth's loom, quadrant cells, notices and help-service panels; `12px` for small buttons, text fields, notes, definition panels, calendar days, rail items and the skip link; `10px` for icon buttons and segment options; `999px` for chips, the help pill, threads, weekday bars and the progress track. Borders are `1px` (`line` for surfaces, `field` for text fields), except mood tiles (`1.5px`, in the dye once picked) and the open thread for today (`1.5px` dashed `accent`). The check-in card keeps its `1px` edge, but once a mood is picked the whole edge shifts toward that dye (`--tint` at 55% over `line`); there is no thicker stripe on one side.

The thread is the recurring silhouette: a rounded vertical stroke. It is a day in the cloth, a bar in the app icon (`public/icons/icon.svg`: five dye threads on indigo, crossed by three weft bands) and the current-item marker in the navigation (a `3px` accent thread over the tab icon, or down the left edge of the rail item). No sharp corners, no pill-shaped cards.

## Components

### Buttons
- **Shape:** 14px radius, `1px` border, `11px 18px` padding, Atkinson 700 15px. `.small` is `7px 13px`, 14px text, 12px radius.
- **Default:** `raised` fill, `line` border, `ink` text. Hover mixes the fill 30% toward `line`.
- **Primary:** `accent` fill and border, `accent-ink` text; hover mixes 12% toward `ink`. One per view or dialog. The check-in Save button has `min-width: 168px` and `13px` block padding.
- **Ghost:** transparent fill, same border, `raised` on hover, for the quiet partner of a primary.
- **Danger:** transparent with `danger` text for destructive text actions; **danger-solid** (`danger` fill, `accent-ink` text) for the final confirm of a destructive dialog and the 112 call button.
- **Icon button:** `36px` square, `10px` radius, `muted` icon that goes `ink` on a `raised` fill on hover. Calendar month arrows are `40px`. Inline stroke icons from `Icon.tsx`: 16px (17px inside icon buttons), stroke 2 (1.8 in icon buttons), round caps.
- **States:** `:active` scales to `0.97`; `:disabled` is `0.5` opacity; focus is the global ring (`2.5px solid accent`, `2px` offset).

### Help pill ("Butuh bantuan sekarang?")
- A pill at least `34px` tall on the top bar (from 1024px: full rail width, `40px`): `surface` fill, `line` border (`field` on hover), Atkinson 700 14px. It is the second Tab stop on every screen and opens the Help dialog.

### Cards / Containers
- **Corner:** 20px. **Background:** `surface`. **Border:** `1px line`. **Shadow:** card shadow. **Padding:** 18px. One card per concern.
- **Support card:** a card tinted with `mood-2` (9% fill, 45% border) for the "after a low stretch" prompt, with a serif 20px title and a primary button that opens Help.
- **Notice:** a raised strip (14px radius) under the status bar for data-layer messages.

### Mood picker
- Five equal tiles in a 5-column grid (gap `8px`, `10px` from 560px, `5px` below 360px). Each tile is a label around a visually hidden radio, in a `radiogroup`: a hand-drawn face (44px, 36px below 360px), then a 13px word. At rest: `surface` fill, `1.5px line` border, 16px radius; hover border `field`; `:active` scales to `0.95`.
- **Selected:** the dye at 20% over the card, border in the dye, the dye's soft glow below, the face scaled `1.1` and turned `-4deg` with a small overshoot, the word `ink` 700. The other faces fade to `0.55`. Focus shows the ring on the tile via `:has(:focus-visible)`.
- Picking a mood tints the check-in card's whole edge and reveals the optional details (energy, emotion words, activities, note, time). Saving is possible as soon as a mood is picked: two taps.

### MoodMark (hand-drawn faces)
- `src/views/MoodMark.tsx`: an inline SVG on a 40 by 40 viewBox. A disc (`r 18.5`) in the mood's dye, and ink features in `face-ink` (stroke `2.6`, round caps and joins): 1 squeezed eyes and a deep frown, 2 raised brows and a small frown, 3 dot eyes and a level mouth, 4 a gentle smile, 5 smiling closed eyes and a filled open laugh.
- Sizes: 44px in the picker, 40px in entry rows, 22px in calendar days. Always `aria-hidden`: whatever shows a face also shows the word. They replace system emoji, which looked different on every phone.

### Check-in backfill note
- When the check-in's time was set from the cloth's "Catat untuk kemarin" (the `rasa:backfill` event carries yesterday at 20:00), a 14px `ink-2` line sits under the question: "Untuk {day, time}." with an "Atur ke sekarang" link. It shows only before a mood is picked; after that the time field in the details shows the same value. The person can change the time before saving.

### Reward panel
- The panel after saving (`.toast`) opens in place inside the check-in card, under the faces; nothing covers them. At rest it is collapsed (no height, no padding). Shown: `12px 14px` padding, `16px` above, 14px radius, `glow` at 16% over the card, `ink` text at 15px. A 22px check disc in `glow` with a `#1c2350` stroke leads; then "Tersimpan." in bold and one line in `ink-2`.
- **The line fits the moment:** a first check-in is greeted; a milestone streak (3, 7, 14, 21, 30, 50, 100, 200, 365) is named; a hard check-in (mood 1 or 2) is acknowledged, never celebrated, even on a milestone day; a second check-in joins today's thread; a past day's check-in joins that day's thread; an ordinary day gets one line from a small set, the same line all day. Editing an entry shows only "Tersimpan.".
- It is a polite live region, stays 4.2s with a line (1.8s without), and is hidden in print.

### Kainmu (signature component)
- `src/views/Kain.tsx`, a card on Hari ini. A row with the serif title "Kainmu" (21px) and, while a streak runs, the next goal in 14px `ink-2` ("{left} hari lagi menuju {goal} hari").
- **The cloth:** a `raised` loom, 14px radius, `84px` tall, `10px` padding, 28 columns with `3px` gaps: four weeks, oldest left, today right. Pale weft bands (`2px` of `surface` at 30% every `10px`) cross it so a run of days reads as cloth. A filled day is a pill-shaped thread with diagonal stripes of its dye (lightened 22% toward white, then full), with an inset edge. A day without a check-in is an **undyed thread**: a `2px` dashed `field` line at 60% opacity, never a hole or a mark. Today without a check-in is an open thread with a `1.5px` dashed `accent` border. The cloth is one `role="img"` with a name that counts the days; its date ends (13px `muted`) are `aria-hidden`.
- **Progress that only grows:** two serif figures (40px) under the cloth with 14px `muted` terms: "hari beruntun" and "hari tercatat". While a streak runs, the streak leads. After a break, "hari tercatat" (a number that never goes down) leads and the streak follows.
- **Message and actions:** one sentence (`ink-2`, `46ch`) that fits where the person is: first thread, done for today, keep the streak, or welcome back after a break. After a break with an empty yesterday, a small default button "Catat untuk kemarin" opens the check-in set to yesterday evening. Where push is supported but off, a small ghost button "Pasang pengingat" goes to Settings.
- When today's thread appears while the screen is open (after saving), it weaves in once (`weave`, 0.9s, grows down from the top). It does not animate on later visits.
- From 1280px the card is the right column of Hari ini, sticky at 24px (see Layout). `tests/unit/ui/kain.test.tsx` covers the image name, messages, the order swap, backfill, the reminder offer, milestones and the weave.

### Growth card (Wawasan)
- Shown above the stat strip until 7 days have check-ins, spanning both columns from 768px. `glow` at 10% over the card, a serif 20px title "Wawasanmu sedang tumbuh", one `ink-2` sentence, and a meter: a native `progress` (10px tall, pill, `raised` track, `accent` value) beside "{n} dari 7 hari" (14px 600 `ink-2`). It only fills; it never counts down.

### Chips
- **Style:** pill, `1px line` border, `surface` fill, 14px, `6px 13px`. Hover border `field`.
- **Selected:** `ink` fill with `bg` text, 600 for activities; emotion words fill with their quadrant colour and fixed dark text. Always `aria-pressed` buttons.
- **Static** (read-only counts, tags in Settings): `raised` fill, no border, count in bold `muted`. A remove "x" is a 24px minimum target.
- **Info button:** a 24px round "i" beside each emotion word that opens its definition in a raised panel (`aria-expanded`, polite live region).

### Segmented control and toggles
- **Seg:** a raised track (14px radius, `4px` padding) of 2 to 3 options (`8px 16px`, 10px radius, 15px); the chosen one rises to `surface`, `ink` 700, with a small shadow. Built from hidden radios (energy) or `aria-pressed` buttons (theme, summary range).
- **Checkbox rows:** a 24px native checkbox with `accent-color: accent`, copy in `ink-2` 15px.

### Inputs / Fields
- **Style:** `1px field` border, `bg` fill, 12px radius, `10px 12px` padding; legends Atkinson 700 15px above. Time inputs size to content. Textareas resize vertically.
- **Focus:** the global ring; caret in `accent`.
- **Error:** `danger` 15px text below in a live region; invalid fields carry `aria-invalid` and `aria-describedby`.

### Entry row
- A 40px MoodMark, then the mood word and time (13px `muted`, tabular), emotion words in `ink-2` 14px, the note (15px, pre-wrap, wraps anywhere), and edit and delete icon buttons. From 1280px the row is a grid and the note takes its own line under the words and buttons; the DOM is the same. Rows separate by a `1px line` top border. History groups rows under a 14px day heading with a bottom hairline.

### Month calendar (History)
- A 7-column grid, Monday first, `4px` gaps, `52px` minimum day height (`56px` from 768px), 12px radius. Header: the month in serif 21px with previous and next icon buttons (40px).
- **Day states:** blank; no check-in (`muted`, `aria-disabled`); filled (dye at 24%, 38% on hover, a 22px MoodMark under the number); today (`2px` inset ring in `accent`, heavier number); picked (dye at 50% and a `2px ink` outline with `1px` offset).
- **Keyboard:** one Tab stop; arrows move a day or a week, Home and End go to the week's ends, PageUp and PageDown change month.

### Stat strip and charts (Insights)
- **Stat strip:** one card, three columns divided by `1px line` rules: the 7-day and 30-day averages as mood words (serif 21px) and the streak as a number (serif 30px), each above a 13px term. The `dt` comes first in the DOM.
- **Trend:** an SVG line in `ink-2` with hairline gridlines, dye-coloured points with a data edge, and an HTML axis. A `details` element offers the same values as a table.
- **Weekday bars:** seven pill tracks (at least `110px` tall, at most `34px` wide), bars in the dye of the average, a `0.4s` height transition.
- **Impact lists:** name left, signed delta right in `up` or `danger`.
- **Quadrant grid:** a 2 by 2 of tinted cells (18 to 22%) with a serif 26px percentage.

### Navigation (tab bar below 1024px, side rail from 1024px)
- **Tab bar:** fixed at the bottom, four equal columns, solid `bg`, `1px line` top border, each item a 22px stroke icon over a 12px 600 label. Inactive items are `muted`; the current one is `ink` 800 with `aria-current="page"` and a `28px` by `3px` `accent` thread above its icon.
- **Rail:** the same four buttons in a column, `44px` tall, 20px icon left of a 15px label, 12px radius; inactive `ink-2` 500, hover a half-strength `raised`, current `raised` with `ink` 700 and a `3px` by `24px` `accent` thread down its left edge.
- **Behaviour:** `go(tab)` swaps the view, rewrites `?tab=`, scrolls to top and moves focus to the new screen's `h1`. In forced-colors mode the current item's label is underlined.

### Dialog (Help, confirm, local data)
- A modal on a `rgb(12 14 30 / 0.55)` backdrop, centred, `min(440px, 100%)` wide, scrolling inside; 20px radius, 22px padding, 12px gap; serif 22px title, 15px `ink-2` body, actions right-aligned. The background is `inert`, Tab is trapped, Escape closes, focus returns to the opener. Destructive confirms use `alertdialog` and the solid danger button.
- **Help content:** two raised `help-service` panels (Healing119 and 112) with 44px buttons, a findahelpline.com link and a not-a-medical-device note.

### Install sheet
- A fixed card (`min(560px, 100% - 24px)`, 20px radius, `14px 8px 14px 14px` padding) with a 44px app icon, a 16px title, body or numbered iOS steps, a primary install button and a ghost "Nanti saja", plus a close icon. It slides up (`sheet-in`, 0.36s), appears 1.2s after load, snoozes for 14 days and never covers the tab bar or Save.

### Notification banner (in-app push)
- **Opened from the tray (D34).** A tapped check-in reminder opens the app with `?checkin=1&via=notification`; `takeQuickFromUrl` (`src/lib/notify.ts`) cleans the address before the first render, so the card on Hari ini does not take focus, and the banner shows "Lagi merasa apa?" with the moods as soon as it may (after loading, signing in and consent). It does not go by itself in this case: the person came to answer.
- **Check-in inside it (D33, `src/views/PushCheckIn.tsx`).** A reminder whose address asks for a check-in (`?checkin`) carries the five moods under its text: a toolbar of 34px faces with their words (one Tab stop; arrows, Home and End move along it), ignored for the first 450ms while the card drops in so a finger already on its way is not an answer. Picking one turns the card into a small form: the header shrinks to the icon and "Rasa · sekarang", the picked mood becomes a pill (tap to go back to the moods), "Langkah n dari 5" sits right, then one step at a time (Energi, Beri nama perasaanmu, Lagi ngapain, Catatan) with Kembali, Lanjut and Simpan check-in. Focus goes to each step's heading. While it is filled in, the timer stops, Escape and swiping do nothing, the grabber hides, the card scrolls inside itself up to the window height, and the close button is named "Tutup tanpa menyimpan". After saving: a check, "Tersimpan" and the kind line from the check-in card, focused if focus was inside, gone after 6 seconds (paused the same way); a mood of 2 or below adds the "Butuh bantuan sekarang?" link. A second reminder while it is filled in leaves it alone.
- `src/views/PushBanner.tsx`. When a reminder arrives while Rasa is open and in front, the service worker asks the window first (`public/sw.js`); the app shows this banner instead of a system alert, like a native app in the foreground. The text is the push's own fixed, generic text; it never names a mood or a note.
- **Anatomy:** a `section` labelled "Notifikasi", `--float` fill, `1px line` border, 20px radius, `4px` padding, two columns: the open button and a 36px close icon button ("Tutup notifikasi"). The open button (16px radius, `10px 4px 12px 10px` padding) holds the 36px app icon (`icon.svg`, 10px radius) beside three lines: "Rasa" (Atkinson 700 13px `ink`) · the time (600 13px `muted`, tabular; "sekarang" within a minute, and for a send time ahead of the device clock; otherwise "08.00"), the title (Atkinson 700 16px), the body (15px `ink-2`, 1.4, `text-wrap: pretty`). A visually hidden "Buka check-in." ends its name, so the name starts with the visible text (2.5.3). Hover on either button mixes `line` 45% into `--float`. On touch screens (`pointer: coarse`) a 36 by 4px grabber thread (`field` mixed 45% into `--float`) sits under the text.
- **Behaviour:** it drops in (`drop`, 0.32s). It leaves after 8 seconds, enough to read two short lines unhurried. The timer pauses while the pointer is over it, while it is touched (a press let go outside the card still ends the pause), while focus is inside and while the tab is hidden, then starts again from the full 8 seconds. The pause is a courtesy, not how it meets WCAG 2.2.1: a keyboard user in `main` cannot reach it in time, and pausing is not one of 2.2.1's mechanisms. It conforms because it is not essential: the same check-in is always on Hari ini, and the status region has already said the text. Never move focus into it to make up for that. The close button, Escape (focus inside) and a swipe up (past 40% of its height, or faster than 0.5px/ms; down gives at most 12px) close it with a 0.2s slide and fade. A tap or Enter opens the check-in through the same flow as a tapped system notification and removes it at once. A second reminder replaces the text in place, resting where a banner rests even if the first was mid-swipe, and restarts the timer. A reminder that reaches the page after the worker stopped waiting (`respondBy`, a busy main thread) is not shown: the system notification has already alerted.
- **Accessibility:** it never takes focus. A polite `role="status"` paragraph, always in the page, says "Notifikasi dari Rasa: {title} {body}"; the card itself is not live. The same text twice is emptied and put back after 100ms, so it is said again. If focus was inside when it closes, focus goes back to where it was, or to the screen heading. Swiping has a single-pointer alternative, the close button (2.5.1). Hidden in print.
- **Withheld** (the system notification shows instead) on loading, sign-in and consent, while Help, the local-data question or any dialog is open, and in a hidden tab; if one of those starts while it is up, it goes at once.

### Skip link
- A primary-style button (`accent` fill, `accent-ink` text, 12px radius, `10px 16px`, Atkinson 700 15px), fixed at the top left, translated off screen until `:focus-visible`.

### Summary sheet (Ringkasan)
- Controls in a `.no-print` block; the sheet is an `article.card` of at most `760px` with a title, the period, three serif 22px stats, ranked lists, a daily table, optional notes and a footer. It prints on white with no borders.
- The header holds Back and **Cetak**, a default small button (it used to be primary). The screen's one primary action is **Unduh PDF** in the Laporan PDF card.
- **Laporan PDF card** (`.summary-pdf`, 16px under the period card, inside `.no-print`): the 16px Atkinson 700 heading, a hint saying the file is made on this device and sent nowhere, two optional text fields ("Namamu", "Untuk"; `autocomplete="off"`, 80 characters, no `form`) in an `auto-fit, minmax(220px, 1fr)` grid (one column on a phone and in the 300px column, two in a wide card). "Untuk" has its own example hint under it ("Misalnya nama dokter atau psikologmu."), and the privacy hint ("hanya dicetak di berkas ini…") sits under both and describes both; neither hint describes the button. Then the primary button at full width and 44px tall. The button's label says what will happen: "Unduh PDF", or "Simpan atau bagikan PDF" where the share sheet will open. While the file is made it reads "Menyiapkan PDF…" with `aria-busy` and `aria-disabled` (not `disabled`, so focus stays), and the status line stays empty so the busy message is announced once. If a phone refuses to share after the wait, the button becomes "Bagikan PDF" with an "Unduh saja" link under it. A single always-mounted `role="status"` line in `ink-2` reports progress and the file name; a failure is a `role="alert"` in `danger`; the button is described only by why it is disabled: a period without check-ins (a `muted` hint), custom dates the wrong way round (the range error), a period over 366 days (`danger` text), or a browser that cannot make the file.

### PDF report (Laporan PDF)
- A4 portrait (595.28 × 841.89 pt), margins 48 top, 46 left and right, 56 bottom. Footer on every page 28pt from the bottom: "Rasa · Laporan suasana hati · {period}" left, "Halaman i dari n" right, 9pt `#444` under a 0.5pt `#9a9a9a` rule.
- Type in pt, nothing under 9pt: title Young Serif 22 in tarum ink `#1c2350`; section headings Young Serif 13 with a 0.5pt black rule under them; figure values Atkinson 700 16 (lining numerals: Young Serif's old-style 1 and 0 read as I and o, and the writer has no OpenType features to switch them), in a grid of three by three with the low-day and high-day counts side by side at the same weight; labels Atkinson 700 9; body and the disclaimer Atkinson 400 10/14 (the disclaimer is body size, in a 0.6pt box on page 1); tables Atkinson 9/12 with a bold header, a 0.6pt black rule under it and 0.4pt `#c8c8c8` row rules, repeated on each page. The fonts are embedded whole, so the PDF looks the same everywhere.
- **Grayscale rule:** black text on white, `#444` for secondary text. The mood dyes (light values) appear only as the fill of a daily-mean dot with a 0.6pt black edge and as 7pt swatches beside the five scale words. Position and words carry every meaning, so the page reads the same printed in black and white.
- **Mood chart:** one value per day on one axis: a dot at the daily mean, a 1pt line from the day's lowest to highest check-in, a 0.5pt grey line only between consecutive logged days (never across a missing day), and a coverage strip of squares under the axis (filled for a logged day, an outline for a day without one: the undyed thread, in print). Over 92 days it becomes one 31-slot panel per month. Energy is the same axis with three levels, or a monthly table over 92 days. The charts are vector paths; their text equivalent is the daily log at the end of the report.
- **Stretches and the daily log:** "Rentang yang perlu dicatat" always prints a two-column table with the count for each fixed rule; past 20 stretches the list shows the 20 most recent and says from which date. In the daily log, a note that starts a page, or carries on there, is preceded by a 9pt bold `#444` line naming its day ("Sel 10 Feb 2026 (lanjutan)", or "… · Catatan 15.10 (lanjutan)"), 4pt under the repeated header's rule. Over 92 days, a run of months without check-ins is one line in the mood panels and one row in the energy table.
- The report body is neutral Indonesian for a clinician, not the "kamu" voice, and uses no emoji (tag icons are left out). Atkinson's latin-ext subsets are embedded beside the Latin ones (only when a character needs them), so Ł, ş, ğ and Đ print as written. Emoji are removed; a run of another script (Arabic, Chinese, Cyrillic, Vietnamese tone letters) becomes one "[…]", never "?", which would read as the person's own question mark. A note that lost characters says so on the line under it, and the last page says so once for the whole file.
- The PDF is not tagged (no structure tree), so a screen reader gets one text stream in drawing order. Tagging is on the backlog (README, Batasan).

### Account, consent and settings cards
- Settings is a stack of single-topic cards (Akun, Pengingat, Pasang aplikasi, Tema, Aktivitas, Datamu), all in the same field, button, note and status vocabulary. Consent replaces the page with one card, a definition list of five rows and two required checkboxes before the primary button enables.

### Motion
- Transitions carry state only: tile, chip and button colour (0.15 to 0.2s), the face's pop when picked (0.25s, `cubic-bezier(0.34, 1.56, 0.64, 1)`), the card's dye edge (0.3s), the reward panel (opacity 0.3s; height, margin and padding 0.45s, `cubic-bezier(0.16, 1, 0.3, 1)`), bar growth (0.4s).
- The stylesheet has exactly five keyframes: `drop` (the notification banner, 0.32s, 16px down), `fade` (opacity), `rise` (the details, 0.3s, 8px up), `sheet-in` (the install sheet, 0.36s, 14px up) and `weave` (today's thread, 0.9s, scaleY from 0). Each runs once. Nothing loops: the test forbids `infinite`.
- `prefers-reduced-motion: reduce` maps `drop`, `rise`, `sheet-in` and `weave` to `fade` (the install sheet's and the banner's rules come after their own `animation` shorthand so they win; the banner still follows a finger, but snaps back and leaves with a fade only), turns the reward panel into an opacity-only `0.2s` transition, drops the press scales and the face pop, drops bar growth and sets scrolling to `auto`. `tests/unit/a11y/contrast.test.ts` pins this block, the keyframe list and the absence of `infinite`.

## Do's and Don'ts

### Do:
- **Do** keep text at 4.5:1 and UI parts (field borders, focus ring, data marks) at 3:1 in both themes. `tests/unit/a11y/contrast.test.ts` computes this from the tokens: `ink`, `ink-2`, `muted` on `bg`, `surface` and `raised`; `danger` and `up` on `bg` and `surface`; `accent-ink` on `accent` and `danger`; `field` and `accent` at 3:1; each mood mark at 3:1 on a card and a raised panel; each quadrant chip's text at 4.5:1.
- **Do** keep every target at least 24 by 24 CSS px (WCAG 2.5.8).
- **Do** keep the focus ring visible and un-clipped (`2.5px solid accent`, `2px` offset) and keep the scroll-padding values so focus is not hidden under fixed bars.
- **Do** pair every mood colour with its MoodMark face and its word, and give charts and the cloth a text alternative.
- **Do** use Young Serif at 400 only, and Atkinson Hyperlegible Next for every button, label, chip, field and table cell.
- **Do** keep the habit loop visible on Hari ini: a cue in the greeting's sub line, two taps to save, a reward that fits the mood, the cloth with "hari tercatat", and a reminder offer only where push is supported and off.
- **Do** show a missed day as an undyed thread, let "hari tercatat" lead after a break, and offer "Catat untuk kemarin" when yesterday is empty.
- **Do** acknowledge a hard check-in (mood 1 or 2) in the reward instead of celebrating it, even on a milestone.
- **Do** write all UI text in Indonesian, addressed to "kamu", in `src/i18n.ts`, never as a literal in a view.
- **Do** keep "Butuh bantuan sekarang?" one tap away on every screen, and the streak visible on Hari ini and Wawasan.
- **Do** write every new layout rule inside `@media screen and (min-width: …)`, and keep one DOM order: skip link, help, navigation, screen.
- **Do** keep print clean: `.no-print` for controls, white and black palette, no card chrome, no grain.

### Don't:
- **Don't** use a mood, quadrant or glow colour for chrome, decoration or a brand accent, and don't put text on `glow`.
- **Don't** put translucency, blur, a gradient or the grain behind the tab bar, the rail or any text that must stay readable.
- **Don't** use Young Serif for buttons, labels, chips or table cells, and don't give it a weight other than 400.
- **Don't** use fluid type (`clamp()` or viewport units) or sizes below 12px.
- **Don't** add a keyframe beyond `drop`, `fade`, `rise`, `sheet-in` and `weave` without updating the reduced-motion block and its test. Don't loop any animation.
- **Don't** write guilt or shame copy: no "you missed", no broken-streak warnings, no scolding, no red for a gap. A goal is said as days to go ("3 hari lagi menuju 7 hari"), never as days lost.
- **Don't** draw a missed day as a hole, a cross or an empty slot, and don't show a number that can go down as the main measure of progress after a break.
- **Don't** require anything but a mood to save a check-in, and don't put a new step, prompt or reward in front of the Save button.
- **Don't** use system emoji as mood faces; use MoodMark.
- **Don't** convey state by colour alone, and don't use `confirm()` or `prompt()`.
- **Don't** introduce a new radius, shadow or accent colour outside the ladders above without recording it here.
- **Don't** silence a detector finding with a detector-disable comment, a config ignore or a rule in this file; change the design instead.
