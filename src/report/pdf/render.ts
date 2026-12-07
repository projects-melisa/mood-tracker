// Draws a ReportModel onto A4 pages (D32). No DOM, no window, no network: fonts come in as bytes.
import { STRINGS, tpl } from "../../i18n";
import { MOODS } from "../../moods";
import { dateLong, dayLabel, keyDate, monthShort, num1, pct, signed1, timeOf } from "../fmt";
import { DAILY_CHART_MAX_DAYS, type DayRow, type ReportModel, type Stretch } from "../model";
import { Surface, type Fonts } from "./draw";
import { loadFont, type Font } from "./font";
import { baseline, C, CONTENT_W, cellLines, drawRow, Flow, LEFT, RIGHT, rowHeight, table, type Col } from "./layout";
import { FontUse, PAGE, writePdf } from "./writer";

export type ReportFonts = { regular: Uint8Array; bold: Uint8Array; serif: Uint8Array };
export type Rendered = { bytes: Uint8Array; pages: number; text: string[] };

const t = STRINGS, p = STRINGS.pdf;
/** The light-theme mood dyes (DESIGN.md), used only as dot fills with a black edge and as legend swatches beside words. */
const DYES = ["#8466b8", "#4f7fc6", "#aca393", "#4f9f6c", "#e6a52a"];
const dye = (v: number) => DYES[Math.min(5, Math.max(1, Math.round(v))) - 1];
const moodWord = (v: number) => t[MOODS[Math.min(5, Math.max(1, Math.round(v))) - 1].key as "okay"];
const energyWord = (v: number) => (v < 1.5 ? t.energyLow : v < 2.5 ? t.energyMid : t.energyHigh);
const NONE = p.notEnough;

const cache = new WeakMap<Uint8Array, Promise<Font>>();
const font = (b: Uint8Array) => { let f = cache.get(b); if (!f) { f = loadFont(b); cache.set(b, f); } return f; };

export async function renderReport(model: ReportModel, fonts: ReportFonts, opts: { compress?: boolean } = {}): Promise<Rendered> {
  const [regular, bold, serif] = await Promise.all([font(fonts.regular), font(fonts.bold), font(fonts.serif)]);
  const used: Fonts = {
    regular: new FontUse(regular, "AtkinsonHyperlegibleNext-Regular"),
    bold: new FontUse(bold, "AtkinsonHyperlegibleNext-Bold"),
    serif: new FontUse(serif, "YoungSerif-Regular", true),
  };
  const s = new Surface(used);
  const f = new Flow(s);

  header(f, model);
  about(f);
  figures(f, model);
  if (model.daysInPeriod <= DAILY_CHART_MAX_DAYS) { moodChart(f, model); energyChart(f, model); }
  else { monthlyMood(f, model); monthlyEnergy(f, model); }
  quadrants(f, model);
  emotions(f, model);
  activities(f, model);
  patterns(f, model);
  stretches(f, model);
  dailyLog(f, model);
  if (s.dropped) { f.y += 8; f.para(p.glyphsDropped, { size: 9, lead: 12, color: C.soft }); }

  // Footers, now that the page count is known.
  const total = s.pages.length;
  const left = tpl(p.footerLeft, { from: dateLong(model.from), to: dateLong(model.to) });
  for (let i = 0; i < total; i++) {
    s.current = i;
    const y = PAGE.h - 28;
    s.line(LEFT, y - 12, RIGHT, y - 12, { width: 0.5, color: C.rule });
    s.text("regular", 9, LEFT, y, left, C.soft);
    s.text("regular", 9, RIGHT, y, tpl(p.footerRight, { i: i + 1, n: total }), C.soft, "right");
  }

  const bytes = await writePdf(s.pages.map((pg) => pg.ops.join("\n")), { F1: used.regular, F2: used.bold, F3: used.serif },
    { compress: opts.compress, title: p.title, createdAt: model.generatedAt });
  return { bytes, pages: total, text: s.pages.flatMap((pg) => pg.text) };
}

