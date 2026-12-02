import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, assertOnlyTestUsers, cleanup, entry, giveConsent, newUser, syncPatiently, uuid, type TestUser } from "./setup.ts";

type Row = Record<string, any>;
const T0 = Date.now() - 7_200_000; // two hours ago: well inside the allowed clock window
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();

describe.skipIf(!process.env.RASA_IT)("sync_entries (ARCHITECTURE §1.6, §2.4)", () => {
  let u: TestUser;
  let other: TestUser;
  const sync = async (rows: Row[], who: TestUser = u) => {
    const { data, error } = await syncPatiently(who.client, rows);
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

  // D19: a tombstone beats every live version, whatever the timestamps and whichever arrives first.
  describe("delete wins absolutely", () => {
    it("a tombstone with an OLDER timestamp beats a newer live row already on the server", async () => {
      const id = uuid();
      await one(entry({ id, note: "live", client_updated_at: at(100) }));
      const back = await one(entry({ id, deleted_at: at(10), client_updated_at: at(10) }));
      expect(back.deleted_at).not.toBeNull();
      expect(back).toMatchObject({ ts: null, mood: null, note: "" });
    });

    it("a live row with a NEWER timestamp cannot revive a tombstone that arrived first", async () => {
      const id = uuid();
      await one(entry({ id, deleted_at: at(10), client_updated_at: at(10) }));
      const back = await one(entry({ id, note: "revived", client_updated_at: at(500) }));
      expect(back.deleted_at).not.toBeNull();
      expect(back.note).toBe("");
    });

    it.each([
      ["tombstone listed first", true],
      ["tombstone listed last", false],
    ])("inside one batch the tombstone wins over a newer live row (%s)", async (_name, tombstoneFirst) => {
      const id = uuid();
      const dead = entry({ id, deleted_at: at(10), client_updated_at: at(10) });
      const live = entry({ id, note: "newer live", client_updated_at: at(900) });
      const r = await sync(tombstoneFirst ? [dead, live] : [live, dead]);
      expect(r.error).toBeNull();
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0].deleted_at).not.toBeNull();
      expect(r.rows[0].note).toBe("");
    });

    it("a tombstone in a batch also beats a live row already stored", async () => {
      const id = uuid();
      await one(entry({ id, note: "stored", client_updated_at: at(50) }));
      const r = await sync([entry({ id, note: "newer live", client_updated_at: at(900) }), entry({ id, deleted_at: at(5), client_updated_at: at(5) })]);
      expect(r.rows[0].deleted_at).not.toBeNull();
    });

    it("an existing tombstone is never rewritten by another tombstone", async () => {
      const id = uuid();
      const first = await one(entry({ id, deleted_at: at(10), client_updated_at: at(10) }));
      const again = await one(entry({ id, deleted_at: at(20), client_updated_at: at(20) }));
      expect(again.client_updated_at).toBe(first.client_updated_at);
      expect(again.updated_at).toBe(first.updated_at);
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

  describe("quota and rate limit (appsec F2)", () => {
    // Error codes for the client (t06): 54000 "entry_quota" is permanent for the account; P0001 "sync_rate_limited"
    // clears when the clock minute ends.
    it("refuses new entries beyond 20,000 per user with entry_quota, but still accepts edits", async () => {
      const q = await newUser();
      await giveConsent(q);
      const rows = Array.from({ length: 20_000 }, () => ({ user_id: q.id, ...entry() }));
      for (let i = 0; i < rows.length; i += 2000) {
        const { error } = await admin.from("entries").insert(rows.slice(i, i + 2000));
        expect(error).toBeNull();
      }
      const over = await sync([entry()], q);
      expect(over.error?.code).toBe("54000");
      expect(over.error?.message).toBe("entry_quota");
      const edit = await sync([{ ...rows[0], user_id: undefined, note: "edited", client_updated_at: new Date().toISOString() }], q);
      expect(edit.error).toBeNull();
      expect(edit.rows[0].note).toBe("edited");
      // Deleting rows through the service role frees the quota again.
      const ids = rows.slice(0, 5).map((r) => r.id);
      await admin.from("entries").delete().eq("user_id", q.id).in("id", ids);
      expect((await sync([entry()], q)).error).toBeNull();
    }, 180_000);

    // D22: the quota counts live rows and live bytes, and tombstones separately, on the NET effect of a batch.
    describe("live rows only, net per batch (t08 F2)", () => {
      let l: TestUser;
      let ids: string[];
      const edit = (id: string, over: Row = {}) => ({ id, ...over });
      const tomb = (id: string, seconds: number) => ({ id, deleted_at: new Date(Date.now() - 60_000 + seconds * 1000).toISOString(), client_updated_at: new Date(Date.now() - 60_000 + seconds * 1000).toISOString() });
      const liveRows = async () => (await admin.from("entries").select("*", { count: "exact", head: true }).eq("user_id", l.id).is("deleted_at", null)).count;

      beforeAll(async () => {
        l = await newUser();
        await giveConsent(l);
        const rows = Array.from({ length: 20_000 }, () => ({ user_id: l.id, ...entry() }));
        for (let i = 0; i < rows.length; i += 2000) expect((await admin.from("entries").insert(rows.slice(i, i + 2000))).error).toBeNull();
        ids = rows.map((r) => r.id);
      }, 180_000);

      it("at the limit, deleting five through sync_entries makes room for one new entry", async () => {
        expect((await sync([entry()], l)).error?.message).toBe("entry_quota");
        const deleted = await sync(ids.slice(0, 5).map((id, i) => tomb(id, i)), l);
        expect(deleted.error).toBeNull();
        expect(await liveRows()).toBe(19_995);
        expect((await sync([entry()], l)).error).toBeNull();
        expect((await sync(Array.from({ length: 4 }, () => entry()), l)).error).toBeNull();
        expect(await liveRows()).toBe(20_000);
      }, 120_000);

      it("a batch with one new entry and one delete passes at the limit and applies the delete", async () => {
        const r = await sync([entry(), tomb(ids[10], 10)], l);
        expect(r.error).toBeNull();
        expect((await admin.from("entries").select("deleted_at").eq("user_id", l.id).eq("id", ids[10]).single()).data?.deleted_at).not.toBeNull();
        expect(await liveRows()).toBe(20_000);
      });

      it("a batch that adds more than it deletes fails whole with entry_quota (hint rows), applying nothing", async () => {
        const fresh = [entry(), entry()];
        const r = await sync([...fresh, tomb(ids[11], 11)], l);
        expect(r.error?.code).toBe("54000");
        expect(r.error?.message).toBe("entry_quota");
        expect(r.error?.hint).toBe("rows");
        expect((await admin.from("entries").select("deleted_at").eq("user_id", l.id).eq("id", ids[11]).single()).data?.deleted_at).toBeNull();
        expect((await admin.from("entries").select("id").eq("user_id", l.id).in("id", fresh.map((f) => f.id))).data).toEqual([]);
      });

      it("deletes and edits alone are never refused at the limit", async () => {
        const r = await sync([tomb(ids[12], 12), edit(ids[13], { ...entry({ id: ids[13] }), note: "changed", client_updated_at: new Date().toISOString() })], l);
        expect(r.error).toBeNull();
      });
    });

    it("caps tombstones separately at 40,000, so deleted rows cannot be used to grow the table", async () => {
      const t = await newUser();
      await giveConsent(t);
      const stamp = new Date(Date.now() - 3_600_000).toISOString();
      const rows = Array.from({ length: 40_000 }, () => ({ user_id: t.id, id: uuid(), deleted_at: stamp, client_updated_at: stamp }));
      for (let i = 0; i < rows.length; i += 2000) expect((await admin.from("entries").insert(rows.slice(i, i + 2000))).error).toBeNull();
      const over = await sync([{ id: uuid(), deleted_at: stamp, client_updated_at: stamp }], t);
      expect(over.error?.code).toBe("54000");
      expect(over.error?.hint).toBe("tombstones");
      expect((await sync([entry()], t)).error).toBeNull();
    }, 180_000);

    // A row with a 2,000 character note of 4-byte characters, one emotion and one tag counts 8,116 bytes. 2,583 of them are
    // 20,963,628 bytes: 7,892 bytes under 20 MiB, room for a small entry but not for another heavy one.
    it("caps live content at 20 MiB per user, counted in bytes", async () => {
      const b = await newUser();
      await giveConsent(b);
      const heavy = "\u{1F600}".repeat(2000);
      const stamp = new Date(Date.now() - 3_600_000).toISOString();
      const rows = Array.from({ length: 2583 }, () => ({ user_id: b.id, ...entry({ note: heavy }), ts: stamp }));
      for (let i = 0; i < rows.length; i += 300) expect((await admin.from("entries").insert(rows.slice(i, i + 300))).error).toBeNull();

      const big = await sync([entry({ note: heavy })], b);
      expect(big.error?.code).toBe("54000");
      expect(big.error?.message).toBe("entry_quota");
      expect(big.error?.hint).toBe("bytes");
      const small = entry();
      expect((await sync([small], b)).error).toBeNull();

      // appsec I5: an edit that grows a live row near the limit is refused, one that shrinks a row passes.
      const grow = await sync([{ ...small, note: heavy, client_updated_at: new Date().toISOString() }], b);
      expect(grow.error?.code).toBe("54000");
      expect(grow.error?.hint).toBe("bytes");
      const shrink = await sync([{ id: rows[2].id, ts: stamp, mood: 3, energy: 2, emotions: [], tags: [], note: "", client_updated_at: new Date().toISOString() }], b);
      expect(shrink.error).toBeNull();

      const swap = await sync([entry({ note: heavy }), { id: rows[0].id, deleted_at: stamp, client_updated_at: new Date().toISOString() }, { id: rows[1].id, deleted_at: stamp, client_updated_at: new Date().toISOString() }], b);
      expect(swap.error).toBeNull();
    }, 180_000);

    // D25: global tripwire. The limit is lowered for the test (set_global_quota_limit refuses while any account that is
    // not @rasa.test exists), never filled with 300 MB.
    describe("global tripwire (D25)", () => {
      const usage = async () => {
        const { data, error } = await admin.rpc("global_quota_usage");
        expect(error).toBeNull();
        return data as { used: number; limit: number; live_bytes: number; tombstones: number; override: number | null };
      };
      const setLimit = async (bytes: number | null) => expect((await admin.rpc("set_global_quota_limit", { p_bytes: bytes })).error).toBeNull();
      // A reset that fails must fail the suite: a limit left behind would start production with the tripwire tripped.
      afterAll(async () => {
        const { error } = await admin.rpc("set_global_quota_limit", { p_bytes: null });
        if (error) throw new Error(`could not restore the global quota limit: ${error.message}`);
        const { data } = await admin.rpc("global_quota_usage");
        if (data?.limit !== 314_572_800 || data?.override !== null) throw new Error("global quota limit is not back at the default");
      });

      it("reports the default limit of 300 MiB and can only be lowered, never raised", async () => {
        await setLimit(null);
        expect((await usage()).limit).toBe(314_572_800);
        await setLimit(10_000_000_000);
        expect((await usage()).limit).toBe(314_572_800);
        await setLimit(5_000);
        expect((await usage()).limit).toBe(5_000);
        await setLimit(null);
        expect((await usage()).limit).toBe(314_572_800);
        expect((await usage()).override).toBeNull();
      });

      it("refuses a NEW live entry over the limit with hint global; deletes, edits and tombstones still pass", async () => {
        const g = await newUser();
        await giveConsent(g);
        const keep = entry({ note: "x".repeat(1000) });
        const del = entry({ note: "y".repeat(1000) });
        expect((await sync([keep, del], g)).error).toBeNull();
        try {
          const u0 = await usage();
          await setLimit(u0.used + 3_000); // room for about two more small entries, not for a 6,000-byte one
          const small = entry({ note: "z".repeat(100) });
          expect((await sync([small], g)).error).toBeNull();

          const big = await sync([entry({ note: "w".repeat(2000) }), entry({ note: "w".repeat(2000) })], g);
          expect(big.error?.code).toBe("54000");
          expect(big.error?.message).toBe("entry_quota");
          expect(big.error?.hint).toBe("global");

          await setLimit(Math.max(0, (await usage()).used - 500)); // now already over the limit
          const refused = await sync([entry()], g);
          expect(refused.error?.hint).toBe("global");
          // N4: while the tripwire is on, an edit that adds bytes is refused too; one that shrinks a row passes, as do
          // deletes and a batch of one new entry plus one delete (net rows and bytes do not rise... see below).
          const now = () => new Date().toISOString();
          const grow = await sync([{ ...keep, note: "x".repeat(2000), client_updated_at: now() }], g);
          expect(grow.error?.code).toBe("54000");
          expect(grow.error?.hint).toBe("global");
          expect((await sync([{ ...keep, note: "x", client_updated_at: now() }], g)).error).toBeNull();
          expect((await sync([{ id: del.id, deleted_at: now(), client_updated_at: now() }], g)).error).toBeNull();
          expect((await sync([entry(), { id: small.id, deleted_at: now(), client_updated_at: now() }], g)).error).toBeNull();
          // A refused batch wrote nothing: the user holds keep + the swapped-in entry, nothing from the big batch.
          const { count } = await admin.from("entries").select("id", { count: "exact", head: true }).eq("user_id", g.id).is("deleted_at", null);
          expect(count).toBe(2);
        } finally {
          await setLimit(null);
        }
        // Back at the default limit a new entry is accepted again.
        expect((await sync([entry()], g)).error).toBeNull();
      }, 60_000);
    });

    it("allows 60 calls in a minute and refuses the 61st with sync_rate_limited", async () => {
      const r = await newUser();
      await giveConsent(r);
      const wait = 60_000 - (Date.now() % 60_000);
      if (wait < 20_000) await new Promise((res) => setTimeout(res, wait + 500));
      let firstError: { code?: string; message: string } | null = null;
      let calls = 0;
      for (; calls < 61 && !firstError; calls++) {
        const { error } = await r.client.rpc("sync_entries", { p_rows: [] });
        if (error) firstError = error;
      }
      expect(calls).toBe(61);
      expect(firstError).toMatchObject({ code: "P0001", message: "sync_rate_limited" });
    }, 120_000);

    it("a refused call writes nothing", async () => {
      const w = await newUser();
      await giveConsent(w);
      const { error } = await w.client.rpc("sync_entries", { p_rows: Array.from({ length: 201 }, () => entry()) });
      expect(error?.message).toBe("batch_too_large");
      expect((await admin.from("entries").select("id").eq("user_id", w.id)).data).toEqual([]);
    });
  });
});
