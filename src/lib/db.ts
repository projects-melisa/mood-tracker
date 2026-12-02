// Local store: IndexedDB "rasa" v2 (ARCHITECTURE.md §2.1, §7.3). Signatures are frozen.
import { openDB, type IDBPDatabase, type IDBPTransaction } from "idb";
import type { Energy, Mood, Tag } from "../moods";
import type { Lang } from "../i18n";
import { EVENTS, notifyEntriesChanged, sanitizeEntry, sanitizeTags, UUID_RE } from "./internal";

export type Entry = {
  id: string; ts: number; mood: Mood; energy: Energy | null;
  emotions: string[]; tags: string[]; note: string;
  updatedAt: number;
};
export type EntryInput = Omit<Entry, "updatedAt" | "id"> & { id?: string };
/** `syncedAt`: when the server last confirmed this row (a pull or a push reply). Never shown, never sent, never exported. */
export type StoredEntry = Entry & { deletedAt: number | null; syncedAt?: number };

export type Meta = {
  ownerId: string | null;
  pullCursor: string | null;
  lastFullPullAt: number | null;
  settingsDirty: boolean;
  v1ImportedAt: number | null;
  persistAsked: boolean;
  paused: boolean; // PR-28 sync paused
  grantId: number | null; // the consent grant (consents.id) this device's data was last matched against the server under (D21)
};

export type ExportV1 = { app: "rasa"; version: 1; tags?: Tag[]; entries: unknown[] } | unknown[];
/**
 * Version 2 of the export. Parts added later are optional, so older files stay valid and the importer ignores what it does not use:
 * `settings.tz` and `account` (server and signed-in exports), `consentsUnavailable` (signed in, but the consent rows could not be read).
 */
export type ExportV2 = {
  app: "rasa"; version: 2; exportedAt: string; source: "server" | "device";
  account?: { email: string | null };
  settings: { lang: Lang; tz?: string; tags: Tag[]; reminderTimes: string[]; skipIfLogged: boolean };
  entries: (Entry & { createdAt?: string; serverUpdatedAt?: string })[];
  consents: { consentVersion: number; noticeVersion: string; locale: Lang; grantedAt: string; withdrawnAt: string | null }[];
  consentsUnavailable?: true;
  pushDevices: { id: string; createdAt: string; lastSuccessAt: string | null }[];
};

type OutboxRow = { id: string; queuedAt: number };
type Tx = IDBPTransaction<unknown, string[], "readwrite">;

export const DB_NAME = "rasa";
export const DB_VERSION = 2;

/** What the v1 app accepted. Rows that fail it are not migrated. */
function wasValidInV1(x: unknown): x is { ts: number; energy?: number | null; note?: string } {
  const e = x as { id?: unknown; ts?: unknown; mood?: unknown; emotions?: unknown; tags?: unknown } | null;
  return !!e && typeof e.id === "string" && typeof e.ts === "number" && [1, 2, 3, 4, 5].includes(e.mood as number)
    && Array.isArray(e.emotions) && Array.isArray(e.tags);
}

async function upgrade(db: IDBPDatabase<unknown>, oldVersion: number, tx: IDBPTransaction<unknown, string[], "versionchange">) {
  if (oldVersion < 1) db.createObjectStore("entries", { keyPath: "id" }).createIndex("ts", "ts");
  if (oldVersion < 2) {
    db.createObjectStore("outbox", { keyPath: "id" });
    db.createObjectStore("meta");
    const entries = tx.objectStore("entries");
    entries.createIndex("updatedAt", "updatedAt");
    let left = 0;
    for (let cur = await entries.openCursor(); cur; cur = await cur.continue()) {
      const e: unknown = cur.value;
      if (!wasValidInV1(e)) { left++; continue; }
      await cur.update({ ...e, energy: e.energy ?? null, note: e.note ?? "", updatedAt: e.ts, deletedAt: null });
    }
    await tx.objectStore("meta").put(null, "ownerId"); // data on this device belongs to the device, not to an account
    if (left > 0 && import.meta.env.DEV) console.warn(`[rasa] upgrade to v2 left ${left} invalid row(s) untouched and hidden`);
  }
}