function header(f: Flow, m: ReportModel) {
  const s = f.s;
  s.text("serif", 22, LEFT, baseline(f.y, 22, 26), p.title, C.title);
  f.y += 26;
  s.text("regular", 10, LEFT, baseline(f.y, 10, 14), p.subtitle, C.soft);
  f.y += 14 + 12;

  const when = new Date(m.generatedAt);
  const zone = new Intl.DateTimeFormat("id-ID", { timeZone: m.timeZone, timeZoneName: "short" }).formatToParts(when).find((x) => x.type === "timeZoneName")?.value;
  const generatedDate = when.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: m.timeZone });
  const about: [string, string][] = [
    [p.period, tpl(p.periodValue, { from: dateLong(m.from), to: dateLong(m.to), n: m.daysInPeriod })],
    [p.generated, tpl(p.generatedValue, { date: generatedDate, time: timeOf(m.generatedAt, m.timeZone) })],
    [p.timeZone, zone && zone !== m.timeZone ? `${m.timeZone} (${zone})` : m.timeZone],
  ];
  const names: [string, string][] = [];
  if (m.personName) names.push([p.name, m.personName]);
  if (m.forName) names.push([p.for, m.forName]);

  const column = (rows: [string, string][], x: number, w: number, labelW: number) => {
    let y = f.y;
    for (const [label, value] of rows) {
      s.text("bold", 10, x, baseline(y, 10, 14), label);
      for (const line of s.wrap("regular", 10, w - labelW, value)) { s.text("regular", 10, x + labelW, baseline(y, 10, 14), line); y += 14; }
    }
    return y;
  };
  const end = names.length
    ? Math.max(column(names, LEFT, 230, 48), column(about, LEFT + 250, CONTENT_W - 250, 70))
    : column(about, LEFT, CONTENT_W, 70);
  f.y = end + 14;
}

function about(f: Flow) {
  const s = f.s, pad = 10, w = CONTENT_W - 2 * pad;
  const a = s.wrap("regular", 10, w, p.about), b = s.wrap("regular", 10, w, p.scale);
  const h = pad + 14 + 2 + a.length * 14 + 6 + b.length * 14 + pad - 2;
  f.need(h);
  const top = f.y;
  s.rect(LEFT, top, CONTENT_W, h, { stroke: C.ink, width: 0.6 });
  let y = top + pad - 2;
  s.text("bold", 10, LEFT + pad, baseline(y, 10, 14), p.aboutTitle); y += 16;
  for (const l of a) { s.text("regular", 10, LEFT + pad, baseline(y, 10, 14), l); y += 14; }
  y += 6;
  for (const l of b) { s.text("regular", 10, LEFT + pad, baseline(y, 10, 14), l); y += 14; }
  f.y = top + h + 4;
}

type Fig = { label: string; value: string; notes: string[] };

function figures(f: Flow, m: ReportModel) {
  const g = m.figures, s = f.s;
  const fig: Fig[] = [
    { label: p.fCheckins, value: String(g.checkins), notes: [] },
    { label: p.fDays, value: tpl(p.fDaysValue, { d: g.daysLogged, n: m.daysInPeriod }), notes: [`${pct(g.daysLogged, m.daysInPeriod)}%`] },
    { label: p.fMean, value: m.empty ? NONE : tpl(p.fMeanValue, { m: num1(g.moodMean) }), notes: m.empty ? [] : [moodWord(g.moodMean)] },
    { label: p.fSpread, value: g.spreadSd === null ? NONE : num1(g.spreadSd), notes: [p.fSpreadNote] },
    { label: p.fChange, value: g.meanChange === null ? NONE : tpl(p.fChangeValue, { v: num1(g.meanChange) }), notes: [tpl(p.fChangeNote, { k: g.changePairs })] },
    { label: p.fRange, value: g.moodMin === null ? NONE : `${g.moodMin} – ${g.moodMax}`, notes: [] },
    { label: p.fEnergy, value: g.energyMean === null ? NONE : energyWord(g.energyMean), notes: g.energyMean === null ? [] : [tpl(p.fEnergyNote, { m: num1(g.energyMean), k: g.energyCount })] },
    {
      label: p.fLow, value: tpl(p.fDaysCount, { n: g.lowDays }),
      notes: [tpl(p.fShareOfLogged, { p: pct(g.lowDays, g.daysLogged) }), tpl(p.fHighNote, { n: g.highDays, p: pct(g.highDays, g.daysLogged) })],
    },
  ];
  const cw = CONTENT_W / 4, inner = cw - 14;
  const laid = fig.map((x) => ({ label: s.wrap("bold", 9, inner, x.label), value: s.wrap("serif", 16, inner, x.value), notes: x.notes.flatMap((n) => s.wrap("regular", 9, inner, n)) }));
  const cellH = (c: (typeof laid)[number]) => 6 + c.label.length * 12 + 4 + c.value.length * 19 + c.notes.length * 12 + 6;
  const rows = [laid.slice(0, 4), laid.slice(4)];
  const hs = rows.map((r) => Math.max(...r.map(cellH)));
  f.heading(p.figuresTitle, hs[0]);
  rows.forEach((r, ri) => {
    f.need(hs[ri]);
    const top = f.y;
    r.forEach((c, i) => {
      const x = LEFT + i * cw + (i ? 7 : 0);
      let y = top + 6;
      for (const l of c.label) { s.text("bold", 9, x, baseline(y, 9, 12), l); y += 12; }
      y += 4;
      for (const l of c.value) { s.text("serif", 16, x, baseline(y, 16, 19), l); y += 19; }
      for (const l of c.notes) { s.text("regular", 9, x, baseline(y, 9, 12), l, C.soft); y += 12; }
      if (i) s.line(LEFT + i * cw, top + 4, LEFT + i * cw, top + hs[ri] - 4, { width: 0.4, color: C.hair });
    });
    s.line(LEFT, top + hs[ri], RIGHT, top + hs[ri], { width: 0.4, color: C.hair });
    f.y += hs[ri];
  });
}

