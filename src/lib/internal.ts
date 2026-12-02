// Private helpers shared by the src/lib modules. Not part of the frozen contract (ARCHITECTURE.md §7):
// views must not import from here.
import type { Entry, StoredEntry } from "./db";
import type { Prefs } from "./prefs";
import type { RemoteEntry } from "./sync";
import { detectLang } from "../i18n";
import { DEFAULT_TAGS, type Energy, type Mood, type Tag } from "../moods";

export const EVENTS = {
  entriesChanged: "rasa:entries-changed",
  prefsChanged: "rasa:prefs-changed",
  syncPaused: "rasa:sync-paused",
  consentCheck: "rasa:consent-check",
  dbUpgradeNeeded: "rasa:db-upgrade-needed",
  authLink: "rasa:auth-link",
  authChanged: "rasa:auth-changed",
  dbError: "rasa:db-error",
} as const;

export const KEYS = {
  prefs: "rasa.prefs",
  prefsUpdatedAt: "rasa.prefs.updatedAt",
  prefsFields: "rasa.prefs.fields",
  consent: "rasa.consent",
  prefsOwner: "rasa.prefs.owner",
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

/** Keeps each field of `raw` that is valid and takes the rest from `base`. */
export function normalizePrefs(raw: Record<string, unknown>, base: Prefs): Prefs {
  return {
    lang: raw.lang === "en" || raw.lang === "id" ? raw.lang : base.lang,
    theme: raw.theme === "light" || raw.theme === "dark" || raw.theme === "auto" ? raw.theme : base.theme,
    tags: Array.isArray(raw.tags) ? sanitizeTags(raw.tags) : base.tags,
    reminderTimes: sanitizeTimes(raw.reminderTimes) ?? base.reminderTimes,
    skipIfLogged: typeof raw.skipIfLogged === "boolean" ? raw.skipIfLogged : base.skipIfLogged,
  };
}

/** Reads "rasa.prefs"; a missing or malformed field falls back to its default. */
export function readPrefs(): Prefs {
  const base = defaultPrefs();
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEYS.prefs) ?? "null");
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return normalizePrefs(parsed as Record<string, unknown>, base);
  } catch { /* unreadable storage or bad JSON: use defaults */ }
  return base;
}

export function readPrefsUpdatedAt(): number {
  try {
    const n = Number(localStorage.getItem(KEYS.prefsUpdatedAt));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** The prefs that sync to the account; theme stays on the device. */
export const SYNCED_FIELDS = ["lang", "tags", "reminderTimes", "skipIfLogged"] as const;
export type SyncedField = (typeof SYNCED_FIELDS)[number];
export type FieldStamps = Record<SyncedField, number>;

/**
 * When each synced field was last chosen on this device (0 = never). The single clock `prefsUpdatedAt` of older versions is
 * ignored on purpose: it cannot say which field it was for, and trusting it could overwrite an account's settings. A field
 * without a stamp that holds something other than the default was still chosen by the person, so it counts as the oldest
 * real choice (1): it can add to an account but never beats a setting the account made.
 * "Stamp > 0" therefore means chosen on this device OR taken from the account (a pull stamps every field with the account's own
 * stamp): either way it can never beat the same row or a newer one, only an older state of the account.
 */
export function readFieldStamps(): FieldStamps {
  let stored: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEYS.prefsFields) ?? "null");
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) stored = parsed as Record<string, unknown>;
  } catch { /* unreadable: every field falls back to the default-or-not rule */ }
  const prefs = readPrefs(), base = defaultPrefs();
  const out = {} as FieldStamps;
  for (const f of SYNCED_FIELDS) {
    const n = stored[f];
    out[f] = typeof n === "number" && Number.isFinite(n) && n > 0 ? n : JSON.stringify(prefs[f]) === JSON.stringify(base[f]) ? 0 : 1;
  }
  return out;
}

/** Forgets every stamp: the prefs on this device no longer carry an account's choices. */
export function clearPrefsStamps() {
  try {
    localStorage.removeItem(KEYS.prefsUpdatedAt);
    localStorage.removeItem(KEYS.prefsFields);
  } catch { /* nothing to clear */ }
}

/**
 * Persists prefs and tells this tab's usePrefs() to re-read. `updatedAt` is the LWW clock of the synced fields
 * (null leaves it alone); `fields` says which of them it is for (all by default). Returns false when the browser
 * refuses to store (private mode).
 */
