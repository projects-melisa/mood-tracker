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
