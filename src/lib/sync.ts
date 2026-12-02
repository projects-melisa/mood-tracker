// Sync between the local store and Supabase (ARCHITECTURE.md §2.3, §2.4, §7.7). Signatures are frozen.
import type { SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import type { Tag } from "../moods";
import { syncAllowed } from "./auth";
import { ackOutbox, applyRemote, getMeta, listEntries, outboxSize, readOutbox, setMeta, type StoredEntry } from "./db";
import { EVENTS, normalizePrefs, readPrefs, readPrefsUpdatedAt, sanitizeEntry, toIso, writePrefs } from "./internal";
import { getSupabase } from "./supabase";

export type SyncState = "disabled" | "idle" | "syncing" | "offline" | "error";
export type SyncErrorCode = "consent_required" | "auth_expired" | "server" | "quota";
export type SyncStatus = { state: SyncState; pending: number; lastSyncedAt: number | null; errorCode: SyncErrorCode | null };

// Wire shape and test seam (§2.2)
export type RemoteEntry = {
  id: string; ts: string | null; mood: number | null; energy: number | null;
  emotions: string[]; tags: string[]; note: string;
  client_updated_at: string; deleted_at: string | null; updated_at?: string;
};
export type RemoteSettings = {
  lang: "en" | "id"; tz: string; reminder_times: string[];
  skip_if_logged: boolean; tags: Tag[]; client_updated_at: string; updated_at?: string;
};
export type SyncTransport = {
  pushEntries(rows: RemoteEntry[]): Promise<RemoteEntry[]>;
  pullEntries(since: string | null, limit: number): Promise<RemoteEntry[]>;
  pushSettings(s: RemoteSettings): Promise<void>;
  pullSettings(): Promise<RemoteSettings | null>;
};

const PUSH_BATCH = 200; // the RPC refuses more
const PAGE = 500;
const MAX_PUSH_BATCHES = 50; // per run, so a stream of edits cannot keep one run going forever
const LOOKBACK_MS = 2 * 60_000; // covers transactions that commit out of order
const FULL_RESYNC_MS = 20 * 86_400_000; // shorter than the 30-day tombstone retention (PR-31)

/** The server has no settings row for this user: consent was withdrawn on another device. */
class ConsentLost extends Error {}

const parseTime = (x: unknown): number | null => {
  if (typeof x !== "string") return null;
  const ms = Date.parse(x);
  return Number.isFinite(ms) ? ms : null;
};

function toRemote(r: StoredEntry): RemoteEntry {
  const base = { id: r.id, client_updated_at: toIso(r.updatedAt) };
  if (r.deletedAt != null) {
    return { ...base, ts: null, mood: null, energy: null, emotions: [], tags: [], note: "", deleted_at: toIso(r.deletedAt) };
  }
  return { ...base, ts: toIso(r.ts), mood: r.mood, energy: r.energy, emotions: r.emotions, tags: r.tags, note: r.note, deleted_at: null };
}

/** A server row as a local row, or null when it fails validation (the same rules as imports). */
function fromRemote(r: RemoteEntry): StoredEntry | null {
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

function classify(e: unknown): "offline" | SyncErrorCode {
  if (e instanceof ConsentLost) return "consent_required";
  const x = (e ?? {}) as { name?: string; status?: number; code?: string };
  if (x.name === "QuotaExceededError") return "quota";
  if (x.status === 401 || x.code === "PGRST301" || x.code === "PGRST303") return "auth_expired";
  if (x.status === 403 || x.code === "42501") return "consent_required";
  if (e instanceof TypeError || x.status === 0 || navigator.onLine === false) return "offline";
  return "server";
}

export function createSyncEngine(transport: SyncTransport, now: () => number = Date.now): { syncNow(): Promise<SyncStatus> } {
  let lastSyncedAt: number | null = null;

  async function push() {
    for (let batches = 0; batches < MAX_PUSH_BATCHES; batches++) {
      const batch = await readOutbox(PUSH_BATCH);
      if (batch.length === 0) return;
      // A row that cannot be sent would make the server refuse the whole batch every time: drop it from the queue.
      const sendable = batch.filter((r) => r.deletedAt != null || sanitizeEntry(r) !== null);
      const unsendable = batch.filter((r) => !sendable.includes(r));
      if (unsendable.length > 0) await ackOutbox(unsendable.map((r) => ({ id: r.id, updatedAt: r.updatedAt })));
      if (sendable.length === 0) continue;

      const reply = await transport.pushEntries(sendable.map(toRemote));

      // Entries edited while the request was in flight keep their newer local version and stay queued.
      const queuedNow = new Map((await readOutbox(Infinity)).map((r) => [r.id, r.updatedAt]));
      const settled = sendable.filter((r) => queuedNow.get(r.id) === r.updatedAt);
      await ackOutbox(settled.map((r) => ({ id: r.id, updatedAt: r.updatedAt })));
      const settledIds = new Set(settled.map((r) => r.id));
      const serverRows = reply.filter((r) => settledIds.has(r.id)).map(fromRemote).filter((r): r is StoredEntry => r !== null);
      await applyRemote(serverRows, { force: true }); // for the ids just sent, the server's version is the truth
    }
  }

  async function pull() {
    const cursor = (await getMeta("pullCursor")) ?? null;
    const cursorMs = parseTime(cursor);
    const lastFull = (await getMeta("lastFullPullAt")) ?? null;
    const full = lastFull === null || cursorMs === null || now() - lastFull > FULL_RESYNC_MS;
    let since: string | null = full ? null : toIso(cursorMs! - LOOKBACK_MS);
    let newest = full ? null : cursor;
    const liveOnServer = new Set<string>();

    for (;;) {
      const page = await transport.pullEntries(since, PAGE);
      const rows: StoredEntry[] = [];
      for (const r of page) {
        const row = fromRemote(r);
        if (!row) continue;
        rows.push(row);
        if (row.deletedAt == null) liveOnServer.add(row.id);
      }
      await applyRemote(rows);
      const last = page.at(-1)?.updated_at;
      if (last && (newest === null || last > newest)) newest = last;
      if (page.length < PAGE || !last) break;
      since = last;
    }
    if (newest !== null) await setMeta("pullCursor", newest);
    if (!full) return;

    // Only after the whole pull succeeded: local rows the server no longer has, and that are not waiting to be sent, are gone.
    const local = await listEntries();
    const queued = new Set((await readOutbox(Infinity)).map((r) => r.id));
    const stale = local.filter((e) => !liveOnServer.has(e.id) && !queued.has(e.id));
    if (stale.length > 0) await applyRemote(stale.map((e) => ({ ...e, deletedAt: e.updatedAt })));
    await setMeta("lastFullPullAt", now());
  }

  async function settings(remote: RemoteSettings) {
    const dirty = (await getMeta("settingsDirty")) === true;
    const localAt = readPrefsUpdatedAt();
    let latest = remote;
    if (dirty) {
      const p = readPrefs();
      await transport.pushSettings({
        lang: p.lang, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", reminder_times: p.reminderTimes,
        skip_if_logged: p.skipIfLogged, tags: p.tags, client_updated_at: toIso(localAt || now()),
      });
      if (readPrefsUpdatedAt() === localAt) await setMeta("settingsDirty", false); // else it changed again and stays dirty
      latest = (await transport.pullSettings()) ?? remote;
    }
    const remoteAt = parseTime(latest.client_updated_at);
    if (remoteAt === null || remoteAt <= localAt || readPrefsUpdatedAt() !== localAt) return;
    const prefs = readPrefs();
    writePrefs(normalizePrefs({ ...prefs, lang: latest.lang, tags: latest.tags, reminderTimes: latest.reminder_times, skipIfLogged: latest.skip_if_logged }, prefs), remoteAt);
  }

  async function failed(e: unknown): Promise<SyncStatus> {
    const kind = classify(e);
    if (kind === "consent_required") dispatchEvent(new Event(EVENTS.consentCheck));
    const pending = await outboxSize().catch(() => 0);
    return kind === "offline"
      ? { state: "offline", pending, lastSyncedAt, errorCode: null }
      : { state: "error", pending, lastSyncedAt, errorCode: kind };
  }

  return {
    async syncNow() {
      try {
        await push();
        // The settings row exists only while consent is active, so this doubles as the consent check before anything is pruned.
        const remoteSettings = await transport.pullSettings();
        if (!remoteSettings) throw new ConsentLost();
        await pull();
        await settings(remoteSettings);
        lastSyncedAt = now();
        return { state: "idle", pending: await outboxSize(), lastSyncedAt, errorCode: null };
      } catch (e) {
        return failed(e);
      }
    },
  };
}

// ------------------------------------------------------------------ Supabase transport

class TransportError extends Error {
  constructor(message: string, public status: number, public code: string) { super(message); }
}
type Reply = { data: unknown; error: { message: string; code?: string } | null; status: number };

const ENTRY_COLUMNS = "id,ts,mood,energy,emotions,tags,note,client_updated_at,deleted_at,updated_at";
const SETTINGS_COLUMNS = "lang,tz,reminder_times,skip_if_logged,tags,client_updated_at,updated_at";

function supabaseTransport(client: SupabaseClient): SyncTransport {
  /** One call; on 401 the session is refreshed once and the call repeated. Failures are thrown with status and code. */
  async function call(run: () => PromiseLike<unknown>): Promise<unknown> {
    let r = (await run()) as Reply;
    if (r.status === 401 || r.error?.code === "PGRST301") {
      await client.auth.refreshSession();
      r = (await run()) as Reply;
    }
    if (r.error) throw new TransportError(r.error.message, r.status, r.error.code ?? "");
    return r.data;
  }
  const rows = (data: unknown): RemoteEntry[] => {
    if (!Array.isArray(data)) throw new TransportError("unexpected reply", 502, "");
    return data as RemoteEntry[];
  };

  return {
    async pushEntries(batch) {
      return rows(await call(() => client.rpc("sync_entries", { p_rows: batch })));
    },
    async pullEntries(since, limit) {
      return rows(await call(() => {
        let q = client.from("entries").select(ENTRY_COLUMNS);
        if (since !== null) q = q.gt("updated_at", since);
        return q.order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(limit);
      }));
    },
    async pushSettings(s) {
      const { updated_at: _updatedAt, ...columns } = s;
      // Last write wins: the server applies it only if its own copy is older.
      await call(() => client.from("user_settings").update(columns).lt("client_updated_at", s.client_updated_at));
    },
    async pullSettings() {
      return (await call(() => client.from("user_settings").select(SETTINGS_COLUMNS).maybeSingle())) as RemoteSettings | null;
    },
  };
}

// ------------------------------------------------------------------ the app-wide sync service

let status: SyncStatus = { state: "disabled", pending: 0, lastSyncedAt: null, errorCode: null };
const subscribers = new Set<() => void>();

function publish(next: SyncStatus) {
  if (next.state === status.state && next.pending === status.pending && next.lastSyncedAt === status.lastSyncedAt && next.errorCode === status.errorCode) return;
  status = next;
  subscribers.forEach((notify) => notify());
}

const subscribe = (notify: () => void) => { subscribers.add(notify); return () => { subscribers.delete(notify); }; };

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribe, () => status);
}

