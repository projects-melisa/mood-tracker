// Sync between the local store and Supabase (ARCHITECTURE.md §2.3, §2.4, §7.7). Signatures are frozen.
import type { SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import type { Tag } from "../moods";
import { syncAllowed } from "./auth";
import { ackOutbox, applyRemote, getMeta, listEntries, outboxSize, readOutbox, setMeta, type StoredEntry } from "./db";
import { confirmedIds, settlePush } from "./local";
import { bumpEpoch, currentEpoch, syncHeld, trackRun } from "./runstate";
import { EVENTS, fromRemote, isEntryQuota, isServerQuota, normalizePrefs, parseTime, readPrefs, readPrefsUpdatedAt, sanitizeEntry, toIso, writePrefs } from "./internal";
import { getSupabase } from "./supabase";

export type SyncState = "disabled" | "idle" | "syncing" | "offline" | "error";
export type SyncErrorCode = "consent_required" | "auth_expired" | "server" | "quota";
export type SyncStatus = { state: SyncState; pending: number; lastSyncedAt: number | null; errorCode: SyncErrorCode | null; paused: boolean };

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
/** Keyset position: rows strictly after (updatedAt, id), or strictly after updatedAt when id is null. */
export type PullAfter = { updatedAt: string; id: string | null };
export type SyncTransport = {
  pushEntries(rows: RemoteEntry[]): Promise<RemoteEntry[]>;
  pullEntries(after: PullAfter | null, limit: number): Promise<RemoteEntry[]>;
  pushSettings(s: RemoteSettings): Promise<void>;
  pullSettings(): Promise<RemoteSettings | null>;
  /** The id of the consent grant that is active now (D21). Without it a full resync cannot tell that the server data was forgotten and started again. */
  activeGrantId?(): Promise<number | null>;
};

const PUSH_BATCH = 200; // the RPC refuses more
const PAGE = 500;
const MAX_PUSH_BATCHES = 50; // per run, so a stream of edits cannot keep one run going forever
const LOOKBACK_MS = 2 * 60_000; // covers transactions that commit out of order
const FULL_RESYNC_MS = 20 * 86_400_000; // shorter than the 30-day tombstone retention (PR-31)

/** The server has no settings row for this user: consent was withdrawn on another device. */
class ConsentLost extends Error {}
/** The user paused sync, consent changed, or the account changed while a run was under way: stop quietly. */
class RunCancelled extends Error {}
const FETCH_FAILURE = /failed to fetch|load failed|networkerror|network request failed|fetch failed/i;

function toRemote(r: StoredEntry): RemoteEntry {
  const base = { id: r.id, client_updated_at: toIso(r.updatedAt) };
  if (r.deletedAt != null) {
    return { ...base, ts: null, mood: null, energy: null, emotions: [], tags: [], note: "", deleted_at: toIso(r.deletedAt) };
  }
  return { ...base, ts: toIso(r.ts), mood: r.mood, energy: r.energy, emotions: r.emotions, tags: r.tags, note: r.note, deleted_at: null };
}

function classify(e: unknown): "offline" | SyncErrorCode {
  if (e instanceof ConsentLost) return "consent_required";
  const x = (e ?? {}) as { name?: string; status?: number; code?: string };
  if (x.name === "QuotaExceededError" || isServerQuota(e)) return "quota";
  if (x.status === 401 || x.code === "PGRST301" || x.code === "PGRST303") return "auth_expired";
  if (x.status === 403 || x.code === "42501") return "consent_required";
  if (x.status === 0 || navigator.onLine === false || FETCH_FAILURE.test(String((e as { message?: unknown } | null)?.message ?? ""))) return "offline";
  return "server";
}

export function createSyncEngine(transport: SyncTransport, now: () => number = Date.now): { syncNow(): Promise<SyncStatus> } {
  let lastSyncedAt: number | null = null;

  async function push() {
    const tried = new Set<string>(); // id@version: a row the server did not answer for is not resent within this run
    let held: unknown = null; // the entry-quota error of a batch of which some entries had to wait
    let lastQuota: unknown = null;
    let limited = false; // the server has refused this run's entries for the account's limit: only what can free room is worth sending now
    const key = (r: StoredEntry) => `${r.id}@${r.updatedAt}`;
    for (let batches = 0; batches < MAX_PUSH_BATCHES; batches++) {
      // Once at the limit, look through the whole queue for deletes and edits (new entries held back must not hide them).
      const queued = limited
        ? await readOutbox(PUSH_BATCH, (r) => !tried.has(key(r)) && (r.deletedAt != null || r.syncedAt != null))
        : await readOutbox(PUSH_BATCH);
      const batch = queued.filter((r) => !tried.has(key(r)));
      if (batch.length === 0) break;
      for (const r of batch) tried.add(key(r));
      // A row that cannot be sent would make the server refuse the whole batch every time: drop it from the queue.
      const sendable = batch.filter((r) => r.deletedAt != null || sanitizeEntry(r) !== null);
      const unsendable = batch.filter((r) => !sendable.includes(r));
      if (unsendable.length > 0) await ackOutbox(unsendable.map((r) => ({ id: r.id, updatedAt: r.updatedAt })));
      if (sendable.length === 0) continue;

      // At the limit the server refuses a batch that adds live entries or grows them (entry count or bytes), never a tombstone (D24).
      // So a refused batch is tried again smaller, at most twice more, so a person at the limit can still free room:
      // 1. the batch as it is, 2. only deletes and edits of what the server holds, 3. only the deletes.
      // What was left out stays in the queue and the quota error is reported at the end of the run.
      const steps = [sendable];
      for (const smaller of [
        sendable.filter((r) => r.deletedAt != null || r.syncedAt != null),
        sendable.filter((r) => r.deletedAt != null),
      ]) if (smaller.length > 0 && smaller.length < steps[steps.length - 1].length) steps.push(smaller);
      let sent = sendable;
      let reply: RemoteEntry[] | null = null;
      for (const [i, step] of steps.entries()) {
        try {
          reply = await transport.pushEntries(step.map(toRemote));
          sent = step;
          if (i > 0) { held = held ?? lastQuota; limited = true; }
          break;
        } catch (e) {
          if (!isEntryQuota(e)) throw e;
          lastQuota = e;
          if (i === steps.length - 1) { // nothing smaller to try: this batch waits, and the run goes on looking for what can free room
            held = held ?? e;
            limited = true;
          }
        }
      }
      if (!reply) continue;

      // One transaction: rows edited while the request was in flight keep their newer local version and stay queued;
      // the others leave the queue and take the server's version.
      await settlePush(sent, (reply ?? []).map(fromRemote).filter((r): r is StoredEntry => r !== null));
    }
    if (held) throw held; // what could not go is still waiting: say so
  }

  async function pull() {
    const cursor = (await getMeta("pullCursor")) ?? null;
    const cursorMs = parseTime(cursor);
    const lastFull = (await getMeta("lastFullPullAt")) ?? null;
    const full = lastFull === null || cursorMs === null || now() - lastFull > FULL_RESYNC_MS;
    let after: PullAfter | null = full ? null : { updatedAt: toIso(cursorMs! - LOOKBACK_MS), id: null };
    let newest = full ? null : cursor;
    const onServer = new Set<string>(); // every id the server returned, valid or not, deleted or not

    for (;;) {
      const page = await transport.pullEntries(after, PAGE);
      const rows: StoredEntry[] = [];
      for (const r of page) {
        if (typeof r.id === "string") onServer.add(r.id);
        const row = fromRemote(r);
        if (row) rows.push(row);
      }
      await applyRemote(rows);
      const lastRow = page.at(-1);
      const last = lastRow?.updated_at;
      if (last && (newest === null || last > newest)) newest = last;
      if (page.length < PAGE || !lastRow || !last) break;
      // A page that does not move forward would loop forever, and would leave the read incomplete.
      if (after && (last < after.updatedAt || (after.id !== null && last === after.updatedAt && lastRow.id <= after.id))) throw new Error("pull_stalled");
      after = { updatedAt: last, id: lastRow.id };
    }
    if (newest !== null) await setMeta("pullCursor", newest);
    if (!full) return;

    // Only after a complete read (a short last page, no error), and only under the consent grant this device last matched its data
    // against: local rows the server once confirmed, that it no longer has and that are not waiting to be sent, are gone.
    // A row the server never confirmed is the device's own data, whatever the server says now (D21).
    if (!(await pruneAllowed())) return;
    const local = await listEntries();
    const queued = new Set((await readOutbox(Infinity)).map((r) => r.id));
    const confirmed = await confirmedIds();
    const stale = local.filter((e) => !onServer.has(e.id) && !queued.has(e.id) && confirmed.has(e.id));
    if (stale.length > 0) await applyRemote(stale.map((e) => ({ ...e, deletedAt: e.updatedAt })));
    await setMeta("lastFullPullAt", now());
  }

  /** False when another consent grant is active than the one this device's data was matched under: the server data may have been forgotten and restarted. */
  async function pruneAllowed(): Promise<boolean> {
    if (!transport.activeGrantId) return true;
    const recorded = (await getMeta("grantId")) ?? null;
    const active = await transport.activeGrantId();
    if (active !== null && active === recorded) return true;
    if (active !== null) dispatchEvent(new Event(EVENTS.consentCheck)); // the account module matches this device against the server again
    return false;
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
    if (e instanceof RunCancelled) return { state: "disabled", pending: await outboxSize().catch(() => 0), lastSyncedAt, errorCode: null, paused: false };
    const kind = classify(e);
    if (kind === "consent_required") dispatchEvent(new Event(EVENTS.consentCheck));
    const pending = await outboxSize().catch(() => 0);
    return kind === "offline"
      ? { state: "offline", pending, lastSyncedAt, errorCode: null, paused: false }
      : { state: "error", pending, lastSyncedAt, errorCode: kind, paused: false };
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
        return { state: "idle", pending: await outboxSize(), lastSyncedAt, errorCode: null, paused: false };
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
    async pullEntries(after, limit) {
      return rows(await call(() => {
        let q = client.from("entries").select(ENTRY_COLUMNS);
        if (after !== null && after.id === null) q = q.gt("updated_at", after.updatedAt);
        // Values are quoted: timestamps contain ':' '.' '+', which are reserved in PostgREST's filter syntax.
        else if (after !== null) q = q.or(`updated_at.gt."${after.updatedAt}",and(updated_at.eq."${after.updatedAt}",id.gt."${after.id}")`);
        return q.order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(limit);
      }));
    },
    async pushSettings(s) {
      const { updated_at: _updatedAt, ...columns } = s;
      // Last write wins: the server applies it only if its own copy is older.
      await call(() => client.from("user_settings").update(columns).lt("client_updated_at", s.client_updated_at));
    },
    async activeGrantId() {
      const data = await call(() => client.from("consents").select("id").is("withdrawn_at", null).order("id", { ascending: false }).limit(1));
      const id = Array.isArray(data) ? (data[0] as { id?: unknown } | undefined)?.id : undefined;
      return typeof id === "number" ? id : null;
    },
    async pullSettings() {
      return (await call(() => client.from("user_settings").select(SETTINGS_COLUMNS).maybeSingle())) as RemoteSettings | null;
    },
  };
}

/** Every request is checked before it is sent and again before its answer is used, so a pause or an account change stops the run. */
function guarded(inner: SyncTransport, isCurrent: () => boolean): SyncTransport {
  const check = async () => { if (!isCurrent() || (await storedPause())) throw new RunCancelled(); };
  const wrap = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    await check();
    const out = await fn(...args);
    await check();
    return out;
  };
  return {
    pushEntries: wrap(inner.pushEntries),
    pullEntries: wrap(inner.pullEntries),
    pushSettings: wrap(inner.pushSettings),
    pullSettings: wrap(inner.pullSettings),
    ...(inner.activeGrantId ? { activeGrantId: wrap(inner.activeGrantId) } : {}),
  };
}