// ---- Charts --------------------------------------------------------------------------------------------------------

const LABEL_COL = 86;

/** Day labels under a daily axis: every day up to 14 days, else Mondays (and the first day); labels never overlap. */
function xLabels(f: Flow, days: DayRow[], cx: (i: number) => number, y: number) {
  const s = f.s, n = days.length;
  let lastRight = -Infinity;
  days.forEach((d, i) => {
    const date = keyDate(d.key);
    if (n > 14 && date.getDay() !== 1 && i !== 0) return;
    const label = n <= 14 ? dayLabel(d.key).replace(/ \S+$/, "") : n <= 35 ? dayLabel(d.key) : dayLabel(d.key).replace(/^\S+ /, "");
    const w = s.width("regular", 9, label), x = Math.max(cx(i) - w / 2, LEFT + LABEL_COL);
    if (x < lastRight + 6) return;
    s.line(cx(i), y - 6, cx(i), y - 3, { width: 0.6 });
    s.text("regular", 9, x, y + 7, label, C.soft);
    lastRight = x + w;
  });
}

function coverage(f: Flow, days: (DayRow | null)[], cx: (i: number) => number, slot: number, y: number, label: string) {
  const s = f.s, side = Math.min(slot * 0.7, 6);
  s.text("regular", 9, LEFT, y + side / 2 + 3, label, C.soft);
  days.forEach((d, i) => {
    if (!d) return;
    if (d.n > 0) s.rect(cx(i) - side / 2, y, side, side, { fill: C.ink });
    else s.rect(cx(i) - side / 2 + 0.25, y + 0.25, side - 0.5, side - 0.5, { stroke: C.join, width: 0.5 });
  });
}

/** The daily marks: joins between consecutive logged days (never across a missing day), min-max lines, then dots. */
function moodMarks(f: Flow, days: (DayRow | null)[], cx: (i: number) => number, ly: (v: number) => number, r: number) {
  const s = f.s;
  let run: [number, number][] = [];
  days.forEach((d, i) => {
    if (d && d.mean !== null) run.push([cx(i), ly(d.mean)]);
    else { s.path(run, { width: 0.5, color: C.join }); run = []; }
  });
  s.path(run, { width: 0.5, color: C.join });
  days.forEach((d, i) => { if (d && d.min !== null && d.max !== null && d.max > d.min) s.line(cx(i), ly(d.min), cx(i), ly(d.max), { width: 1 }); });
  days.forEach((d, i) => { if (d && d.mean !== null) s.circle(cx(i), ly(d.mean), r, { fill: dye(d.mean), stroke: C.ink, width: 0.6 }); });
}

