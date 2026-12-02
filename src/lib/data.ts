// Entries as the app sees them (ARCHITECTURE.md §2.9, §6.2, §7.4). Signatures are frozen.
import { useSyncExternalStore } from "react";
import { getAuthState, syncAllowed } from "./auth";
import {
  getMeta, listEntries, openDb, parseExport, putLocal, setMeta, toUuid, tombstoneLocal,
  type Entry, type EntryInput, type ExportV2, type StoredEntry,
} from "./db";
import { EVENTS, fromRemote, notifyEntriesChanged, sanitizeTags, sanitizeTimes, toIso } from "./internal";
import { getPrefs, setPrefs } from "./prefs";
import { getSupabase } from "./supabase";
import { wipeKeepingPause } from "./local";
import { requestSync, syncNow } from "./sync";

export type EntriesSnapshot = { ready: boolean; entries: Entry[] };
export type ImportResult = { imported: number; skipped: number; tagsAdded: number };
export type DataErrorCode = "invalid_file" | "storage_full" | "foreign_data";
export class DataError extends Error {
  constructor(public code: DataErrorCode) { super(code); }
}

const isQuotaError = (e: unknown) => typeof e === "object" && e !== null && (e as { name?: unknown }).name === "QuotaExceededError";
const failed = (e: unknown): never => { throw isQuotaError(e) ? new DataError("storage_full") : e; };

// ------------------------------------------------------------------ useEntries

const EMPTY: EntriesSnapshot = { ready: false, entries: [] };
let snapshot = EMPTY;
let generation = 0;
let reading = false;
let readAgain = false;
let detach: (() => void) | null = null;
const subscribers = new Set<() => void>();

const sameEntries = (a: Entry[], b: Entry[]) => a.length === b.length && a.every((e, i) => e.id === b[i].id && e.updatedAt === b[i].updatedAt);

async function read() {
  if (reading) { readAgain = true; return; }
  reading = true;
  try {
    do {
      readAgain = false;
      const mine = generation;
      const entries = (await listEntries().catch(() => null)) ?? (await listEntries().catch(() => null)); // one retry
      if (mine !== generation) { readAgain = subscribers.size > 0; continue; } // everyone left (or came back) meanwhile: this answer is stale
      if (!entries) {
        // Never leave the screen loading forever: say so, show what we have (nothing yet), and let the UI explain.
        dispatchEvent(new Event(EVENTS.dbError));
        if (!snapshot.ready) { snapshot = { ready: true, entries: snapshot.entries }; for (const notify of [...subscribers]) notify(); }
        continue;
      }
      if (snapshot.ready && sameEntries(snapshot.entries, entries)) continue;
      snapshot = { ready: true, entries };
      for (const notify of [...subscribers]) notify();
    } while (readAgain);
  } finally {
    reading = false;
  }
}

function attach() {
  const onChange = () => { void read(); };
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("rasa") : null;
  if (channel) channel.onmessage = (e) => { if ((e.data as { type?: unknown } | null)?.type === "entries-changed") onChange(); };
  addEventListener(EVENTS.entriesChanged, onChange);
  detach = () => {
    removeEventListener(EVENTS.entriesChanged, onChange);
    channel?.close();
  };
  void read();
}

function subscribe(notify: () => void) {
  subscribers.add(notify);
  if (subscribers.size === 1) attach();
  return () => {
    subscribers.delete(notify);
    if (subscribers.size > 0) return;
    detach?.();
    detach = null;
    generation++;
    snapshot = EMPTY;
  };
}

const getSnapshot = () => snapshot;

/** Hook (useSyncExternalStore). Updates after local writes, sync, and changes in other tabs. */
export function useEntries(): EntriesSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// ------------------------------------------------------------------ saving and deleting

let askingPersist: Promise<void> | null = null;

/** Asks the browser to keep this storage once, after the first check-in (§2.9). Never blocks or fails a save. */
function askPersistOnce() {
  if (askingPersist || typeof navigator === "undefined" || typeof navigator.storage?.persist !== "function") return;
  askingPersist = (async () => {
    if (await getMeta("persistAsked")) return;
    await navigator.storage.persist();
    await setMeta("persistAsked", true);
  })().catch(() => undefined).finally(() => { askingPersist = null; });
}

function clearBadge() {
  if (typeof navigator !== "undefined" && "clearAppBadge" in navigator) void Promise.resolve(navigator.clearAppBadge()).catch(() => undefined);
}

export async function saveEntry(input: EntryInput): Promise<Entry> {
  const entry = await putLocal(input).catch(failed);
  requestSync();
  clearBadge();
  askPersistOnce();
  return entry;
}

