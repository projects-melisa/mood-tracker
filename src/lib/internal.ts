// Private helpers shared by the src/lib modules. Not part of the frozen contract (ARCHITECTURE.md §7):
// views must not import from here.
import type { Entry } from "./db";
import type { Prefs } from "./prefs";
import { detectLang } from "../i18n";
import { DEFAULT_TAGS, type Energy, type Mood, type Tag } from "../moods";

export const EVENTS = {
  entriesChanged: "rasa:entries-changed",
  prefsChanged: "rasa:prefs-changed",
  syncPaused: "rasa:sync-paused",
  consentCheck: "rasa:consent-check",
  dbUpgradeNeeded: "rasa:db-upgrade-needed",
  authLink: "rasa:auth-link",
} as const;

export const KEYS = {
  prefs: "rasa.prefs",
  prefsUpdatedAt: "rasa.prefs.updatedAt",
  consent: "rasa.consent",
} as const;

/** Same bounds as the server constraint `entries_ts_range` (§1.2). */
export const TS_MIN = Date.UTC(2000, 0, 1);
export const TS_MAX = Date.UTC(2100, 0, 1);

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HHMM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export type EntryFields = Omit<Entry, "updatedAt">;

const isInt = (x: unknown, min: number, max: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;

function strings(x: unknown, maxItems: number, maxLen: number): string[] | null {
  if (!Array.isArray(x) || x.length > maxItems) return null;
  return x.every((s) => typeof s === "string" && s.length >= 1 && s.length <= maxLen) ? [...(x as string[])] : null;
}

/**
 * The one validator for check-ins that come from outside the app (import files, server rows).
 * Strict on types and on the server's limits (§1.2), so a row that passes here can never make
 * `sync_entries` reject a whole batch. Returns a clean copy (unknown properties dropped), or null.
 */
export function sanitizeEntry(raw: unknown): EntryFields | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || r.id.length < 1 || r.id.length > 200) return null;
  if (typeof r.ts !== "number" || !Number.isFinite(r.ts) || r.ts < TS_MIN || r.ts >= TS_MAX) return null;
  if (!isInt(r.mood, 1, 5)) return null;
  const energy = r.energy === undefined || r.energy === null ? null : r.energy;
  if (energy !== null && !isInt(energy, 1, 3)) return null;
  const emotions = strings(r.emotions, 40, 40);
  const tags = strings(r.tags, 60, 64);
  if (!emotions || !tags) return null;
  const note = r.note === undefined || r.note === null ? "" : r.note;
  if (typeof note !== "string" || note.length > 2000) return null;
  return { id: r.id, ts: Math.trunc(r.ts), mood: r.mood as Mood, energy: energy as Energy | null, emotions, tags, note };
}

const short = (x: unknown, min: number, max: number): x is string => typeof x === "string" && x.length >= min && x.length <= max;

export function sanitizeTag(raw: unknown): Tag | null {
  if (typeof raw !== "object" || raw === null) return null;
  const t = raw as Record<string, unknown>;
  if (!short(t.id, 1, 64) || !short(t.label, 1, 60) || !short(t.icon, 0, 16) || !short(t.group, 1, 32)) return null;
  return { id: t.id, label: t.label, icon: t.icon, group: t.group };
}

/** Valid tags only, de-duplicated by id, at most 100 (the server limit for user_settings.tags). */
export function sanitizeTags(raw: unknown): Tag[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Tag[] = [];
  for (const item of raw) {
    const tag = sanitizeTag(item);
    if (!tag || seen.has(tag.id)) continue;
    seen.add(tag.id);
    out.push(tag);
    if (out.length === 100) break;
  }
  return out;
}

export const sanitizeTimes = (raw: unknown): string[] | null =>
  Array.isArray(raw) && raw.length <= 6 && raw.every((x) => typeof x === "string" && HHMM_RE.test(x)) ? [...(raw as string[])] : null;

export const toIso = (ms: number) => new Date(ms).toISOString();

// Local changes announce themselves in this tab (window event) and in other tabs (BroadcastChannel).
let channel: BroadcastChannel | null | undefined;
export function notifyEntriesChanged() {
  if (channel === undefined) channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("rasa") : null;
  channel?.postMessage({ type: "entries-changed" });
  dispatchEvent(new Event(EVENTS.entriesChanged));
}

export function defaultPrefs(): Prefs {
  return { lang: detectLang(), theme: "auto", tags: DEFAULT_TAGS, reminderTimes: ["20:00"], skipIfLogged: true };
}

/** Reads "rasa.prefs" and falls back to the default for any field that is missing or malformed. */
export function readPrefs(): Prefs {
  const base = defaultPrefs();
  let saved: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEYS.prefs) ?? "null");
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) saved = parsed as Record<string, unknown>;
  } catch { /* unreadable storage or bad JSON: use defaults */ }
  if (!saved) return base;
  const tags = Array.isArray(saved.tags) ? sanitizeTags(saved.tags) : base.tags;
  return {
    lang: saved.lang === "en" || saved.lang === "id" ? saved.lang : base.lang,
    theme: saved.theme === "light" || saved.theme === "dark" || saved.theme === "auto" ? saved.theme : base.theme,
    tags,
    reminderTimes: sanitizeTimes(saved.reminderTimes) ?? base.reminderTimes,
    skipIfLogged: typeof saved.skipIfLogged === "boolean" ? saved.skipIfLogged : base.skipIfLogged,
  };
}

export function readPrefsUpdatedAt(): number {
  try {
    const n = Number(localStorage.getItem(KEYS.prefsUpdatedAt));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Persists prefs and tells this tab's usePrefs() to re-read. `updatedAt` is the LWW clock for the synced fields. */
export function writePrefs(prefs: Prefs, updatedAt: number | null) {
  try {
    localStorage.setItem(KEYS.prefs, JSON.stringify(prefs));
    if (updatedAt !== null) localStorage.setItem(KEYS.prefsUpdatedAt, String(updatedAt));
  } catch { /* private mode: prefs stay in memory (the cache in prefs.ts) */ }
  dispatchEvent(new Event(EVENTS.prefsChanged));
}
