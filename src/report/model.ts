// The PDF report as data (D32): pure, no DOM, no storage. Built from the same helpers as the screen so both agree.
import { STRINGS, word } from "../i18n";
import { dayKey, type Entry } from "../lib/db";
import { quadrantOf, type Quadrant, type Tag } from "../moods";
import { byDay, emotionCounts, summarize, tagImpact } from "../stats";
import { keyDate, monthShort, weekdayShort } from "./fmt";

export type ReportInput = {
  entries: Entry[];          // all entries; the model keeps those in the range
  from: string; to: string;  // day keys, both included
  tags: Tag[];               // prefs.tags, for labels
  withNotes: boolean;
  personName?: string;
  forName?: string;
  now: number;
  timeZone: string;
};

export type DayRow = {
  key: string;
  n: number;
  mean: number | null; min: number | null; max: number | null;
  energyMean: number | null;
  emotions: string[];
  tags: string[];
  notes: { ts: number; text: string }[];
};

export type Stretch =
  | { kind: "low" | "high"; from: string; to: string; days: number }
  | { kind: "swing"; a: string; b: string; from: number; to: number; delta: number }
  | { kind: "wide"; day: string; min: number; max: number }
  | { kind: "gap"; from: string; to: string; days: number };

export type Figures = {
  checkins: number; daysLogged: number;
  moodMean: number;                    // NaN when there are no check-ins
  spreadSd: number | null;             // fewer than 3 logged days -> null
  meanChange: number | null; changePairs: number; // fewer than 3 pairs -> null
  moodMin: number | null; moodMax: number | null;
  energyMean: number | null; energyCount: number;
  lowDays: number; highDays: number;   // daily mean of 2 or lower, 4 or higher
};

export type ReportModel = {
  from: string; to: string; daysInPeriod: number;
  generatedAt: number; timeZone: string;
  personName?: string; forName?: string;
  withNotes: boolean;
  empty: boolean;
  figures: Figures;
  days: DayRow[];
  quadrants: Record<Quadrant, number>;
  emotions: { word: string; key: string; n: number; quadrant: Quadrant | undefined }[];
  activities: { id: string; label: string; n: number; moodMean: number; delta: number | null }[];
  weekdays: { label: string; mean: number | null; n: number }[];
  timesOfDay: { label: string; mean: number | null; n: number }[];
  stretches: Stretch[];
  monthlyEnergy?: { month: string; mean: number | null; n: number }[];
};

export { REPORT_MAX_DAYS } from "./limits";
/** Over this many days the mood chart is drawn one panel per month and energy becomes a monthly table. */
export const DAILY_CHART_MAX_DAYS = 92;
export const RULES = { lowMax: 2, highMin: 4, runMin: 3, swingMin: 2, wideMin: 3, gapMin: 3 } as const;
export const TOP_EMOTIONS = 10;
export const TOP_ACTIVITIES = 12;

const EPS = 1e-9;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const meanOrNull = (xs: number[]) => (xs.length ? mean(xs) : null);
const byText = (a: string, b: string) => a.localeCompare(b, "id");

/** Every day key from `from` to `to`, walking local noons so a 23 or 25 hour day neither repeats nor skips. */
export function dayKeys(from: string, to: string): string[] {
  const out: string[] = [];
  if (!from || !to || from > to) return out;
  const d = keyDate(from);
  for (let k = dayKey(d); k <= to; k = dayKey(d)) {
    out.push(k);
    d.setDate(d.getDate() + 1);
    d.setHours(12, 0, 0, 0);
  }
  return out;
}

/** Index of the time-of-day bucket: 00.00–04.59, 05.00–10.59, 11.00–14.59, 15.00–17.59, 18.00–23.59. */
export const timeBucket = (ts: number) => { const h = new Date(ts).getHours(); return h < 5 ? 0 : h < 11 ? 1 : h < 15 ? 2 : h < 18 ? 3 : 4; };