function grid(f: Flow, px: number, top: number, h: number, levels: number[], ly: (v: number) => number) {
  const s = f.s;
  for (const v of levels) s.line(px, ly(v), RIGHT, ly(v), { width: 0.4, color: C.hair });
  s.line(px, top, px, top + h, { width: 0.6 });
  s.line(px, top + h, RIGHT, top + h, { width: 0.6 });
}

function moodChart(f: Flow, m: ReportModel) {
  const s = f.s, PLOT = 150;
  const note = s.wrap("regular", 9, CONTENT_W, p.moodChartNote);
  const block = PLOT + 18 + 16 + note.length * 12 + 4;
  f.heading(p.moodChartTitle, block);
  const top = f.y, px = LEFT + LABEL_COL, pw = RIGHT - px, n = m.days.length;
  const slot = pw / n, cx = (i: number) => px + slot * (i + 0.5);
  const ly = (v: number) => top + 8 + (5 - v) * ((PLOT - 16) / 4);
  grid(f, px, top, PLOT, [1, 2, 3, 4, 5], ly);
  for (let v = 1; v <= 5; v++) {
    s.rect(LEFT, ly(v) - 3.5, 7, 7, { fill: DYES[v - 1], stroke: C.ink, width: 0.5 });
    s.text("regular", 9, LEFT + 11, ly(v) + 3, t[MOODS[v - 1].key as "okay"]);
    s.text("regular", 9, px - 6, ly(v) + 3, String(v), C.ink, "right");
  }
  moodMarks(f, m.days, cx, ly, Math.min(3, slot * 0.35));
  xLabels(f, m.days, cx, top + PLOT + 6);
  coverage(f, m.days, cx, slot, top + PLOT + 20, p.coverage);
  f.y = top + PLOT + 34;
  for (const l of note) { s.text("regular", 9, LEFT, baseline(f.y, 9, 12), l, C.soft); f.y += 12; }
}

function energyChart(f: Flow, m: ReportModel) {
  const s = f.s, PLOT = 60;
  const note = s.wrap("regular", 9, CONTENT_W, p.energyChartNote);
  f.heading(p.energyChartTitle, PLOT + 20 + note.length * 12);
  const top = f.y, px = LEFT + LABEL_COL, pw = RIGHT - px, n = m.days.length;
  const slot = pw / n, cx = (i: number) => px + slot * (i + 0.5);
  const ly = (v: number) => top + 8 + (3 - v) * ((PLOT - 16) / 2);
  grid(f, px, top, PLOT, [1, 2, 3], ly);
  [t.energyLow, t.energyMid, t.energyHigh].forEach((w, i) => s.text("regular", 9, LEFT, ly(i + 1) + 3, w));
  const r = Math.min(3, slot * 0.35);
  m.days.forEach((d, i) => { if (d.energyMean !== null) s.circle(cx(i), ly(d.energyMean), r, { fill: C.bar, stroke: C.ink, width: 0.6 }); });
  xLabels(f, m.days, cx, top + PLOT + 6);
  f.y = top + PLOT + 20;
  for (const l of note) { s.text("regular", 9, LEFT, baseline(f.y, 9, 12), l, C.soft); f.y += 12; }
}