const BACKOFF_MS = [5_000, 30_000, 120_000, 300_000];
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let inflight: Promise<SyncStatus> | null = null;
let engine: { client: SupabaseClient; syncNow(): Promise<SyncStatus> } | null = null;

const fire = () => { void syncNow().catch(() => undefined); };

/** Records the result and plans the retry: network and server errors back off, anything that needs the user does not. */
function settle(next: SyncStatus): SyncStatus {
  const merged = { ...next, lastSyncedAt: next.lastSyncedAt ?? status.lastSyncedAt };
  clearTimeout(retryTimer);
  retryTimer = undefined;
  const retryable = merged.state === "error" ? merged.errorCode === "server" : merged.state === "offline" && navigator.onLine !== false;
  if (retryable) {
    retryTimer = setTimeout(fire, BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)]);
    failures++;
  } else {
    failures = 0;
  }
  publish(merged);
  return merged;
}

async function quietStatus(state: "disabled" | "offline"): Promise<SyncStatus> {
  return settle({ state, pending: await outboxSize().catch(() => 0), lastSyncedAt: status.lastSyncedAt, errorCode: null });
}

async function run(): Promise<SyncStatus> {
  const client = getSupabase();
  // No request to the server at all unless sync is allowed (PR-01, PR-03, PR-06, PR-07, PR-28).
  if (!client || !syncAllowed()) return quietStatus("disabled");
  if (navigator.onLine === false) return quietStatus("offline");
  if (engine?.client !== client) engine = { client, ...createSyncEngine(supabaseTransport(client)) };
  const active = engine;
  const exec = async () => {
    publish({ ...status, state: "syncing", errorCode: null });
    return settle(await active.syncNow());
  };
  return "locks" in navigator ? navigator.locks.request("rasa-sync", exec) : exec(); // one sync at a time across tabs
}