export async function deleteEntry(id: string): Promise<void> {
  await tombstoneLocal(id);
  requestSync();
}

// ------------------------------------------------------------------ import

/** One transaction for the whole file: a failure part-way leaves nothing behind. */
async function storeImported(rows: StoredEntry[]): Promise<number> {
  const tx = (await openDb()).transaction(["entries", "outbox"], "readwrite");
  const done = tx.done;
  done.catch(() => undefined);
  let changed = 0;
  try {
    const now = Date.now();
    for (const row of rows) {
      const current = (await tx.objectStore("entries").get(row.id)) as StoredEntry | undefined;
      // Same or newer than the file means an earlier import or a later edit: leave it (idempotent, deletes stay deleted).
      if (current && (current.deletedAt != null || current.updatedAt >= row.updatedAt)) continue;
      await tx.objectStore("entries").put(row);
      await tx.objectStore("outbox").put({ id: row.id, queuedAt: now });
      changed++;
    }
    await done;
  } catch (e) {
    try { tx.abort(); } catch { /* already finished */ }
    return failed(e);
  }
  return changed;
}

export async function importFile(json: unknown): Promise<ImportResult> {
  if (getAuthState().localDecision === "foreign") throw new DataError("foreign_data");
  let parsed: ReturnType<typeof parseExport>;
  try {
    parsed = parseExport(json);
  } catch {
    throw new DataError("invalid_file");
  }
  // Old files carry ids that are not UUIDs; the same id always maps to the same UUID, so importing twice never duplicates.
  const rows: StoredEntry[] = [];
  for (const e of parsed.entries) {
    const id = await toUuid(e.id ?? "");
    // updatedAt is the check-in's own time (§2.6), so a later edit on any device wins over the file.
    rows.push({ ...e, id, updatedAt: e.ts, deletedAt: null });
  }
  const changed = await storeImported(rows);

  const known = new Set(getPrefs().tags.map((t) => t.id));
  const fresh = parsed.tags.filter((t) => !known.has(t.id));
  const merged = [...getPrefs().tags, ...fresh].slice(0, 100);
  const tagsAdded = merged.length - known.size;
  if (tagsAdded > 0) setPrefs({ tags: merged });
  if (parsed.version === 1) await setMeta("v1ImportedAt", Date.now());
  if (changed > 0) {
    notifyEntriesChanged();
    requestSync();
  }
  return { imported: parsed.entries.length, skipped: parsed.skipped, tagsAdded };
}

// ------------------------------------------------------------------ export

const ENTRY_COLUMNS = "id,ts,mood,energy,emotions,tags,note,client_updated_at,deleted_at,created_at,updated_at";
const EXPORT_PAGE = 1000;

type Reply = { data: unknown; error: unknown };

async function ok(query: PromiseLike<unknown>): Promise<unknown> {
  const r = (await query) as Reply;
  if (r.error) throw new Error("export read failed");
  return r.data;
}

const rowsOf = (data: unknown): Record<string, unknown>[] => {
  if (!Array.isArray(data)) throw new Error("unexpected reply");
  return data as Record<string, unknown>[];
};

const text = (x: unknown): string | undefined => (typeof x === "string" ? x : undefined);

type ServerExport = Pick<ExportV2, "settings" | "consents" | "pushDevices"> & { entries: ExportV2["entries"] };

/** The person's own consent rows, withdrawn ones included (the server keeps them as proof, and the person may see them). */
async function readConsents(client: NonNullable<ReturnType<typeof getSupabase>>, signal?: AbortSignal): Promise<ExportV2["consents"]> {
  const query = client.from("consents").select("consent_version,notice_version,locale,granted_at,withdrawn_at").order("id", { ascending: true });
  return rowsOf(await ok(signal ? query.abortSignal(signal) : query)).map((c) => ({
    consentVersion: Number(c.consent_version),
    noticeVersion: String(c.notice_version),
    locale: c.locale === "en" ? ("en" as const) : ("id" as const),
    grantedAt: String(c.granted_at),
    withdrawnAt: text(c.withdrawn_at) ?? null,
  }));
}

/** How long the export waits for the consent history when it is read without a sync: a silent network must not hold the person's own data back. */
export const CONSENTS_TIMEOUT_MS = 5000;

