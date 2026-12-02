import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ackOutbox, applyRemote, dayKey, DB_NAME, DB_VERSION, getMeta, listEntries, markAllDirty, newId, openDb, outboxSize,
  putLocal, readOutbox, setMeta, toUuid, tombstoneLocal, wipeLocal, type EntryInput, type StoredEntry,
} from "../../../src/lib/db";
import { confirmedIds } from "../../../src/lib/local";

const T0 = Date.UTC(2026, 10, 20, 3, 0); // 2026-11-20T10:00 in Asia/Jakarta
const input = (over: Partial<EntryInput> = {}): EntryInput => ({ ts: T0, mood: 4, energy: 2, emotions: ["calm"], tags: ["work"], note: "hi", ...over });
const stored = (over: Partial<StoredEntry> = {}): StoredEntry => ({
  id: newId(), ts: T0, mood: 4, energy: 2, emotions: ["calm"], tags: ["work"], note: "hi", updatedAt: T0, deletedAt: null, ...over,
});

/** Writes rows straight into the object stores, bypassing the module (to set up legacy or hostile data). */
async function rawPut(store: "entries" | "outbox", value: unknown) {
  await (await openDb()).put(store, value);
}

beforeEach(async () => { await wipeLocal(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("openDb and the v1 to v2 upgrade", () => {
  it("is version 2 of the database named rasa", () => {
    expect([DB_NAME, DB_VERSION]).toEqual(["rasa", 2]);
  });

  it("creates entries, outbox and meta with the ts and updatedAt indexes on a fresh install", async () => {
    const db = await openDb();
    expect([...db.objectStoreNames].sort()).toEqual(["entries", "meta", "outbox"]);
    expect([...db.transaction("entries").store.indexNames].sort()).toEqual(["ts", "updatedAt"]);
    expect(db.version).toBe(2);
  });

  it("keeps every v1 entry and adds updatedAt, deletedAt, energy and note", async () => {
    const v1 = await openDB("rasa", 1, { upgrade: (d) => { d.createObjectStore("entries", { keyPath: "id" }).createIndex("ts", "ts"); } });
    const a = { id: "11111111-1111-4111-8111-111111111111", ts: T0, mood: 3, energy: 1, emotions: ["calm"], tags: ["work"], note: "n" };
    const b = { id: "22222222-2222-4222-8222-222222222222", ts: T0 + 1000, mood: 5, emotions: [], tags: [] }; // no energy, no note
    await v1.put("entries", a); await v1.put("entries", b);
    v1.close();

    const db = await openDb();
    const rows = await db.getAll("entries");
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === a.id)).toEqual({ ...a, updatedAt: a.ts, deletedAt: null });
    expect(rows.find((r) => r.id === b.id)).toEqual({ ...b, energy: null, note: "", updatedAt: b.ts, deletedAt: null });
    expect((await listEntries()).map((e) => e.id)).toEqual([a.id, b.id]);
    expect(await getMeta("ownerId")).toBeNull();
    expect(await outboxSize()).toBe(0);
    expect((await db.getAllFromIndex("entries", "updatedAt")).length).toBe(2);
  });

  it("leaves a row that was already invalid in v1 untouched, hides it, and counts it in a dev log", async () => {
    const v1 = await openDB("rasa", 1, { upgrade: (d) => { d.createObjectStore("entries", { keyPath: "id" }).createIndex("ts", "ts"); } });
    const bad = { id: "bad", ts: T0, mood: 9, emotions: [], tags: [] };
    await v1.put("entries", bad);
    v1.close();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const db = await openDb();
    expect(await db.get("entries", "bad")).toEqual(bad);
    expect(await listEntries()).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("1"));
  });

  it("editing an entry that has a legacy (non-UUID) id replaces it instead of duplicating it", async () => {
    const v1 = await openDB("rasa", 1, { upgrade: (d) => { d.createObjectStore("entries", { keyPath: "id" }).createIndex("ts", "ts"); } });
    await v1.put("entries", { id: "legacy-1", ts: T0, mood: 3, emotions: [], tags: [], note: "old" });
    v1.close();
    expect(await listEntries()).toHaveLength(1);

    const edited = await putLocal({ id: "legacy-1", ts: T0, mood: 4, energy: null, emotions: [], tags: [], note: "edited" });
    const list = await listEntries();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: await toUuid("legacy-1"), note: "edited" });
    expect(edited.id).toBe(await toUuid("legacy-1"));
    expect(edited.updatedAt).toBeGreaterThan(T0);
    expect(await (await openDb()).get("entries", "legacy-1")).toBeUndefined();
    expect((await readOutbox(10)).map((r) => r.id)).toEqual([edited.id]);
  });

  it("closes the connection and announces it when another tab needs to upgrade or delete", async () => {
    const seen = vi.fn();
    addEventListener("rasa:db-upgrade-needed", seen);
    await openDb();
    await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase("rasa"); r.onsuccess = () => resolve(); });
    removeEventListener("rasa:db-upgrade-needed", seen);
    expect(seen).toHaveBeenCalled();
    expect(await listEntries()).toEqual([]); // reopens a fresh database instead of using the closed handle
  });
});