/** Words ranked by how often they occur, ties alphabetical. */
function ranked(words: string[]): string[] {
  const c = new Map<string, number>();
  for (const w of words) c.set(w, (c.get(w) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1] || byText(a[0], b[0])).map(([w]) => w);
}

const clean = (s: string | undefined) => { const v = s?.trim(); return v ? v : undefined; };

export function buildReport(input: ReportInput): ReportModel {
  const { from, to, withNotes } = input;
  const keys = dayKeys(from, to);
  const sum = summarize(input.entries, from, to);
  const entries = [...sum.entries].sort((a, b) => a.ts - b.ts);
  const daily = byDay(entries);
  const tagLabel = (id: string) => { const tg = input.tags.find((x) => x.id === id); return tg ? word(tg.label) : id; };

  const perDay = new Map<string, Entry[]>();
  for (const e of entries) { const k = dayKey(e.ts); perDay.set(k, [...(perDay.get(k) ?? []), e]); }

  const days: DayRow[] = keys.map((key) => {
    const es = perDay.get(key) ?? [];
    const moods = es.map((e) => e.mood);
    const energies = es.flatMap((e) => (e.energy == null ? [] : [e.energy]));
    return {
      key, n: es.length,
      mean: daily.get(key)?.avg ?? null,
      min: moods.length ? Math.min(...moods) : null, max: moods.length ? Math.max(...moods) : null,
      energyMean: meanOrNull(energies),
      emotions: ranked(es.flatMap((e) => e.emotions)).map(word),
      tags: ranked(es.flatMap((e) => e.tags)).map(tagLabel),
      notes: withNotes ? es.filter((e) => e.note.trim() !== "").map((e) => ({ ts: e.ts, text: e.note.trim() })) : [],
    };
  });

  // Figures.
  const logged = days.filter((d) => d.mean !== null);
  const means = logged.map((d) => d.mean!);
  const m = mean(means);
  const spreadSd = means.length >= 3 ? Math.sqrt(means.reduce((a, x) => a + (x - m) ** 2, 0) / (means.length - 1)) : null;
  const changes: number[] = [];
  for (let i = 1; i < days.length; i++) if (days[i].mean !== null && days[i - 1].mean !== null) changes.push(Math.abs(days[i].mean! - days[i - 1].mean!));
  const energies = entries.flatMap((e) => (e.energy == null ? [] : [e.energy]));
  const moods = entries.map((e) => e.mood);
  const figures: Figures = {
    checkins: entries.length, daysLogged: logged.length,
    moodMean: sum.average,
    spreadSd,
    meanChange: changes.length >= 3 ? mean(changes) : null, changePairs: changes.length,
    moodMin: moods.length ? Math.min(...moods) : null, moodMax: moods.length ? Math.max(...moods) : null,
    energyMean: meanOrNull(energies), energyCount: energies.length,
    lowDays: means.filter((x) => x <= RULES.lowMax + EPS).length,
    highDays: means.filter((x) => x >= RULES.highMin - EPS).length,
  };

  // Feelings: the quadrant counts are emotionCounts()'s, the same numbers the screen shows.
  const emoCount = new Map<string, number>();
  for (const e of entries) for (const em of e.emotions) emoCount.set(em, (emoCount.get(em) ?? 0) + 1);
  const emotions = [...emoCount]
    .map(([key, n]) => ({ key, word: word(key), n, quadrant: quadrantOf(key) }))
    .sort((a, b) => b.n - a.n || byText(a.word, b.word))
    .slice(0, TOP_EMOTIONS);

  // Activities: how often, the mean mood of those check-ins, and tagImpact()'s difference between days with and without.
  const impact = new Map(tagImpact(entries).map((x) => [x.tag, x.delta]));
  const tagMoods = new Map<string, number[]>();
  for (const e of entries) for (const id of e.tags) tagMoods.set(id, [...(tagMoods.get(id) ?? []), e.mood]);
  const activities = [...tagMoods]
    .map(([id, ms]) => ({ id, label: tagLabel(id), n: ms.length, moodMean: mean(ms), delta: impact.get(id) ?? null }))
    .sort((a, b) => b.n - a.n || byText(a.label, b.label))
    .slice(0, TOP_ACTIVITIES);

  // Weekdays Monday first, and five times of day, on local time.
  const wd: number[][] = [[], [], [], [], [], [], []];
  const tod: number[][] = [[], [], [], [], []];
  for (const e of entries) { wd[(new Date(e.ts).getDay() + 6) % 7].push(e.mood); tod[timeBucket(e.ts)].push(e.mood); }
  const weekdays = wd.map((ms, i) => ({ label: weekdayShort(new Date(2026, 10, 2 + i, 12)), mean: meanOrNull(ms), n: ms.length }));
  const timesOfDay = tod.map((ms, i) => ({ label: STRINGS.pdf.timeBuckets[i], mean: meanOrNull(ms), n: ms.length }));

  const out: ReportModel = {
    from, to, daysInPeriod: keys.length,
    generatedAt: input.now, timeZone: input.timeZone,
    personName: clean(input.personName), forName: clean(input.forName),
    withNotes, empty: entries.length === 0,
    figures, days, quadrants: emotionCounts(entries).quadrants, emotions, activities, weekdays, timesOfDay,
    stretches: findStretches(days),
  };
  if (keys.length > DAILY_CHART_MAX_DAYS) out.monthlyEnergy = monthlyEnergy(entries, keys);
  return out;
}