// ------------------------------------------------------------------ the app-wide sync service

let status: SyncStatus = { state: "disabled", pending: 0, lastSyncedAt: null, errorCode: null, paused: false };
let pausedNow = false;
let pauseWrites = 0; // setSyncPaused calls in progress here: until the stored value catches up it must not be mistaken for another tab's choice
let pauseChannel: BroadcastChannel | null | undefined;
const channel = () => (pauseChannel === undefined ? (pauseChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("rasa") : null) : pauseChannel);
let pauseChanges = 0; // counts the user's own pause/resume, so a slow read of the stored choice cannot overwrite a newer one
let inflightEpoch = 0;
let listening = false;
const subscribers = new Set<() => void>();

function publish(next: SyncStatus) {
  if (next.state === status.state && next.pending === status.pending && next.lastSyncedAt === status.lastSyncedAt && next.errorCode === status.errorCode && next.paused === status.paused) return;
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

const fire = () => { void syncNow().catch(() => undefined); };

/** Records the result and plans the retry: network and server errors back off, anything that needs the user does not. */
function settle(next: SyncStatus): SyncStatus {
  const merged = { ...next, paused: pausedNow, lastSyncedAt: next.lastSyncedAt ?? status.lastSyncedAt };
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

/**
 * The pause as stored in IndexedDB, which every tab shares. If another tab changed it, this tab learns it here: the window
 * event updates auth and the status, so nothing is sent on the strength of an out-of-date flag (PR-28).
 */
async function storedPause(): Promise<boolean> {
  let stored: boolean;
  try {
    stored = (await getMeta("paused")) === true;
  } catch {
    return true; // cannot tell: the safe answer is "paused", so nothing is sent (PR-28)
  }
  if (pauseWrites === 0 && stored !== pausedNow) dispatchEvent(new CustomEvent(EVENTS.syncPaused, { detail: stored }));
  return stored;
}

async function quietStatus(state: "disabled" | "offline"): Promise<SyncStatus> {
  return settle({ state, pending: await outboxSize().catch(() => 0), lastSyncedAt: status.lastSyncedAt, errorCode: null, paused: pausedNow });
}

async function run(): Promise<SyncStatus> {
  const client = getSupabase();
  // No request to the server at all unless sync is allowed (PR-01, PR-03, PR-06, PR-07, PR-28).
  if (!client || !syncAllowed() || syncHeld()) return quietStatus("disabled");
  if (navigator.onLine === false) return quietStatus("offline");
  listenForChanges();
  let mine = currentEpoch();
  const isCurrent = () => currentEpoch() === mine && !syncHeld() && getSupabase() === client && syncAllowed();
  const active = createSyncEngine(guarded(supabaseTransport(client), isCurrent));
  const exec = async () => {
    // Waiting for the lock can take long (another tab is syncing); what was true when we queued may not be true now.
    if (!isCurrent() || (await storedPause())) return quietStatus("disabled");
    mine = currentEpoch(); // learning another tab's resume just now is not a reason to cancel this run
    publish({ ...status, state: "syncing", errorCode: null });
    return settle(await active.syncNow());
  };
  return "locks" in navigator ? navigator.locks.request("rasa-sync", exec) : exec(); // one sync at a time across tabs
}

function listenForChanges() {
  if (listening) return;
  listening = true;
  addEventListener(EVENTS.authChanged, () => { bumpEpoch(); });
  addEventListener(EVENTS.syncPaused, (e) => {
    // The pause changed somewhere else (another tab, or the account was deleted): follow it. Our own change already set the flag.
    const paused = (e as CustomEvent<boolean>).detail === true;
    if (paused === pausedNow) return;
    pausedNow = paused;
    bumpEpoch();
    publish(paused ? { ...status, state: "disabled", errorCode: null, paused: true } : { ...status, paused: false });
    if (!paused) fire();
  });
  channel()?.addEventListener("message", (e) => {
    const m = e.data as { type?: unknown; paused?: unknown } | null;
    if (m?.type === "sync-paused" && typeof m.paused === "boolean") dispatchEvent(new CustomEvent(EVENTS.syncPaused, { detail: m.paused }));
  });
}

export function syncNow(): Promise<SyncStatus> {
  // A run that began before a pause, resume or account change is being cancelled: wait for it, then start a fresh one.
  if (inflight && inflightEpoch !== currentEpoch()) return inflight.then(() => syncNow());
  if (!inflight) {
    inflightEpoch = currentEpoch();
    inflight = run().finally(() => { inflight = null; });
    trackRun(inflight);
  }
  return inflight;
}

export function requestSync(): void {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { debounceTimer = undefined; fire(); }, 2_000);
}

export async function setSyncPaused(paused: boolean): Promise<void> {
  bumpEpoch();
  pauseWrites++;
  try {
    pausedNow = paused;
    pauseChanges++;
    publish({ ...status, paused });
    await setMeta("paused", paused);
    channel()?.postMessage({ type: "sync-paused", paused }); // the other tabs
    dispatchEvent(new CustomEvent(EVENTS.syncPaused, { detail: paused })); // auth, and listeners in this tab
  } finally {
    pauseWrites--;
  }
  if (paused) {
    clearTimeout(retryTimer);
    clearTimeout(debounceTimer);
    publish({ ...status, state: "disabled", errorCode: null, paused: true });
  } else {
    fire();
  }
}

export function startSync(): () => void {
  const refreshPending = () => { void outboxSize().then((pending) => publish({ ...status, pending })).catch(() => undefined); };
  const whenVisible = () => {
    if (document.visibilityState !== "visible") return;
    void storedPause(); // a pause or resume made in another tab, in a browser without BroadcastChannel
    fire();
  };
  const goneOffline = () => { void quietStatus("offline").catch(() => undefined); };
  listenForChanges();
  const seen = pauseChanges;
  void getMeta("paused").then((v) => { if (pauseChanges === seen) { pausedNow = v === true; publish({ ...status, paused: pausedNow }); } }).catch(() => undefined);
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