export function writePrefs(prefs: Prefs, updatedAt: number | null, fields: readonly SyncedField[] = SYNCED_FIELDS): boolean {
  let persisted = true;
  try {
    localStorage.setItem(KEYS.prefs, JSON.stringify(prefs));
    if (updatedAt !== null) {
      const stamps: Record<string, unknown> = {};
      try {
        const old: unknown = JSON.parse(localStorage.getItem(KEYS.prefsFields) ?? "null");
        if (typeof old === "object" && old !== null && !Array.isArray(old)) Object.assign(stamps, old);
      } catch { /* start again from nothing */ }
      for (const f of fields) stamps[f] = updatedAt;
      localStorage.setItem(KEYS.prefsUpdatedAt, String(updatedAt));
      localStorage.setItem(KEYS.prefsFields, JSON.stringify(stamps));
    }
  } catch {
    persisted = false;
  }
  dispatchEvent(new Event(EVENTS.prefsChanged));
  return persisted;
}

export const parseTime = (x: unknown): number | null => {
  if (typeof x !== "string") return null;
  const ms = Date.parse(x);
  return Number.isFinite(ms) ? ms : null;
};

/** A server row as a local row, or null when it fails validation (the same rules as imports). */
export function fromRemote(r: RemoteEntry): StoredEntry | null {
  if (typeof r !== "object" || r === null || typeof r.id !== "string") return null;
  const updatedAt = parseTime(r.client_updated_at);
  if (updatedAt === null) return null;
  if (r.deleted_at !== null && r.deleted_at !== undefined) {
    const deletedAt = parseTime(r.deleted_at);
    // The content of a delete is never read: applyRemote only removes the local row.
    return deletedAt === null ? null : { id: r.id, ts: 0, mood: 3, energy: null, emotions: [], tags: [], note: "", updatedAt, deletedAt };
  }
  const ts = parseTime(r.ts);
  if (ts === null) return null;
  const fields = sanitizeEntry({ id: r.id, ts, mood: r.mood, energy: r.energy, emotions: r.emotions, tags: r.tags, note: r.note });
  return fields && { ...fields, updatedAt, deletedAt: null };
}

/** Length of the e-mailed sign-in code (Supabase `otp_length`, D19). Change together with supabase/config.toml. */
export const OTP_LENGTH = 8;

/**
 * How the server says "too many entries" or "too many syncs" (D19: 20,000 entries per user, `sync_entries` at most 60 a minute).
 * One place to match them: add an exact SQLSTATE or message here.
 */
/** The server refusing a batch because it would add live rows, bytes or tombstones over the account's limit (D24). Deletes and edits are never refused. */
export const ENTRY_QUOTA = { code: "54000", message: /^entry_quota$/ };

export const SERVER_QUOTA = {
  status: [429] as number[],
  codes: [ENTRY_QUOTA.code] as string[], // entry_quota (t05 raises it with this SQLSTATE and nothing else does)
  // Anchored: P0001 is shared by every `raise exception`, and consent_rate_limited must stay a plain server error.
  messages: [/^(entry_quota|sync_rate_limited)$/] as RegExp[],
};

export function isEntryQuota(e: unknown): boolean {
  const x = (e ?? {}) as { code?: unknown; message?: unknown };
  return x.code === ENTRY_QUOTA.code || (typeof x.message === "string" && ENTRY_QUOTA.message.test(x.message));
}

export function isServerQuota(e: unknown): boolean {
  const x = (e ?? {}) as { status?: unknown; code?: unknown; message?: unknown };
  const message = typeof x.message === "string" ? x.message : "";
  return (typeof x.status === "number" && SERVER_QUOTA.status.includes(x.status))
    || (typeof x.code === "string" && SERVER_QUOTA.codes.includes(x.code))
    || SERVER_QUOTA.messages.some((re) => re.test(message));
}

export type AuthLinkResult = "signed-in" | "email-changed" | "error";
let authLinkResult: AuthLinkResult | null = null;

/**
 * Called once by main.tsx when a sign-in link was completed. The result is kept AND announced: a link that fails
 * without a network round trip can finish before the UI has attached its listener.
 */
export function announceAuthLink(result: AuthLinkResult): void {
  authLinkResult = result;
  dispatchEvent(new CustomEvent(EVENTS.authLink, { detail: result }));
}

/** The result of the sign-in link, once; null if there was none or it was already taken. */
export function takeAuthLinkResult(): AuthLinkResult | null {
  const result = authLinkResult;
  authLinkResult = null;
  return result;
}