export function syncNow(): Promise<SyncStatus> {
  inflight ??= run().finally(() => { inflight = null; });
  return inflight;
}

export function requestSync(): void {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { debounceTimer = undefined; fire(); }, 2_000);
}

export async function setSyncPaused(paused: boolean): Promise<void> {
  await setMeta("paused", paused);
  dispatchEvent(new CustomEvent(EVENTS.syncPaused, { detail: paused }));
  if (paused) {
    clearTimeout(retryTimer);
    clearTimeout(debounceTimer);
    publish({ ...status, state: "disabled", errorCode: null });
  } else {
    fire();
  }
}

export function startSync(): () => void {
  const refreshPending = () => { void outboxSize().then((pending) => publish({ ...status, pending })).catch(() => undefined); };
  const whenVisible = () => { if (document.visibilityState === "visible") fire(); };
  const goneOffline = () => { void quietStatus("offline").catch(() => undefined); };
  addEventListener("online", fire);
  addEventListener("offline", goneOffline);
  addEventListener(EVENTS.entriesChanged, refreshPending);
  document.addEventListener("visibilitychange", whenVisible);
  const interval = setInterval(whenVisible, 5 * 60_000);
  refreshPending();
  fire();
  return () => {
    removeEventListener("online", fire);
    removeEventListener("offline", goneOffline);
    removeEventListener(EVENTS.entriesChanged, refreshPending);
    document.removeEventListener("visibilitychange", whenVisible);
    clearInterval(interval);
    clearTimeout(retryTimer);
    clearTimeout(debounceTimer);
  };
}
