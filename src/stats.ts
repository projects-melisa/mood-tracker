import { dayKey, type Entry } from "./lib/db";
import { quadrantOf, type Quadrant } from "./moods";

const DAY = 86_400_000;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

/** The local calendar day `n` days before `d`, anchored at noon so a 23 or 25 hour DST day can't skip or repeat. */
const daysBefore = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12);

/** Average mood per local day. */
export function byDay(entries: Entry[]) {
  const m = new Map<string, { sum: number; n: number; tags: Set<string> }>();
  for (const e of entries) {
    const k = dayKey(e.ts);
    const d = m.get(k) ?? { sum: 0, n: 0, tags: new Set<string>() };
    d.sum += e.mood; d.n++;
    e.tags.forEach((t) => d.tags.add(t));
    m.set(k, d);
  }
  return new Map([...m].map(([k, d]) => [k, { avg: d.sum / d.n, n: d.n, tags: d.tags }]));
}

export function stats(entries: Entry[]) {
  const days = byDay(entries);
  const now = Date.now();

  // Streak: consecutive days with a check-in, ending today (or yesterday, if today is still open).
  let streak = 0;
  let cursor = daysBefore(new Date(now), days.has(dayKey(now)) ? 0 : 1);
  while (days.has(dayKey(cursor))) { streak++; cursor = daysBefore(cursor, 1); }

  // Whole local days, today included: the same windows the printable summary uses, so both always agree.
  const lastN = (n: number) => {
    const { from, to } = lastDays(n, now);
    return entries.filter((e) => { const k = dayKey(e.ts); return k >= from && k <= to; }).map((e) => e.mood);
  };
  const avg7 = mean(lastN(7));
  const avg30 = mean(lastN(30));

  // A gentle nudge toward support: at least 5 check-ins on 4+ days in the last 14 days, averaging 2 or below.
  const recent = entries.filter((e) => e.ts > now - 14 * DAY);
  const recentDays = new Set(recent.map((e) => dayKey(e.ts))).size;
  const lowStretch = recent.length >= 5 && recentDays >= 4 && mean(recent.map((e) => e.mood)) <= 2;

  return { days, streak, avg7, avg30, lowStretch };
}

export function trend(entries: Entry[], n = 30) {
  const days = byDay(entries);
  const out: { key: string; date: Date; avg: number | null }[] = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const date = daysBefore(today, i);
    const k = dayKey(date);
    out.push({ key: k, date, avg: days.get(k)?.avg ?? null });
  }
  return out;
}

export function weekdays(entries: Entry[]) {
  const buckets: number[][] = [[], [], [], [], [], [], []];
  for (const e of entries) buckets[new Date(e.ts).getDay()].push(e.mood);
  return buckets.map((b) => ({ avg: mean(b), n: b.length }));
}

/**
 * For each tag: average daily mood on days with it vs days without it.
 * Only tags with at least `min` days on each side are reported.
 */
export function tagImpact(entries: Entry[], min = 3) {
  const days = [...byDay(entries).values()];
  const all = new Set(days.flatMap((d) => [...d.tags]));
  const out: { tag: string; delta: number; withAvg: number; withN: number }[] = [];
  for (const tag of all) {
    const w = days.filter((d) => d.tags.has(tag)).map((d) => d.avg);
    const wo = days.filter((d) => !d.tags.has(tag)).map((d) => d.avg);
    if (w.length >= min && wo.length >= min) out.push({ tag, delta: mean(w) - mean(wo), withAvg: mean(w), withN: w.length });
  }
  return out.sort((a, b) => b.delta - a.delta);
}

export function emotionCounts(entries: Entry[]) {
  const c = new Map<string, number>();
  const q: Record<Quadrant, number> = { yellow: 0, green: 0, red: 0, blue: 0 };
  for (const e of entries) for (const em of e.emotions) {
    c.set(em, (c.get(em) ?? 0) + 1);
    const k = quadrantOf(em);
    if (k) q[k]++;
  }
  return { top: [...c].sort((a, b) => b[1] - a[1]).slice(0, 8), quadrants: q };
}

/** First and last local day (as day keys) of the `n` days that end today. */
export function lastDays(n: number, now = Date.now()) {
  return { from: dayKey(daysBefore(new Date(now), n - 1)), to: dayKey(now) };
}

/**
 * Everything the printable summary shows, for the local days from `from` to `to` (day keys, both included).
 * Built from the same helpers as stats() and the Insights tab, so the numbers agree.
 */
export function summarize(entries: Entry[], from: string, to: string) {
  const inRange = entries.filter((e) => { const k = dayKey(e.ts); return k >= from && k <= to; });
  const days = byDay(inRange);
  const tags = new Map<string, number>();
  for (const e of inRange) for (const id of e.tags) tags.set(id, (tags.get(id) ?? 0) + 1);
  const emo = emotionCounts(inRange);
  return {
    entries: inRange,
    checkins: inRange.length,
    days,
    average: mean(inRange.map((e) => e.mood)),
    topEmotions: emo.top,
    quadrants: emo.quadrants,
    topTags: [...tags].sort((a, b) => b[1] - a[1]).slice(0, 8),
    daily: [...days].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, d]) => ({ key, avg: d.avg, n: d.n })),
  };
}