let shared: Promise<IDBPDatabase<unknown>> | null = null;

function connect(name: string, onGone: () => void): Promise<IDBPDatabase<unknown>> {
  const opened: Promise<IDBPDatabase<unknown>> = openDB<unknown>(name, DB_VERSION, {
    upgrade: (db, oldVersion, _newVersion, tx) => upgrade(db, oldVersion, tx),
    blocked: () => { dispatchEvent(new Event(EVENTS.dbUpgradeNeeded)); },
    // Another tab wants to upgrade or delete the database: step aside and let the UI ask for a reload.
    blocking: () => {
      onGone();
      void opened.then((db) => db.close());
      dispatchEvent(new Event(EVENTS.dbUpgradeNeeded));
    },
    terminated: onGone,
  });
  return opened;
}

/** The shared connection for "rasa"; any other name opens a separate, uncached connection (used by tests). */
export function openDb(name: string = DB_NAME): Promise<IDBPDatabase<unknown>> {
  if (name !== DB_NAME) return connect(name, () => undefined);
  if (!shared) {
    const forget = () => { if (shared === opened) shared = null; };
    const opened: Promise<IDBPDatabase<unknown>> = connect(DB_NAME, forget);
    opened.catch(forget);
    shared = opened;
  }
  return shared;
}

/** One readwrite transaction: any failure aborts it, so entries and outbox never disagree. */
async function write<T>(stores: string[], fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = (await openDb()).transaction(stores, "readwrite");
  const done = tx.done;
  done.catch(() => undefined); // an abort rejects `done`; the error is reported through fn/await below
  try {
    const out = await fn(tx);
    await done;
    return out;
  } catch (e) {
    try { tx.abort(); } catch { /* the transaction already finished */ }
    throw e;
  }
}

const isLive = (r: StoredEntry) => r.deletedAt == null;
const asEntry = ({ deletedAt: _deletedAt, syncedAt: _syncedAt, ...entry }: StoredEntry): Entry => entry;
const sameContent = (a: StoredEntry, b: StoredEntry) =>
  a.ts === b.ts && a.mood === b.mood && a.energy === b.energy && a.note === b.note && a.updatedAt === b.updatedAt
  && a.deletedAt === b.deletedAt && a.emotions.join("\n") === b.emotions.join("\n") && a.tags.join("\n") === b.tags.join("\n");

/** A stored row as the app may show it: live, and passing the same rules as imports. */
function cleanRow(r: StoredEntry): StoredEntry | null {
  const fields = sanitizeEntry(r);
  if (!fields || !Number.isFinite(r.updatedAt)) return null;
  return { ...fields, updatedAt: r.updatedAt, deletedAt: r.deletedAt ?? null };
}

export async function listEntries(): Promise<Entry[]> {
  const rows = (await (await openDb()).getAllFromIndex("entries", "ts")) as StoredEntry[];
  const out: Entry[] = [];
  for (const r of rows) {
    if (!isLive(r)) continue;
    const clean = cleanRow(r);
    if (clean) out.push(asEntry(clean));
  }
  return out;
}

