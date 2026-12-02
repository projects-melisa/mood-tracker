// Check-ins live only on this device, in IndexedDB.
import { openDB, type DBSchema } from "idb";
import type { Energy, Mood } from "./moods";

export type Entry = {
  id: string;
  ts: number; // when the feeling was, ms since epoch
  mood: Mood;
  energy: Energy | null;
  emotions: string[];
  tags: string[]; // tag ids
  note: string;
};

interface Schema extends DBSchema {
  entries: { key: string; value: Entry; indexes: { ts: number } };
}

const db = openDB<Schema>("rasa", 1, {
  upgrade(d) {
    d.createObjectStore("entries", { keyPath: "id" }).createIndex("ts", "ts");
  },
});

export async function allEntries(): Promise<Entry[]> {
  return (await db).getAllFromIndex("entries", "ts");
}
export async function putEntry(e: Entry) {
  await (await db).put("entries", e);
}
export async function deleteEntry(id: string) {
  await (await db).delete("entries", id);
}
export async function clearEntries() {
  await (await db).clear("entries");
}

function valid(x: unknown): x is Entry {
  const e = x as Entry;
  return !!e && typeof e.id === "string" && typeof e.ts === "number" && [1, 2, 3, 4, 5].includes(e.mood)
    && Array.isArray(e.emotions) && Array.isArray(e.tags);
}

export async function importEntries(list: unknown): Promise<number> {
  const items = (Array.isArray(list) ? list : (list as { entries?: unknown[] })?.entries ?? []).filter(valid);
  const tx = (await db).transaction("entries", "readwrite");
  for (const e of items) await tx.store.put({ ...e, energy: e.energy ?? null, note: e.note ?? "" });
  await tx.done;
  return items.length;
}

export const newId = () => crypto.randomUUID();

/** Local calendar day, YYYY-MM-DD. */
export function dayKey(ts: number | Date) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