/** Over 92 days: one small panel per calendar month, 31 slots each so days line up across months. */
function monthlyMood(f: Flow, m: ReportModel) {
  const s = f.s, PLOT = 70, PANEL = PLOT + 16 + 12 + 10;
  const legend = () => {
    let x = LEFT;
    for (let v = 1; v <= 5; v++) {
      const label = `${v} ${t[MOODS[v - 1].key as "okay"]}`;
      s.rect(x, f.y + 3.5, 7, 7, { fill: DYES[v - 1], stroke: C.ink, width: 0.5 });
      s.text("regular", 9, x + 11, f.y + 10, label);
      x += 11 + s.width("regular", 9, label) + 16;
    }
    f.y += 20;
  };
  f.heading(p.moodChartTitle, 20 + PANEL);
  legend();
  const months = new Map<string, DayRow[]>();
  for (const d of m.days) months.set(d.key.slice(0, 7), [...(months.get(d.key.slice(0, 7)) ?? []), d]);
  const prev = f.onPage;
  f.onPage = legend;
  const px = LEFT + LABEL_COL, slot = (RIGHT - px) / 31, cx = (i: number) => px + slot * (i + 0.5);
  for (const [mk, rows] of months) {
    f.need(PANEL);
    const top = f.y;
    const ly = (v: number) => top + 6 + (5 - v) * ((PLOT - 12) / 4);
    const slots: (DayRow | null)[] = Array.from({ length: 31 }, () => null);
    for (const d of rows) slots[Number(d.key.slice(8)) - 1] = d;
    grid(f, px, top, PLOT, [1, 2, 3, 4, 5], ly);
    const md = keyDate(`${mk}-01`);
    s.text("bold", 9, LEFT, top + 9, `${monthShort(md)} ${md.getFullYear()}`);
    for (let v = 1; v <= 5; v++) s.text("regular", 9, px - 6, ly(v) + 3, String(v), C.ink, "right");
    moodMarks(f, slots, cx, ly, Math.min(3, slot * 0.35));
    for (const day of [1, 8, 15, 22, 29]) {
      s.line(cx(day - 1), top + PLOT, cx(day - 1), top + PLOT + 3, { width: 0.6 });
      s.text("regular", 9, cx(day - 1), top + PLOT + 13, String(day), C.soft, "center");
    }
    coverage(f, slots, cx, slot, top + PLOT + 18, p.coverage);
    f.y = top + PANEL;
  }
  f.onPage = prev;
  f.para(p.moodChartNote, { size: 9, lead: 12, color: C.soft });
}

function monthlyEnergy(f: Flow, m: ReportModel) {
  const rows = (m.monthlyEnergy ?? []).map((x) => [x.month, x.mean === null ? NONE : `${energyWord(x.mean)} (${num1(x.mean)} dari 3)`, String(x.n)]);
  f.heading(p.energyChartTitle, 40);
  table(f, [{ w: 160 }, { w: 200, align: "right" }, { w: CONTENT_W - 360, align: "right" }], [p.energyMonthly, p.energyMonthlyMean, p.energyMonthlyCount], rows);
}

// ---- Feelings, activities, patterns --------------------------------------------------------------------------------

function quadrants(f: Flow, m: ReportModel) {
  const s = f.s, order = ["yellow", "green", "red", "blue"] as const;
  const total = order.reduce((a, q) => a + m.quadrants[q], 0);
  f.heading(p.quadTitle, 4 * 18 + 14);
  const barX = LEFT + 196, barW = 220;
  for (const q of order) {
    const n = m.quadrants[q], y = f.y;
    s.text("regular", 10, LEFT, baseline(y, 10, 18), t.quad[q]);
    s.rect(barX, y + 4.5, barW, 9, { stroke: C.hair, width: 0.4 });
    if (n > 0) s.rect(barX, y + 4.5, (barW * n) / total, 9, { fill: C.bar, stroke: C.ink, width: 0.6 });
    s.text("regular", 10, RIGHT, baseline(y, 10, 18), tpl(p.quadValue, { n, p: pct(n, total) }), C.ink, "right");
    f.y += 18;
  }
  f.y += 2;
  f.para(p.quadNote, { size: 9, lead: 12, color: C.soft });
}

function emotions(f: Flow, m: ReportModel) {
  const s = f.s;
  if (!m.emotions.length) { f.heading(p.emotionsTitle, 14); f.para(p.emotionsNone); return; }
  const perCol = Math.ceil(m.emotions.length / 2), rows = Math.min(5, perCol), colW = (CONTENT_W - 24) / 2;
  f.heading(p.emotionsTitle, rows * 26);
  const top = f.y;
  m.emotions.forEach((e, i) => {
    const col = i < rows ? 0 : 1, row = col ? i - rows : i;
    const x = LEFT + col * (colW + 24), y = top + row * 26;
    s.text("regular", 10, x, baseline(y, 10, 14), `${i + 1}.`, C.soft);
    s.text("bold", 10, x + 18, baseline(y, 10, 14), e.word);
    s.text("regular", 10, x + colW, baseline(y, 10, 14), `${e.n}×`, C.ink, "right");
    if (e.quadrant) s.text("regular", 9, x + 18, baseline(y + 12, 9, 12), t.quad[e.quadrant], C.soft);
  });
  f.y = top + rows * 26;
}