async function readConsentsWithin(client: NonNullable<ReturnType<typeof getSupabase>>, ms: number): Promise<ExportV2["consents"]> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error("consents timeout")); }, ms);
  });
  try {
    return await Promise.race([readConsents(client, controller.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** The pause kept on this device. Unreadable counts as paused: nothing is sent when we cannot tell (PR-28). */
async function pausedOnDevice(): Promise<boolean> {
  try {
    return (await getMeta("paused")) === true;
  } catch {
    return true;
  }
}

async function readServer(): Promise<ServerExport> {
  const client = getSupabase();
  if (!client) throw new Error("no server");
  const entries: ExportV2["entries"] = [];
  for (let from = 0; ; from += EXPORT_PAGE) {
    const page = rowsOf(await ok(client.from("entries").select(ENTRY_COLUMNS).is("deleted_at", null).order("ts", { ascending: true }).order("id", { ascending: true }).range(from, from + EXPORT_PAGE - 1)));
    for (const raw of page) {
      const stored = fromRemote(raw as never);
      if (!stored || stored.deletedAt != null) continue;
      const { deletedAt: _deletedAt, ...entry } = stored;
      entries.push({ ...entry, createdAt: text(raw.created_at), serverUpdatedAt: text(raw.updated_at) });
    }
    if (page.length < EXPORT_PAGE) break;
  }

  const prefs = getPrefs();
  const s = (await ok(client.from("user_settings").select("lang,tz,reminder_times,skip_if_logged,tags").maybeSingle())) as Record<string, unknown> | null;
  const settings: ExportV2["settings"] = {
    lang: s?.lang === "en" || s?.lang === "id" ? s.lang : prefs.lang,
    ...(typeof s?.tz === "string" ? { tz: s.tz } : {}),
    tags: s ? sanitizeTags(s.tags) : prefs.tags,
    reminderTimes: sanitizeTimes(s?.reminder_times) ?? prefs.reminderTimes,
    skipIfLogged: typeof s?.skip_if_logged === "boolean" ? s.skip_if_logged : prefs.skipIfLogged,
  };

  const consents = await readConsents(client);
  const pushDevices = rowsOf(await ok(client.from("push_subscriptions").select("id,created_at,last_success_at"))).map((d) => ({
    id: String(d.id),
    createdAt: String(d.created_at),
    lastSuccessAt: text(d.last_success_at) ?? null,
  }));
  return { entries, settings, consents, pushDevices };
}

/** Server entries, with the changes still waiting on this device laid over them. */
async function withPendingLocal(serverEntries: ExportV2["entries"]): Promise<ExportV2["entries"]> {
  const byId = new Map(serverEntries.map((e) => [e.id, e]));
  const stored = (await (await openDb()).getAll("entries")) as StoredEntry[];
  const live = new Map((await listEntries()).map((e) => [e.id, e]));
  for (const row of stored) {
    const theirs = byId.get(row.id);
    if (row.deletedAt != null) {
      if (theirs && row.updatedAt >= theirs.updatedAt) byId.delete(row.id);
    } else if (!theirs || row.updatedAt > theirs.updatedAt) {
      const mine = live.get(row.id);
      if (mine) byId.set(row.id, mine);
    }
  }
  return [...byId.values()].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
}

export async function exportJson(): Promise<ExportV2> {
  const auth = getAuthState();
  // Data left on this device by another account is not this account's: that export carries nothing about the signed-in person.
  const signedIn = auth.status === "signed-in" && auth.localDecision !== "foreign";
  const base = { app: "rasa" as const, version: 2 as const, exportedAt: toIso(Date.now()), ...(signedIn ? { account: { email: auth.email ?? null } } : {}) };
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  const paused = await pausedOnDevice(); // while paused nothing goes to the server, the export included (PR-28)
  const fromDevice = async (): Promise<ExportV2> => {
    const { lang, tags, reminderTimes, skipIfLogged } = getPrefs();
    // Signed in without an active consent (or before the device question is answered) the server still holds the person's consent
    // rows, and the export is where they can see them. Never at the cost of the export: no network or an error only leaves a marker.
    let consents: ExportV2["consents"] = [];
    let unavailable = false;
    if (signedIn) {
      try {
        const client = getSupabase();
        if (!client || !online || paused) throw new Error("no server");
        consents = await readConsentsWithin(client, CONSENTS_TIMEOUT_MS);
      } catch {
        unavailable = true;
      }
    }
    return { ...base, source: "device", settings: { lang, tags, reminderTimes, skipIfLogged }, entries: await listEntries(), consents, ...(unavailable ? { consentsUnavailable: true as const } : {}), pushDevices: [] };
  };

  if (paused || !online || !syncAllowed() || auth.localDecision !== "none" || !getSupabase()) return fromDevice();
  try {
    await syncNow();
    const server = await readServer();
    return { ...base, source: "server", ...server, entries: await withPendingLocal(server.entries) };
  } catch {
    return fromDevice();
  }
}

export async function wipeDevice(): Promise<void> {
  await wipeKeepingPause();
  requestSync();
}