export async function putLocal(input: EntryInput): Promise<Entry> {
  const id = input.id === undefined ? newId() : await toUuid(input.id);
  const fields = sanitizeEntry({ ...input, id });
  if (!fields) throw new TypeError("invalid entry");
  const entry = await write(["entries", "outbox"], async (tx) => {
    const prev = (await tx.objectStore("entries").get(id)) as StoredEntry | undefined;
    // An entry written by an old import keeps its raw id until it is edited; the edit moves it to the UUID instead of copying it.
    const legacy = input.id !== undefined && input.id !== id ? ((await tx.objectStore("entries").get(input.id)) as StoredEntry | undefined) : undefined;
    if (legacy) {
      await tx.objectStore("entries").delete(input.id!);
      await tx.objectStore("outbox").delete(input.id!);
    }
    const now = Date.now();
    // Strictly newer than what is stored, so LWW (strict >) never drops a quick second edit or an edit after a skewed clock.
    const updatedAt = Math.max(now, (prev?.updatedAt ?? 0) + 1, (legacy?.updatedAt ?? 0) + 1);
    // An edit of what the server already holds is still known to it (and is an edit, not a new entry, when the account is at its limit).
    const row: StoredEntry = { ...fields, updatedAt, deletedAt: null, ...(prev?.syncedAt != null ? { syncedAt: prev.syncedAt } : {}) };
    await tx.objectStore("entries").put(row);
    await tx.objectStore("outbox").put({ id, queuedAt: now } satisfies OutboxRow);
    return asEntry(row);
  });
  notifyEntriesChanged();
  return entry;
}

export async function tombstoneLocal(id: string): Promise<void> {
  const removed = await write(["entries", "outbox", "meta"], async (tx) => {
    const row = (await tx.objectStore("entries").get(id)) as StoredEntry | undefined;
    if (!row || !isLive(row)) return false;
    const owner = (await tx.objectStore("meta").get("ownerId")) as string | null | undefined;
    if (owner == null) {
      // Never belonged to an account, so no server copy exists: nothing to send.
      await tx.objectStore("entries").delete(id);
      await tx.objectStore("outbox").delete(id);
      return true;
    }
    const now = Date.now();
    const stamp = Math.max(now, row.updatedAt + 1);
    const tomb: StoredEntry = { ...row, energy: null, emotions: [], tags: [], note: "", updatedAt: stamp, deletedAt: stamp };
    await tx.objectStore("entries").put(tomb);
    await tx.objectStore("outbox").put({ id, queuedAt: now } satisfies OutboxRow);
    return true;
  });
  if (removed) notifyEntriesChanged();
}

/** The oldest queued rows, at most `limit`. `keep` is applied before the limit, so a long run of rows it rejects does not hide the ones behind. */
export async function readOutbox(limit: number, keep?: (row: StoredEntry) => boolean): Promise<StoredEntry[]> {
  const tx = (await openDb()).transaction(["outbox", "entries"]);
  const queue = ((await tx.objectStore("outbox").getAll()) as OutboxRow[])
    .sort((a, b) => a.queuedAt - b.queuedAt || (a.id < b.id ? -1 : 1));
  const out: StoredEntry[] = [];
  for (const q of queue) {
    if (out.length >= limit) break;
    const row = (await tx.objectStore("entries").get(q.id)) as StoredEntry | undefined;
    if (row && (!keep || keep(row))) out.push(row);
  }
  return out;
}

export async function ackOutbox(acks: { id: string; updatedAt: number }[]): Promise<void> {
  await write(["entries", "outbox"], async (tx) => {
    for (const ack of acks) {
      const row = (await tx.objectStore("entries").get(ack.id)) as StoredEntry | undefined;
      if (row && row.updatedAt !== ack.updatedAt) continue; // edited while the request was in flight: stays queued
      await tx.objectStore("outbox").delete(ack.id);
      if (row && !isLive(row)) await tx.objectStore("entries").delete(ack.id); // the server confirmed the delete
    }
  });
}