function activities(f: Flow, m: ReportModel) {
  if (!m.activities.length) { f.heading(p.tagsTitle, 14); f.para(p.tagsNone); return; }
  f.heading(p.tagsTitle, 40);
  const cols: Col[] = [{ w: 200 }, { w: 70, align: "right" }, { w: 130, align: "right" }, { w: CONTENT_W - 400, align: "right" }];
  table(f, cols, p.tagsCols, m.activities.map((a) => [a.label, String(a.n), `${num1(a.moodMean)} · ${moodWord(a.moodMean)}`, a.delta === null ? NONE : signed1(a.delta)]));
  f.y += 4;
  f.para(p.tagsNote, { size: 9, lead: 12, color: C.soft });
}

function patterns(f: Flow, m: ReportModel) {
  const s = f.s, gap = 18, half = (CONTENT_W - gap) / 2;
  const mean = (x: { mean: number | null }) => (x.mean === null ? NONE : `${num1(x.mean)} · ${moodWord(x.mean)}`);
  const sides = [
    { title: p.weekdayTitle, cols: [{ w: 70 }, { w: 105, align: "right" }, { w: half - 175, align: "right" }] as Col[], head: [p.patternDay, ...p.patternCols], rows: m.weekdays.map((d) => [d.label, mean(d), String(d.n)]) },
    { title: p.timeTitle, cols: [{ w: 118 }, { w: 80, align: "right" }, { w: half - 198, align: "right" }] as Col[], head: [p.patternTime, ...p.patternCols], rows: m.timesOfDay.map((d) => [d.label, mean(d), String(d.n)]) },
  ].map((x) => ({ ...x, head: cellLines(s, x.cols, x.head, "bold"), rows: x.rows.map((r) => cellLines(s, x.cols, r)) }));
  const heights = sides.map((x) => rowHeight(x.head) + x.rows.reduce((a, r) => a + rowHeight(r), 0));
  f.section(Math.max(...heights)); // two headings side by side, each over its own table
  const top = f.y;
  let end = top;
  sides.forEach((x, i) => {
    const left = LEFT + i * (half + gap);
    f.y = top;
    f.headingAt(x.title, left, half, f.y);
    f.y += 22;
    drawRow(f, x.cols, x.head, { x: left, font: "bold", rule: "head" });
    for (const r of x.rows) drawRow(f, x.cols, r, { x: left });
    end = Math.max(end, f.y);
  });
  f.y = end;
}

function stretchText(x: Stretch): string {
  switch (x.kind) {
    case "low": return tpl(p.stretchLow, { from: dateLong(x.from), to: dateLong(x.to), n: x.days });
    case "high": return tpl(p.stretchHigh, { from: dateLong(x.from), to: dateLong(x.to), n: x.days });
    case "gap": return tpl(p.stretchGap, { from: dateLong(x.from), to: dateLong(x.to), n: x.days });
    case "swing": return tpl(p.stretchSwing, { a: dateLong(x.a), b: dateLong(x.b), d: num1(Math.abs(x.delta)), x: num1(x.from), y: num1(x.to) });
    case "wide": return tpl(p.stretchWide, { date: dateLong(x.day), min: x.min, max: x.max });
  }
}

export const STRETCH_CAP = 20;

function stretches(f: Flow, m: ReportModel) {
  const s = f.s;
  const rules = s.wrap("regular", 9, CONTENT_W, p.stretchRules);
  f.heading(p.stretchTitle, rules.length * 12 + 18);
  f.para(p.stretchRules, { size: 9, lead: 12, color: C.soft });
  f.y += 4;
  if (!m.stretches.length) { f.para(p.stretchNone); return; }
  for (const x of m.stretches.slice(0, STRETCH_CAP)) {
    const lines = s.wrap("regular", 10, CONTENT_W - 12, stretchText(x));
    f.need(lines.length * 14);
    s.text("regular", 10, LEFT, baseline(f.y, 10, 14), "•");
    for (const l of lines) { s.text("regular", 10, LEFT + 12, baseline(f.y, 10, 14), l); f.y += 14; }
  }
  if (m.stretches.length > STRETCH_CAP) f.para(tpl(p.stretchMore, { n: m.stretches.length - STRETCH_CAP }), { color: C.soft });
}

