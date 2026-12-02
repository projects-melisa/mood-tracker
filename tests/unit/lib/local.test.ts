import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMeta, listEntries, openDb, outboxSize, putLocal, setMeta, tombstoneLocal, wipeLocal, type StoredEntry } from "../../../src/lib/db";
import { confirmedIds, settlePush, wipeKeepingPause } from "../../../src/lib/local";

const T = Date.UTC(2026, 11, 2);
const input = { ts: T, mood: 3 as const, energy: null, emotions: [], tags: [], note: "v1" };
const reply = (row: StoredEntry, over: Partial<StoredEntry> = {}): StoredEntry => ({ ...row, ...over });
const stored = async (id: string) => (await (await openDb()).get("entries", id)) as StoredEntry | undefined;

beforeEach(async () => { await wipeLocal(); });

describe("settlePush", () => {
  it("an unchanged row leaves the queue and takes the server's version", async () => {
    const e = await putLocal(input);
    const sent = (await (await openDb()).get("entries", e.id)) as StoredEntry;
    await settlePush([sent], [reply(sent, { note: "server says", updatedAt: sent.updatedAt + 5 })]);
    expect(await outboxSize()).toBe(0);
    expect((await listEntries())[0]).toMatchObject({ note: "server says", updatedAt: sent.updatedAt + 5 });
  });

  it("a reply that equals the row confirms it, with no pull needed (review R5-3)", async () => {
    const e = await putLocal(input);
    const sent = (await stored(e.id))!;
    expect(await confirmedIds()).toEqual(new Set());
    await settlePush([sent], [reply(sent)]);
    expect(await confirmedIds()).toEqual(new Set([e.id]));
    expect(await outboxSize()).toBe(0);
  });

  it("a reply that differs from the row confirms the server's version", async () => {
    const e = await putLocal(input);
    const sent = (await stored(e.id))!;
    await settlePush([sent], [reply(sent, { note: "server says", updatedAt: sent.updatedAt + 5 })]);
    expect(await confirmedIds()).toEqual(new Set([e.id]));
  });

  it("a row edited after it was sent keeps its edit and stays queued, and the old reply is not applied", async () => {
    const e = await putLocal(input);
    const sent = (await stored(e.id))!;
    await putLocal({ ...input, id: e.id, note: "v2" });
    await settlePush([sent], [reply(sent)]);
    expect((await listEntries())[0].note).toBe("v2");
    expect(await outboxSize()).toBe(1);
  });

  it("a row deleted after it was sent stays a queued tombstone", async () => {
    await setMeta("ownerId", "user-1");
    const e = await putLocal(input);
    const sent = (await stored(e.id))!;
    await tombstoneLocal(e.id);
    await settlePush([sent], [reply(sent)]);
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(1);
    expect((await stored(e.id))!.deletedAt).not.toBeNull();
  });

  it("a confirmed delete removes the tombstone and the queue entry", async () => {
    await setMeta("ownerId", "user-1");
    const e = await putLocal(input);
    await tombstoneLocal(e.id);
    const sent = (await stored(e.id))!;
    await settlePush([sent], [reply(sent)]);
    expect(await stored(e.id)).toBeUndefined();
    expect(await outboxSize()).toBe(0);
  });

  it("a server tombstone for an unchanged row removes it", async () => {
    const e = await putLocal(input);
    const sent = (await stored(e.id))!;
    await settlePush([sent], [reply(sent, { deletedAt: sent.updatedAt + 1 })]);
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(0);
  });

  it("a row whose content differs from what was sent is treated as edited, even with the same updatedAt", async () => {
    const e = await putLocal(input);
    const sent = (await stored(e.id))!;
    await (await openDb()).put("entries", { ...sent, note: "changed behind our back" });
    await settlePush([sent], [reply(sent, { note: "server" })]);
    expect((await listEntries())[0].note).toBe("changed behind our back");
    expect(await outboxSize()).toBe(1);
  });

  it("a row that was sent but got no reply stays queued", async () => {
    const e = await putLocal(input);
    const sent = (await stored(e.id))!;
    await settlePush([sent], []);
    expect(await outboxSize()).toBe(1);
    expect((await listEntries())[0].note).toBe("v1");
  });

  it("a row that was wiped meanwhile is not brought back", async () => {
    const e = await putLocal(input);
    const sent = (await stored(e.id))!;
    await wipeLocal();
    await settlePush([sent], [reply(sent)]);
    expect(await listEntries()).toEqual([]);
  });

  it("is one transaction: a failure part-way changes nothing", async () => {
    const a = await putLocal(input), b = await putLocal({ ...input, ts: T + 1 });
    const sent = [(await stored(a.id))!, (await stored(b.id))!];
    const real = IDBObjectStore.prototype.delete;
    let n = 0;
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof real>) {
      if (++n === 2) throw new DOMException("boom", "UnknownError");
      return real.apply(this, args);
    });
    await expect(settlePush(sent, sent)).rejects.toThrow();
    vi.restoreAllMocks();
    expect(await outboxSize()).toBe(2);
  });
});

describe("wipeKeepingPause", () => {
  it("deletes the data but not the pause choice", async () => {
    await putLocal(input);
    await setMeta("paused", true);
    await wipeKeepingPause();
    expect(await listEntries()).toEqual([]);
    expect(await getMeta("paused")).toBe(true);
  });
  it("does not invent a pause", async () => {
    await putLocal(input);
    await wipeKeepingPause();
    expect(await getMeta("paused")).toBeUndefined();
  });
});