export async function applyRemote(rows: StoredEntry[], opts?: { force?: boolean }): Promise<{ changed: number }> {
  let changed = 0;
  await write(["entries", "outbox"], async (tx) => {
    const entries = tx.objectStore("entries"), outbox = tx.objectStore("outbox");
    for (const r of rows) {
      const local = (await entries.get(r.id)) as StoredEntry | undefined;
      if (!isLive(r)) { // a delete wins over everything
        if (local) { await entries.delete(r.id); changed++; }
        await outbox.delete(r.id);
        continue;
      }
      const cleaned = cleanRow(r);
      if (!cleaned) continue;
      const incoming: StoredEntry = { ...cleaned, syncedAt: Date.now() };
      if (local && !opts?.force) {
        const queued = await outbox.get(r.id);
        if (queued && (!isLive(local) || local.updatedAt > incoming.updatedAt)) continue; // the local change wins and will be sent
        if (queued) await outbox.delete(r.id); // superseded by a newer server version
      }
      if (local && sameContent(local, incoming)) {
        if (local.syncedAt == null) await entries.put({ ...local, syncedAt: incoming.syncedAt }); // the server holds it too: now known
        continue;
      }
      await entries.put(incoming);
      changed++;
    }
  });
  if (changed > 0) notifyEntriesChanged();
  return { changed };
}

export async function markAllDirty(): Promise<number> {
  const rows = ((await (await openDb()).getAll("entries")) as StoredEntry[]).filter((r) => isLive(r) && cleanRow(r));
  // Rows created by an old import can carry ids that are not UUIDs; the server would reject the whole batch.
  const remap = new Map<string, string>();
  for (const r of rows) if (!UUID_RE.test(r.id)) remap.set(r.id, await toUuid(r.id));
  const now = Date.now();
  await write(["entries", "outbox"], async (tx) => {
    for (const r of rows) {
      const id = remap.get(r.id) ?? r.id;
      if (id !== r.id) {
        await tx.objectStore("entries").delete(r.id);
        await tx.objectStore("outbox").delete(r.id);
        const clash = (await tx.objectStore("entries").get(id)) as StoredEntry | undefined;
        if (!clash || clash.updatedAt < r.updatedAt) await tx.objectStore("entries").put({ ...r, id });
      }
      await tx.objectStore("outbox").put({ id, queuedAt: now } satisfies OutboxRow);
    }
  });
  if (remap.size > 0) notifyEntriesChanged();
  return rows.length;
}

export async function outboxSize(): Promise<number> {
  return (await openDb()).count("outbox");
}

export async function getMeta<K extends keyof Meta>(key: K): Promise<Meta[K] | undefined> {
  return (await (await openDb()).get("meta", key)) as Meta[K] | undefined;
}
export async function setMeta<K extends keyof Meta>(key: K, value: Meta[K]): Promise<void> {
  await (await openDb()).put("meta", value, key);
}

export async function wipeLocal(): Promise<void> {
  const current = shared;
  shared = null;
  if (current) (await current.catch(() => null))?.close();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    // `blocked` only means another tab still holds a connection; its versionchange handler closes it and the delete goes on.
  });
  notifyEntriesChanged();
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export function parseExport(data: unknown): { entries: EntryInput[]; tags: Tag[]; skipped: number; version: 1 | 2 } {
  let list: unknown[], version: 1 | 2 = 1, rawTags: unknown;
  if (Array.isArray(data)) list = data;
  else if (isObject(data) && Array.isArray(data.entries)) {
    if ((data.app !== undefined && data.app !== "rasa") || (data.version !== undefined && data.version !== 1 && data.version !== 2)) throw new Error("invalid_file");
    version = data.version === 2 ? 2 : 1;
    list = data.entries;
    rawTags = version === 2 ? (isObject(data.settings) ? data.settings.tags : undefined) : data.tags;
  } else throw new Error("invalid_file");

  const entries: EntryInput[] = [];
  let skipped = 0;
  for (const raw of list) {
    const e = sanitizeEntry(raw);
    if (e) entries.push(e); else skipped++;
  }
  return { entries, tags: sanitizeTags(rawTags), skipped, version };
}

export async function toUuid(id: string): Promise<string> {
  if (UUID_RE.test(id)) return id.toLowerCase();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)));
  hash[6] = (hash[6] & 0x0f) | 0x80; // version 8 (custom)
  hash[8] = (hash[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(hash.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const newId = (): string => crypto.randomUUID();
/** Local calendar day, YYYY-MM-DD. */
export function dayKey(ts: number | Date): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