// ---- Daily log -----------------------------------------------------------------------------------------------------

const LOG_COLS: Col[] = [{ w: 66 }, { w: 56, align: "right", gap: 6 }, { w: 82 }, { w: 44 }, { w: 46 }, { w: 106 }, { w: CONTENT_W - 400 }];

function dailyLog(f: Flow, m: ReportModel) {
  const s = f.s;
  const withYear = m.from.slice(0, 4) !== m.to.slice(0, 4);
  const label = (k: string) => dayLabel(k, withYear);
  const head = cellLines(s, LOG_COLS, p.logCols, "bold");
  const drawHead = () => drawRow(f, LOG_COLS, head, { font: "bold", rule: "head" });
  const spanCols = (withDate: boolean): Col[] => (withDate ? [LOG_COLS[0], { w: CONTENT_W - LOG_COLS[0].w }] : [{ w: CONTENT_W }]);

  // Rows: a logged day, one empty day, or a run of 2 or more empty days collapsed into one line.
  type Row = { cols: Col[]; cells: string[]; soft?: boolean; notes: DayRow["notes"] };
  const rows: Row[] = [];
  for (let i = 0; i < m.days.length; i++) {
    const d = m.days[i];
    if (d.n === 0) {
      let j = i;
      while (j + 1 < m.days.length && m.days[j + 1].n === 0) j++;
      if (j > i) rows.push({ cols: spanCols(false), cells: [tpl(p.logEmptyRun, { from: label(d.key), to: label(m.days[j].key), n: j - i + 1 })], soft: true, notes: [] });
      else rows.push({ cols: spanCols(true), cells: [label(d.key), p.logEmpty], soft: true, notes: [] });
      i = j;
      continue;
    }
    rows.push({
      cols: LOG_COLS, notes: d.notes,
      cells: [
        label(d.key), String(d.n), `${num1(d.mean!)} ${moodWord(d.mean!)}`,
        d.min === d.max ? String(d.min) : `${d.min}–${d.max}`,
        d.energyMean === null ? NONE : energyWord(d.energyMean),
        d.emotions.join(", ") || NONE, d.tags.join(", ") || NONE,
      ],
    });
  }

  f.heading(p.logTitle, rowHeight(head) + (rows[0] ? rowHeight(cellLines(s, rows[0].cols, rows[0].cells)) : 0));
  drawHead();
  const prev = f.onPage;
  f.onPage = drawHead;
  const NOTE_X = LEFT + 14, NOTE_W = CONTENT_W - 20;
  for (const r of rows) {
    const lines = cellLines(s, r.cols, r.cells);
    const notes = r.notes.map((n) => ({ time: timeOf(n.ts), lines: s.wrap("regular", 9, NOTE_W, `${tpl(p.logNote, { time: timeOf(n.ts) })}: ${n.text}`) }));
    f.need(rowHeight(lines) + (notes.length ? 12 + 6 : 0)); // a day keeps at least the first line of its first note
    drawRow(f, r.cols, lines, { color: r.soft ? C.soft : C.ink, rule: notes.length ? "none" : "row" });
    for (const note of notes) {
      const h = note.lines.length * 12;
      const splittable = h > (f.bottom - 48) / 2;
      if (!splittable) f.need(h + 4);
      let start = f.y;
      for (const l of note.lines) {
        if (f.y + 12 > f.bottom) {
          s.line(NOTE_X - 6, start, NOTE_X - 6, f.y, { width: 0.6, color: C.soft });
          f.newPage();
          start = f.y;
          s.text("regular", 9, NOTE_X, baseline(f.y, 9, 12), tpl(p.logNoteMore, { time: note.time }), C.soft);
          f.y += 12;
        }
        s.text("regular", 9, NOTE_X, baseline(f.y, 9, 12), l, C.soft);
        f.y += 12;
      }
      s.line(NOTE_X - 6, start + 1, NOTE_X - 6, f.y - 1, { width: 0.6, color: C.soft });
      f.y += 4;
    }
    if (notes.length) { f.y += 2; s.line(LEFT, f.y, RIGHT, f.y, { width: 0.4, color: C.hair }); }
  }
  f.onPage = prev;
}
