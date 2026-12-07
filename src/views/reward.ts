import { tpl, type Strings } from "../i18n";
import { dayKey, type Entry } from "../lib/db";
import type { Mood } from "../moods";
import { stats } from "../stats";
import { MILESTONES } from "./Kain";

/** A different line each day, the same one all day: a small surprise, never a slot machine. */
export const ofTheDay = <T,>(list: readonly T[], ts: number) => list[Math.floor((ts - new Date(ts).getTimezoneOffset() * 60000) / 86_400_000) % list.length];

/**
 * What saving a new check-in adds, said kindly: a hard day is acknowledged, not celebrated; a streak milestone is named.
 * `entries` are the check-ins before this one. Shared by the check-in card and the notification banner.
 */
export function rewardLine(t: Strings, entries: Entry[], ts: number, m: Mood): string {
  const before = stats(entries);
  const key = dayKey(ts);
  if (key !== dayKey(Date.now())) return t.rewardPast;
  // A hard check-in is met first and only with acknowledgment: no "good start", no milestone, no tally.
  if (m <= 2) return ofTheDay(t.rewardHard, ts);
  if (before.days.has(key)) return t.rewardAgain;
  if (entries.length === 0) return t.rewardFirst;
  const streak = before.streak + 1;
  if (MILESTONES.includes(streak)) return tpl(t.rewardMilestone, { n: streak });
  return ofTheDay(t.rewardPool, ts);
}