/** The fixed rules of "Rentang yang perlu dicatat", on calendar days. A day without a check-in breaks every run. */
export function findStretches(days: DayRow[]): Stretch[] {
  const out: (Stretch & { start: string; order: number })[] = [];
  const runs = (test: (d: DayRow) => boolean, min: number, emit: (a: DayRow, b: DayRow, n: number) => void) => {
    let start = -1;
    for (let i = 0; i <= days.length; i++) {
      const ok = i < days.length && test(days[i]);
      if (ok && start < 0) start = i;
      if (!ok && start >= 0) { if (i - start >= min) emit(days[start], days[i - 1], i - start); start = -1; }
    }
  };
  runs((d) => d.mean !== null && d.mean <= RULES.lowMax + EPS, RULES.runMin, (a, b, n) => out.push({ kind: "low", from: a.key, to: b.key, days: n, start: a.key, order: 0 }));
  runs((d) => d.mean !== null && d.mean >= RULES.highMin - EPS, RULES.runMin, (a, b, n) => out.push({ kind: "high", from: a.key, to: b.key, days: n, start: a.key, order: 1 }));
  runs((d) => d.n === 0, RULES.gapMin, (a, b, n) => out.push({ kind: "gap", from: a.key, to: b.key, days: n, start: a.key, order: 4 }));
  for (let i = 1; i < days.length; i++) {
    const a = days[i - 1], b = days[i];
    if (a.mean === null || b.mean === null) continue;
    const delta = b.mean - a.mean;
    if (Math.abs(delta) >= RULES.swingMin - EPS) out.push({ kind: "swing", a: a.key, b: b.key, from: a.mean, to: b.mean, delta, start: a.key, order: 2 });
  }
  for (const d of days) {
    if (d.min !== null && d.max !== null && d.max - d.min >= RULES.wideMin) out.push({ kind: "wide", day: d.key, min: d.min, max: d.max, start: d.key, order: 3 });
  }
  return out
    .sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : x.order - y.order))
    .map(({ start: _s, order: _o, ...s }) => s as Stretch);
}

function monthlyEnergy(entries: Entry[], keys: string[]) {
  const months = [...new Set(keys.map((k) => k.slice(0, 7)))];
  return months.map((mk) => {
    const es = entries.filter((e) => dayKey(e.ts).startsWith(mk)).flatMap((e) => (e.energy == null ? [] : [e.energy]));
    const d = keyDate(`${mk}-01`);
    return { month: `${monthShort(d)} ${d.getFullYear()}`, mean: meanOrNull(es), n: es.length };
  });
}
