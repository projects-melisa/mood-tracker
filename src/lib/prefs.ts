// Preferences (ARCHITECTURE.md §7.5). Signatures are frozen.
// localStorage "rasa.prefs" keeps the old format. lang, tags, reminderTimes and skipIfLogged sync to user_settings;
// theme stays on the device.
import { useCallback, useSyncExternalStore } from "react";
import type { Lang } from "../i18n";
import type { Tag } from "../moods";
import { setMeta } from "./db";
import { EVENTS, KEYS, normalizePrefs, readPrefs, readPrefsUpdatedAt, SYNCED_FIELDS, writePrefs, type SyncedField } from "./internal";
import { requestSync } from "./sync";

export type Theme = "auto" | "light" | "dark";
export type Prefs = { lang: Lang; theme: Theme; tags: Tag[]; reminderTimes: string[]; skipIfLogged: boolean };

// Prefs are re-read only when the stored string changes, so getPrefs() keeps its identity between changes.
let memo: { raw: string | null; value: Prefs } | null = null;
// Only set when the browser refused to store the prefs: they then live in memory for this session.
let memoryOnly: Prefs | null = null;

const rawPrefs = () => {
  try { return localStorage.getItem(KEYS.prefs); } catch { return null; }
};

export function getPrefs(): Prefs {
  if (memoryOnly) return memoryOnly;
  const raw = rawPrefs();
  if (!memo || memo.raw !== raw) memo = { raw, value: readPrefs() };
  return memo.value;
}

export function setPrefs(patch: Partial<Prefs>): void {
  const prev = getPrefs();
  const next = normalizePrefs({ ...prev, ...patch }, prev);
  const changed = (Object.keys(next) as (keyof Prefs)[]).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(prev[k]));
  if (changed.length === 0) return;
  const synced = changed.filter((k): k is SyncedField => (SYNCED_FIELDS as readonly string[]).includes(k));
  const persisted = writePrefs(next, synced.length > 0 ? Math.max(Date.now(), readPrefsUpdatedAt() + 1) : null, synced);
  memoryOnly = persisted ? null : next;
  if (synced.length === 0) return;
  // A failed flag write (IndexedDB unavailable) only means the change is not queued for sync.
  void setMeta("settingsDirty", true).catch(() => undefined);
  requestSync();
}

function subscribe(onChange: () => void) {
  addEventListener(EVENTS.prefsChanged, onChange);
  addEventListener("storage", onChange); // another tab
  return () => { removeEventListener(EVENTS.prefsChanged, onChange); removeEventListener("storage", onChange); };
}

export function usePrefs(): readonly [Prefs, (patch: Partial<Prefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, getPrefs);
  const set = useCallback((patch: Partial<Prefs>) => setPrefs(patch), []);
  return [prefs, set] as const;
}
