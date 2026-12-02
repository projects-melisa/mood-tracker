// Private store helpers shared by the src/lib modules. Not part of the frozen contract (ARCHITECTURE.md §7): views must not import it.
import type { IDBPTransaction } from "idb";
import { getMeta, openDb, setMeta, wipeLocal, type StoredEntry } from "./db";
import { notifyEntriesChanged, sanitizeEntry } from "./internal";

export type Tx = IDBPTransaction<unknown, string[], "readwrite">;

/** One readwrite transaction: any failure aborts it, so the stores never disagree. */
export async function transact<T>(stores: string[], fn: (tx: Tx) => Promise<T>): Promise<T> {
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

const sameRow = (a: StoredEntry, b: StoredEntry) =>
  a.ts === b.ts && a.mood === b.mood && a.energy === b.energy && a.note === b.note && a.updatedAt === b.updatedAt
  && a.emotions.join("\n") === b.emotions.join("\n") && a.tags.join("\n") === b.tags.join("\n");

/**
 * The server answered a push. For each row that was sent, in ONE transaction: if the local row is still the version that
 * was sent, take it off the queue and adopt the server's version of it; if it changed meanwhile (an edit in this tab or another),
 * leave both the row and its queue entry alone so the newer version goes out next.
 */
export async function settlePush(sent: StoredEntry[], replies: StoredEntry[]): Promise<void> {
  const byId = new Map(replies.map((r) => [r.id, r]));
  const changed = await transact(["entries", "outbox"], async (tx) => {
    const entries = tx.objectStore("entries"), outbox = tx.objectStore("outbox");
    let touched = 0;
    for (const s of sent) {
      const local = (await entries.get(s.id)) as StoredEntry | undefined;
      if (!local) { await outbox.delete(s.id); continue; } // wiped meanwhile
      if (!sameRow(local, s) || (local.deletedAt ?? null) !== (s.deletedAt ?? null)) continue;
      const reply = byId.get(s.id);
      if (!reply) continue; // no answer for this row: it stays queued
      await outbox.delete(s.id);
      if (local.deletedAt != null || reply.deletedAt != null) { // the delete is confirmed, or the server says it is gone
        await entries.delete(s.id);
        touched++;
        continue;
      }
      const syncedAt = Date.now();
      if (!sameRow(local, reply)) { await entries.put({ ...reply, deletedAt: null, syncedAt }); touched++; }
      else if (local.syncedAt == null) await entries.put({ ...local, syncedAt }); // the reply confirms it
    }
    return touched;
  });
  if (changed > 0) notifyEntriesChanged();
}

/** Deletes the local database but keeps the user's "pause sync" choice (PR-28): a wipe is not a resume. */
export async function wipeKeepingPause(): Promise<void> {
  const paused = (await getMeta("paused")) === true;
  await wipeLocal();
  if (paused) await setMeta("paused", true);
}

/** Ids of the rows the server has confirmed at some point (the only rows a full resync may remove). */
export async function confirmedIds(): Promise<Set<string>> {
  const rows = (await (await openDb()).getAll("entries")) as StoredEntry[];
  return new Set(rows.filter((r) => r.syncedAt != null).map((r) => r.id));
}

/** How many live check-ins no server is known to hold: what an "upload this device's data?" question is about. */
export async function unconfirmedCount(): Promise<number> {
  const rows = (await (await openDb()).getAll("entries")) as StoredEntry[];
  return rows.filter((r) => r.deletedAt == null && r.syncedAt == null && sanitizeEntry(r) !== null).length;
}

/**
 * Matches this device against the ids the server holds for the account: rows the server has are confirmed, the others lose
 * any confirmation. Returns how many live rows exist only here and are not waiting in the queue.
 */
export async function matchServerIds(serverIds: ReadonlySet<string>): Promise<number> {
  return transact(["entries", "outbox"], async (tx) => {
    const entries = tx.objectStore("entries"), outbox = tx.objectStore("outbox");
    const now = Date.now();
    let deviceOnly = 0;
    for (const r of (await entries.getAll()) as StoredEntry[]) {
      if (serverIds.has(r.id)) {
        if (r.syncedAt == null) await entries.put({ ...r, syncedAt: now });
        continue;
      }
      if (r.syncedAt != null) { const { syncedAt: _gone, ...rest } = r; await entries.put(rest); }
      if (r.deletedAt == null && sanitizeEntry(r) !== null && !(await outbox.get(r.id))) deviceOnly++;
    }
    return deviceOnly;
  });
}

/**
 * The account no longer holds this device's data (consent withdrawn, or the server data forgotten): the entries stay, nothing
 * confirms them any more (unless the caller has just matched them against the server), and the device owns them again. One transaction, so no half-detached state is ever visible.
 */
export async function detachFromAccount(opts: { keepConfirmations: boolean } = { keepConfirmations: false }): Promise<void> {
  await transact(["entries", "meta"], async (tx) => {
    const entries = tx.objectStore("entries"), meta = tx.objectStore("meta");
    if (!opts.keepConfirmations) {
      for (const r of (await entries.getAll()) as StoredEntry[]) {
        if (r.syncedAt == null) continue;
        const { syncedAt: _gone, ...rest } = r;
        await entries.put(rest);
      }
    }
    await meta.put(null, "ownerId");
    await meta.put(null, "pullCursor");
    await meta.put(null, "lastFullPullAt");
    await meta.put(null, "grantId");
  });
  notifyEntriesChanged();
}
