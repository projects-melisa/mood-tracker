import { vi } from "vitest";
import type { Entry } from "../../src/lib/db";

export const DAY = 86_400_000;

let seq = 0;

/** An Entry with sensible defaults. `ts` is required: pass a local time via `at()`. */
export function entry(ts: number, over: Partial<Entry> = {}): Entry {
  return { id: `e${++seq}`, ts, mood: 3, energy: null, emotions: [], tags: [], note: "", updatedAt: ts, ...over };
}

/** Local time (the project's TZ) as ms since epoch: at("2026-03-30T00:30"). */
export const at = (local: string) => new Date(local).getTime();

/** Freeze only Date, so IndexedDB and timers keep working. */
export function freezeClock(local: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(local));
}

export const unfreezeClock = () => vi.useRealTimers();

/**
 * A deterministic run of check-ins over `days` local days ending on `last` (a day key): 0 to 3 a day, with moods, energy,
 * feelings, activities and the odd note picked by a fixed sequence, and some empty days. For report tests that need volume.
 */
export function generateEntries(last: string, days: number): Entry[] {
  const [y, m, d] = last.split("-").map(Number);
  const words = ["calm", "anxious", "tired", "joyful", "grateful", "sad", "stressed", "content"];
  const tags = ["work", "sleep-good", "exercise", "friends", "custom-tag"];
  const out: Entry[] = [];
  let s = 7;
  const next = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = days - 1; i >= 0; i--) {
    const count = Math.floor(next() * 4);
    for (let k = 0; k < count; k++) {
      const ts = new Date(y, m - 1, d - i, 7 + k * 5, Math.floor(next() * 60)).getTime();
      out.push(entry(ts, {
        mood: (1 + Math.floor(next() * 5)) as Entry["mood"],
        energy: next() < 0.2 ? null : ((1 + Math.floor(next() * 3)) as 1 | 2 | 3),
        emotions: next() < 0.3 ? [] : [words[Math.floor(next() * words.length)]],
        tags: next() < 0.4 ? [] : [tags[Math.floor(next() * tags.length)]],
        note: next() < 0.15 ? `catatan ${i}-${k}` : "",
      }));
    }
  }
  return out;
}
