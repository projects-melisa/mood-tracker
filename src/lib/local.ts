// Private store helpers shared by the src/lib modules. Not part of the frozen contract (ARCHITECTURE.md §7): views must not import it.
import type { IDBPTransaction } from "idb";
import { getMeta, openDb, setMeta, wipeLocal, type StoredEntry } from "./db";
import { notifyEntriesChanged } from "./internal";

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
      if (local.updatedAt !== s.updatedAt || (local.deletedAt ?? null) !== (s.deletedAt ?? null)) continue;
      await outbox.delete(s.id);
      const reply = byId.get(s.id);
      if (local.deletedAt != null || reply?.deletedAt != null) { // the delete is confirmed, or the server says it is gone
        await entries.delete(s.id);
        if (reply?.deletedAt != null || local.deletedAt != null) touched++;
        continue;
      }
      if (reply && !sameRow(local, reply)) { await entries.put({ ...reply, deletedAt: null }); touched++; }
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
