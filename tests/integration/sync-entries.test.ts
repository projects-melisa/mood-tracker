import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, assertOnlyTestUsers, cleanup, entry, giveConsent, newUser, uuid, type TestUser } from "./setup.ts";

type Row = Record<string, any>;
const T0 = Date.now() - 7_200_000; // two hours ago: well inside the allowed clock window
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();

describe.skipIf(!process.env.RASA_IT)("sync_entries (ARCHITECTURE §1.6, §2.4)", () => {
  let u: TestUser;
  let other: TestUser;
  const sync = async (rows: Row[], who: TestUser = u) => {
    const { data, error } = await who.client.rpc("sync_entries", { p_rows: rows });
    return { rows: (data ?? []) as Row[], error };
  };
  const one = async (row: Row, who?: TestUser) => {
    const r = await sync([row], who);
    expect(r.error).toBeNull();
    expect(r.rows).toHaveLength(1);
    return r.rows[0];
  };

  beforeAll(async () => {
    await assertOnlyTestUsers();
    u = await newUser();
    other = await newUser();
    await giveConsent(u);
    await giveConsent(other);
  });
  afterAll(cleanup);

  describe("conflict resolution", () => {
    it("older offline edit loses to a newer online edit, and the reply carries the winner", async () => {
      const id = uuid();
      await one(entry({ id, note: "B online", client_updated_at: at(20) }));
      const back = await one(entry({ id, note: "A offline", client_updated_at: at(10) }));
      expect(back.note).toBe("B online");
      const { data } = await u.client.from("entries").select("note").eq("id", id).single();
      expect(data?.note).toBe("B online");
    });

    it("a newer edit wins", async () => {
      const id = uuid();
      await one(entry({ id, note: "B", client_updated_at: at(20) }));
      const back = await one(entry({ id, note: "A", client_updated_at: at(30) }));
      expect(back.note).toBe("A");
    });

    it("an equal client_updated_at leaves the server row unchanged", async () => {
      const id = uuid();
      await one(entry({ id, note: "first", client_updated_at: at(20) }));
      const back = await one(entry({ id, note: "second", client_updated_at: at(20) }));
      expect(back.note).toBe("first");
    });

    it("delete wins over a later edit", async () => {
      const id = uuid();
      await one(entry({ id, note: "live", client_updated_at: at(10) }));
      await one(entry({ id, deleted_at: at(15), client_updated_at: at(15) }));
      const back = await one(entry({ id, note: "edit after delete", client_updated_at: at(20) }));
      expect(back.deleted_at).not.toBeNull();
      expect(back.note).toBe("");
    });

    it("a device clock a year ahead is clamped to now + 5 minutes", async () => {
      const ahead = new Date(Date.now() + 365 * 86_400_000).toISOString();
      const back = await one(entry({ client_updated_at: ahead }));
      const stored = new Date(back.client_updated_at).getTime();
      expect(stored).toBeLessThanOrEqual(Date.now() + 5 * 60_000 + 2000);
      expect(stored).toBeGreaterThan(Date.now() + 4 * 60_000);
    });

    it("returns the server row for every id sent, winners and losers alike", async () => {
      const win = entry({ client_updated_at: at(50) });
      const lose = entry({ client_updated_at: at(60), note: "server" });
      await one(lose);
      const r = await sync([win, { ...lose, note: "stale", client_updated_at: at(40) }]);
      expect(r.rows.map((x) => x.id).sort()).toEqual([win.id, lose.id].sort());
      expect(r.rows.find((x) => x.id === lose.id)?.note).toBe("server");
    });

    it("the same id from another user is a separate row (composite key)", async () => {
      const id = uuid();
      await one(entry({ id, note: "mine" }));
      const theirs = await one(entry({ id, note: "theirs" }), other);
      expect(theirs.user_id).toBe(other.id);
      const { data } = await admin.from("entries").select("user_id, note").eq("id", id);
      expect(data).toHaveLength(2);
      expect((await u.client.from("entries").select("note").eq("id", id).single()).data?.note).toBe("mine");
    });

    it("ignores a user_id supplied in the payload", async () => {
      const back = await one({ ...entry(), user_id: other.id });
      expect(back.user_id).toBe(u.id);
    });
  });

  describe("tombstones (PR-31)", () => {
    it("empty the row on write: no content survives deletion", async () => {
      const id = uuid();
      await one(entry({ id, note: "private words", emotions: ["sad"], tags: ["x"], client_updated_at: at(10) }));
      const t = await one(entry({ id, deleted_at: at(20), client_updated_at: at(20), note: "still here?" }));
      expect(t).toMatchObject({ ts: null, mood: null, energy: null, emotions: [], tags: [], note: "" });
      expect(t.deleted_at).not.toBeNull();
    });

    it("can be created for an id the server has never seen", async () => {
      const t = await one(entry({ deleted_at: at(5), client_updated_at: at(5) }));
      expect(t).toMatchObject({ ts: null, mood: null, note: "" });
    });
  });

  describe("batching and validation", () => {
    it("accepts exactly 200 rows and rejects 201 with batch_too_large", async () => {
      const ok = await sync(Array.from({ length: 200 }, () => entry()));
      expect(ok.error).toBeNull();
      expect(ok.rows).toHaveLength(200);
      const bad = await sync(Array.from({ length: 201 }, () => entry()));
      expect(bad.error?.code).toBe("22023");
      expect(bad.error?.message).toBe("batch_too_large");
    });

    it("rejects a payload that is not an array", async () => {
      const { error } = await u.client.rpc("sync_entries", { p_rows: { id: uuid() } });
      expect(error?.code).toBe("22023");
    });

    it("an empty batch is a no-op", async () => {
      const r = await sync([]);
      expect(r.error).toBeNull();
      expect(r.rows).toEqual([]);
    });

    it("keeps the newest of two rows with the same id in one batch", async () => {
      const id = uuid();
      const r = await sync([entry({ id, note: "old", client_updated_at: at(1) }), entry({ id, note: "new", client_updated_at: at(2) })]);
      expect(r.error).toBeNull();
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0].note).toBe("new");
    });

    it("rejects the whole batch when one row is invalid, writing nothing", async () => {
      const good = entry();
      const r = await sync([good, entry({ mood: 9 })]);
      expect(r.error?.code).toBe("23514");
      expect((await admin.from("entries").select("id").eq("id", good.id)).data).toEqual([]);
    });

    it.each([
      ["mood 0", { mood: 0 }],
      ["energy 4", { energy: 4 }],
      ["a 2001 character note", { note: "x".repeat(2001) }],
      ["a ts before 2000", { ts: "1999-12-31T23:59:59Z" }],
      ["an empty emotion", { emotions: [""] }],
      ["a 41 character emotion", { emotions: ["x".repeat(41)] }],
      ["41 emotions", { emotions: Array.from({ length: 41 }, (_, i) => `e${i}`) }],
      ["a live row with no mood", { mood: null }],
    ])("rejects %s", async (_name, over) => {
      const r = await sync([entry(over)]);
      expect(r.error?.code).toBe("23514");
    });

    it("rejects a malformed id", async () => {
      const r = await sync([entry({ id: "not-a-uuid" })]);
      expect(r.error).not.toBeNull();
    });

    it("stores a note of exactly 2000 characters", async () => {
      expect((await one(entry({ note: "n".repeat(2000) }))).note).toHaveLength(2000);
    });
  });

  describe("JSON arrays become text[] (t04 verification note 3)", () => {
    const tricky = ["a,b", 'c"d', "e}f", "{g", "h\\i", "ünï 😀", "x y", "NULL", "back`tick", "line\nbreak"];

    it("round-trips emotions and tags with commas, quotes, braces, backslashes, unicode and newlines", async () => {
      const back = await one(entry({ emotions: tricky, tags: [...tricky].reverse(), note: 'quote " and \\ and \n newline 🙂' }));
      expect(back.emotions).toEqual(tricky);
      expect(back.tags).toEqual([...tricky].reverse());
      expect(back.note).toBe('quote " and \\ and \n newline 🙂');
    });

    it("treats missing or null arrays as empty", async () => {
      const row = entry();
      delete (row as Row).emotions;
      const back = await one({ ...row, tags: null });
      expect(back.emotions).toEqual([]);
      expect(back.tags).toEqual([]);
    });

    it("rejects a null element inside an array", async () => {
      const r = await sync([entry({ emotions: ["ok", null] })]);
      expect(r.error?.code).toBe("23514");
    });
  });

  describe("pull cursor", () => {
    it("updated_at moves forward on every write, so updated_at > cursor finds exactly the newer rows", async () => {
      const id = uuid();
      const first = await one(entry({ id, note: "v1", client_updated_at: at(1) }));
      const second = await one(entry({ id, note: "v2", client_updated_at: at(2) }));
      expect(new Date(second.updated_at).getTime()).toBeGreaterThan(new Date(first.updated_at).getTime());
      const { data } = await u.client.from("entries").select("id, note").gt("updated_at", first.updated_at).eq("id", id);
      expect(data).toEqual([{ id, note: "v2" }]);
    });
  });

  describe("wire format for the client contract", () => {
    const FILE = "tests/contract/remote-entry.json";

    it("real rows match tests/contract/remote-entry.json (RASA_UPDATE_CONTRACT=1 rewrites it)", async () => {
      const id = uuid();
      const live = await one(entry({ id, emotions: ["calm", "hopeful"], tags: ["work"], note: "A quiet morning" }));
      const dead = await one(entry({ deleted_at: at(5), client_updated_at: at(5) }));
      const sample = { live, tombstone: dead };
      if (process.env.RASA_UPDATE_CONTRACT) {
        writeFileSync(FILE, JSON.stringify(sample, null, 2) + "\n");
        return;
      }
      const saved = JSON.parse(readFileSync(FILE, "utf8"));
      const shape = (r: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null ? "null" : Array.isArray(v) ? "array" : typeof v]));
      expect(Object.keys(live).sort()).toEqual(Object.keys(saved.live).sort());
      expect(shape(live)).toEqual(shape(saved.live));
      expect(shape(dead)).toEqual(shape(saved.tombstone));
    });
  });
});