describe("putLocal", () => {
  it("writes the entry and its outbox row, assigns a UUID, and stamps updatedAt", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0 + 5000);
    const e = await putLocal(input());
    expect(e.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(e.updatedAt).toBe(T0 + 5000);
    expect(await listEntries()).toEqual([e]);
    const out = await readOutbox(10);
    expect(out.map((r) => [r.id, r.updatedAt, r.deletedAt])).toEqual([[e.id, e.updatedAt, null]]);
  });

  it("keeps a caller-supplied UUID and replaces the entry on edit, with one outbox row", async () => {
    const id = newId();
    const first = await putLocal(input({ id, mood: 2 }));
    const second = await putLocal(input({ id, mood: 5, note: "better" }));
    expect(second.id).toBe(id);
    expect(second.updatedAt).toBeGreaterThan(first.updatedAt);
    expect(await listEntries()).toEqual([second]);
    expect(await outboxSize()).toBe(1);
  });

  it("makes updatedAt strictly increase even when two edits land in the same millisecond", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
    const id = newId();
    const a = await putLocal(input({ id }));
    const b = await putLocal(input({ id, note: "x" }));
    expect(b.updatedAt).toBe(a.updatedAt + 1);
  });

  it("wins over a server version stamped in the future (clock skew)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
    const id = newId();
    await applyRemote([stored({ id, updatedAt: T0 + 120_000 })]);
    const e = await putLocal(input({ id }));
    expect(e.updatedAt).toBe(T0 + 120_000 + 1);
  });

  it("maps a non-UUID id to the deterministic UUID", async () => {
    const e = await putLocal(input({ id: "legacy-1" }));
    expect(e.id).toBe(await toUuid("legacy-1"));
  });

  it.each([
    ["note that is not a string", { note: { text: "x" } }],
    ["energy outside 1..3", { energy: 9 }],
    ["mood outside 1..5", { mood: 7 }],
    ["infinite ts", { ts: Infinity }],
    ["ts before the server minimum", { ts: 1 }],
    ["tags with a non-string", { tags: [1] }],
    ["a note over 2000 characters", { note: "x".repeat(2001) }],
  ])("rejects %s and writes nothing", async (_name, over) => {
    await expect(putLocal(input(over as Partial<EntryInput>))).rejects.toThrow();
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(0);
  });

  it("is atomic: if the outbox write fails the entry is not stored either", async () => {
    const real = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof real>) {
      if (this.name === "outbox") throw new DOMException("boom", "DataError");
      return real.apply(this, args);
    });
    await expect(putLocal(input())).rejects.toThrow("boom");
    vi.restoreAllMocks();
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(0);
  });

  it("announces the change in this tab", async () => {
    const seen = vi.fn();
    addEventListener("rasa:entries-changed", seen);
    await putLocal(input());
    removeEventListener("rasa:entries-changed", seen);
    expect(seen).toHaveBeenCalled();
  });
});

describe("listEntries", () => {
  it("returns live entries ordered by ts, whatever the insertion order, without storage-only fields", async () => {
    const c = await putLocal(input({ ts: T0 + 2000 })), a = await putLocal(input({ ts: T0 })), b = await putLocal(input({ ts: T0 + 1000 }));
    const list = await listEntries();
    expect(list.map((e) => e.id)).toEqual([a.id, b.id, c.id]);
    expect(list[0]).not.toHaveProperty("deletedAt");
  });

  it("never returns a row that fails validation (e.g. a note stored as an object by the old import)", async () => {
    const ok = await putLocal(input());
    await rawPut("entries", stored({ id: newId(), note: { text: "x" } as unknown as string, ts: T0 + 1 }));
    await rawPut("entries", stored({ id: newId(), energy: 9 as never, ts: T0 + 2 }));
    expect((await listEntries()).map((e) => e.id)).toEqual([ok.id]);
  });
});

describe("tombstoneLocal", () => {
  it("on an account-owned device keeps a content-free tombstone and queues it", async () => {
    await setMeta("ownerId", "user-1");
    const e = await putLocal(input({ note: "private", emotions: ["sad"], tags: ["work"] }));
    await ackOutbox([{ id: e.id, updatedAt: e.updatedAt }]);
    await tombstoneLocal(e.id);
    expect(await listEntries()).toEqual([]);
    const [t] = await readOutbox(10);
    expect(t).toMatchObject({ id: e.id, note: "", emotions: [], tags: [], energy: null });
    expect(t.deletedAt).toBeGreaterThan(0);
    expect(t.updatedAt).toBe(t.deletedAt);
  });

  it("on a device that never belonged to an account deletes the row and its outbox entry outright", async () => {
    const e = await putLocal(input());
    await tombstoneLocal(e.id);
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(0);
    expect(await (await openDb()).get("entries", e.id)).toBeUndefined();
  });

  it("ignores an unknown id and leaves other entries alone", async () => {
    const e = await putLocal(input());
    await tombstoneLocal(newId());
    expect((await listEntries()).map((x) => x.id)).toEqual([e.id]);
  });
});

describe("outbox", () => {
  it("readOutbox returns the oldest queued entries first, up to the limit", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) { vi.setSystemTime(T0 + i * 1000); ids.push((await putLocal(input({ ts: T0 + 10_000 - i }))).id); }
    expect((await readOutbox(3)).map((r) => r.id)).toEqual(ids.slice(0, 3));
  });

  it("ackOutbox removes only entries whose updatedAt is unchanged since they were sent", async () => {
    const a = await putLocal(input()), b = await putLocal(input({ ts: T0 + 1 }));
    const b2 = await putLocal(input({ id: b.id, note: "edited while the request was in flight" }));
    await ackOutbox([{ id: a.id, updatedAt: a.updatedAt }, { id: b.id, updatedAt: b.updatedAt }]);
    expect((await readOutbox(10)).map((r) => [r.id, r.updatedAt])).toEqual([[b.id, b2.updatedAt]]);
  });

  it("ackOutbox physically deletes a confirmed tombstone", async () => {
    await setMeta("ownerId", "user-1");
    const e = await putLocal(input());
    await tombstoneLocal(e.id);
    const [t] = await readOutbox(10);
    await ackOutbox([{ id: t.id, updatedAt: t.updatedAt }]);
    expect(await outboxSize()).toBe(0);
    expect(await (await openDb()).get("entries", e.id)).toBeUndefined();
  });
});

describe("applyRemote", () => {
  it("inserts new rows and reports how many changed; re-applying the same rows changes nothing", async () => {
    const rows = [stored(), stored({ ts: T0 + 1 })];
    expect(await applyRemote(rows)).toEqual({ changed: 2 });
    expect(await applyRemote(rows)).toEqual({ changed: 0 });
    expect(await listEntries()).toHaveLength(2);
    expect(await outboxSize()).toBe(0);
  });

  it("a pulled row confirms the server holds it, whether it is new or identical to what is stored (review R5-3)", async () => {
    const fresh = stored();
    const same = stored({ ts: T0 + 1 });
    await rawPut("entries", same); // already on the device, never confirmed
    await applyRemote([fresh, same]);
    expect(await confirmedIds()).toEqual(new Set([fresh.id, same.id]));
  });

  it("a pulled row older than a queued local edit is ignored (local wins and will be sent)", async () => {
    const local = await putLocal(input({ note: "mine" }));
    const out = await applyRemote([stored({ id: local.id, note: "theirs", updatedAt: local.updatedAt - 1 })]);
    expect(out.changed).toBe(0);
    expect((await listEntries())[0].note).toBe("mine");
    expect(await outboxSize()).toBe(1);
  });

  it("a pulled row newer than a queued local edit replaces it and drops the stale outbox row", async () => {
    const local = await putLocal(input({ note: "mine" }));
    await applyRemote([stored({ id: local.id, note: "theirs", updatedAt: local.updatedAt + 10 })]);
    expect((await listEntries())[0].note).toBe("theirs");
    expect(await outboxSize()).toBe(0);
  });

  it("force makes the server version win even over a newer local row", async () => {
    const local = await putLocal(input({ note: "mine" }));
    await applyRemote([stored({ id: local.id, note: "server", updatedAt: local.updatedAt - 1 })], { force: true });
    const [e] = await listEntries();
    expect([e.note, e.updatedAt]).toEqual(["server", local.updatedAt - 1]);
  });

  it("a deleted row removes the local row and its outbox entry, whatever the timestamps", async () => {
    const local = await putLocal(input());
    const tomb = stored({ id: local.id, updatedAt: local.updatedAt - 5000, deletedAt: local.updatedAt - 5000 });
    expect(await applyRemote([tomb])).toEqual({ changed: 1 });
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(0);
  });

  it("does not resurrect an entry whose local delete is still waiting to be sent", async () => {
    await setMeta("ownerId", "user-1");
    const e = await putLocal(input());
    await tombstoneLocal(e.id);
    await applyRemote([stored({ id: e.id, updatedAt: Date.now() + 60_000 })]);
    expect(await listEntries()).toEqual([]);
    expect((await readOutbox(10)).map((r) => r.id)).toEqual([e.id]);
  });

  it("skips server rows that fail validation (BUG-03..06 for data from the server)", async () => {
    const ok = stored();
    const out = await applyRemote([
      stored({ note: { text: "x" } as unknown as string }), stored({ energy: 9 as never }),
      stored({ tags: [1] as never }), stored({ ts: Infinity }), ok,
    ]);
    expect(out.changed).toBe(1);
    expect((await listEntries()).map((e) => e.id)).toEqual([ok.id]);
  });

  it("announces the change only when something changed", async () => {
    const rows = [stored()];
    await applyRemote(rows);
    const seen = vi.fn();
    addEventListener("rasa:entries-changed", seen);
    await applyRemote(rows);
    expect(seen).not.toHaveBeenCalled();
    await applyRemote([stored()]);
    removeEventListener("rasa:entries-changed", seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe("markAllDirty", () => {
  it("queues every live entry (not tombstones) and returns the count", async () => {
    await setMeta("ownerId", "user-1");
    const a = await putLocal(input()), b = await putLocal(input({ ts: T0 + 1 })), c = await putLocal(input({ ts: T0 + 2 }));
    await ackOutbox([a, b, c].map((e) => ({ id: e.id, updatedAt: e.updatedAt })));
    await tombstoneLocal(c.id);
    const [tomb] = await readOutbox(10);
    await ackOutbox([{ id: tomb.id, updatedAt: tomb.updatedAt }]);
    expect(await outboxSize()).toBe(0);

    expect(await markAllDirty()).toBe(2);
    expect((await readOutbox(10)).map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("re-keys a legacy non-UUID id to its deterministic UUID, so the server never sees it", async () => {
    await rawPut("entries", stored({ id: "x1" }));
    expect(await markAllDirty()).toBe(1);
    const uuid = await toUuid("x1");
    expect((await listEntries()).map((e) => e.id)).toEqual([uuid]);
    expect((await readOutbox(10)).map((r) => r.id)).toEqual([uuid]);
    expect(await (await openDb()).get("entries", "x1")).toBeUndefined();
  });
});

describe("meta", () => {
  it("returns undefined for a key that was never set and round-trips values", async () => {
    expect(await getMeta("pullCursor")).toBeUndefined();
    await setMeta("pullCursor", "2026-12-02T00:00:00.000Z");
    await setMeta("paused", true);
    expect(await getMeta("pullCursor")).toBe("2026-12-02T00:00:00.000Z");
    expect(await getMeta("paused")).toBe(true);
  });
});

describe("wipeLocal", () => {
  it("deletes the whole database, including meta and outbox", async () => {
    await setMeta("ownerId", "user-1");
    await putLocal(input());
    await wipeLocal();
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain("rasa");
    expect(await listEntries()).toEqual([]);
    expect(await getMeta("ownerId")).toBeNull(); // a fresh database again
  });
});

describe("toUuid", () => {
  it("returns a UUID as it is (lower-cased) and maps anything else deterministically", async () => {
    const u = "AAAAAAAA-1111-4111-8111-111111111111";
    expect(await toUuid(u)).toBe(u.toLowerCase());
    const a = await toUuid("legacy-id"), b = await toUuid("legacy-id");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await toUuid("legacy-id-2")).not.toBe(a);
  });

  it("never returns a UUID for different inputs that look alike", async () => {
    expect(await toUuid("1")).not.toBe(await toUuid("01"));
  });
});

describe("dayKey (unchanged behavior)", () => {
  it("formats the local day", () => {
    expect(dayKey(new Date(2026, 0, 5, 9))).toBe("2026-01-05");
  });
});
