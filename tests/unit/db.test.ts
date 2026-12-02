import { beforeEach, describe, expect, it } from "vitest";
import { allEntries, clearEntries, dayKey, deleteEntry, importEntries, newId, putEntry, type Entry } from "../../src/db";
import fixture from "../fixtures/export-v1.json";
import { at, entry } from "./helpers";

beforeEach(async () => { await clearEntries(); });

const good = (over: Record<string, unknown> = {}) => ({ id: "x1", ts: at("2026-11-20T10:00"), mood: 4, energy: 2, emotions: ["calm"], tags: ["work"], note: "hi", ...over });

describe("dayKey (TZ=Asia/Jakarta)", () => {
  it("formats the local calendar day as YYYY-MM-DD with zero padding", () => {
    expect(dayKey(at("2026-01-05T09:00"))).toBe("2026-01-05");
    expect(dayKey(at("2026-12-31T09:00"))).toBe("2026-12-31");
  });

  it("accepts a Date as well as a timestamp", () => {
    expect(dayKey(new Date(at("2026-03-04T12:00")))).toBe("2026-03-04");
  });

  it("uses local time, not UTC", () => {
    // 2026-12-31T17:00Z is already 00:00 on 1 Jan 2027 in WIB (UTC+7).
    expect(dayKey(Date.UTC(2026, 11, 31, 17, 0))).toBe("2027-01-01");
    expect(dayKey(Date.UTC(2026, 11, 31, 16, 59))).toBe("2026-12-31");
  });

  it("is stable on both sides of a leap day", () => {
    expect(dayKey(at("2028-02-29T23:59"))).toBe("2028-02-29");
    expect(dayKey(at("2028-03-01T00:00"))).toBe("2028-03-01");
  });
});

describe("newId", () => {
  it("returns a UUID v4 and is unique", () => {
    const a = newId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newId()).not.toBe(a);
  });
});

describe("entry store", () => {
  it("starts empty", async () => {
    expect(await allEntries()).toEqual([]);
  });

  it("stores and reads back an entry unchanged", async () => {
    const e = entry(at("2026-11-20T10:00"), { mood: 5, energy: 3, emotions: ["joyful"], tags: ["exercise"], note: "run" });
    await putEntry(e);
    expect(await allEntries()).toEqual([e]);
  });

  it("returns entries ordered by time, whatever the insertion order", async () => {
    const b = entry(at("2026-11-21T10:00")), a = entry(at("2026-11-20T10:00")), c = entry(at("2026-11-22T10:00"));
    for (const e of [b, c, a]) await putEntry(e);
    expect((await allEntries()).map((e) => e.id)).toEqual([a.id, b.id, c.id]);
  });

  it("putEntry with an existing id replaces the entry (this is how Edit saves)", async () => {
    const e = entry(at("2026-11-20T10:00"), { mood: 2 });
    await putEntry(e);
    await putEntry({ ...e, mood: 5, note: "better" });
    const all = await allEntries();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ mood: 5, note: "better" });
  });

  it("deleteEntry removes only that entry, and ignores an unknown id", async () => {
    const a = entry(at("2026-11-20T10:00")), b = entry(at("2026-11-21T10:00"));
    await putEntry(a); await putEntry(b);
    await deleteEntry(a.id);
    await deleteEntry("does-not-exist");
    expect((await allEntries()).map((e) => e.id)).toEqual([b.id]);
  });

  it("clearEntries removes everything", async () => {
    await putEntry(entry(1)); await putEntry(entry(2));
    await clearEntries();
    expect(await allEntries()).toEqual([]);
  });
});

describe("importEntries: v1 export fixture", () => {
  it("imports every entry of a realistic v1 export ({app, version, tags, entries})", async () => {
    expect(fixture.version).toBe(1);
    expect(await importEntries(fixture)).toBe(fixture.entries.length);
    const all = await allEntries();
    expect(all).toHaveLength(14);
    expect(all.map((e) => e.id).sort()).toEqual(fixture.entries.map((e) => e.id).sort());
  });

  it("preserves every field, including null energy, multi-line notes, quotes and emoji-free tags", async () => {
    await importEntries(fixture);
    const byId = new Map((await allEntries()).map((e) => [e.id, e]));
    for (const src of fixture.entries) expect(byId.get(src.id)).toEqual(src);
    expect(byId.get(fixture.entries[3].id)!.energy).toBeNull();
    expect(byId.get(fixture.entries[9].id)!.note).toContain("\n");
  });

  it("returns entries in time order", async () => {
    await importEntries({ ...fixture, entries: [...fixture.entries].reverse() });
    const ts = (await allEntries()).map((e) => e.ts);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
  });

  it("is idempotent: importing twice does not duplicate", async () => {
    await importEntries(fixture);
    expect(await importEntries(fixture)).toBe(14);
    expect(await allEntries()).toHaveLength(14);
  });

  it("round-trips: what Settings exports can be imported back", async () => {
    await importEntries(fixture);
    const exported = JSON.stringify({ app: "rasa", version: 1, tags: fixture.tags, entries: await allEntries() }, null, 2);
    await clearEntries();
    expect(await importEntries(JSON.parse(exported))).toBe(14);
    expect(await allEntries()).toEqual(JSON.parse(exported).entries);
  });

  it("an imported entry with the same id as a local one replaces it", async () => {
    const id = fixture.entries[0].id;
    await putEntry(entry(1, { id, mood: 1, note: "local" }));
    await importEntries(fixture);
    expect((await allEntries()).find((e) => e.id === id)).toEqual(fixture.entries[0]);
  });

  it("keeps entries that are not in the file", async () => {
    await putEntry(entry(at("2026-11-01T10:00"), { id: "local-only" }));
    await importEntries(fixture);
    expect(await allEntries()).toHaveLength(15);
  });
});

describe("importEntries: accepted shapes", () => {
  it("accepts a bare array of entries", async () => {
    expect(await importEntries([good({ id: "a" }), good({ id: "b" })])).toBe(2);
    expect(await allEntries()).toHaveLength(2);
  });

  it("accepts {entries: [...]} without the other v1 fields", async () => {
    expect(await importEntries({ entries: [good()] })).toBe(1);
  });

  it("fills missing energy with null and missing note with an empty string", async () => {
    const { energy: _e, note: _n, ...bare } = good({ id: "bare" });
    await importEntries([bare]);
    expect((await allEntries())[0]).toMatchObject({ id: "bare", energy: null, note: "" });
  });

  it("accepts every mood from 1 to 5", async () => {
    expect(await importEntries([1, 2, 3, 4, 5].map((m) => good({ id: `m${m}`, mood: m })))).toBe(5);
  });

  it("returns 0 and stores nothing for an empty array or empty entries", async () => {
    expect(await importEntries([])).toBe(0);
    expect(await importEntries({ entries: [] })).toBe(0);
    expect(await importEntries({})).toBe(0);
    expect(await allEntries()).toEqual([]);
  });

  it.each([null, undefined, 42, "text", true])("returns 0 for non-list input %j", async (input) => {
    expect(await importEntries(input)).toBe(0);
    expect(await allEntries()).toEqual([]);
  });

  it("does not store anything when `entries` is not an array (it may reject or return 0)", async () => {
    const r = await importEntries({ entries: "nope" }).then((n) => n, () => 0);
    expect(r).toBe(0);
    expect(await allEntries()).toEqual([]);
  });
});

describe("importEntries: invalid entries are skipped, valid ones kept", () => {
  const invalid: [string, unknown][] = [
    ["null", null],
    ["a number", 7],
    ["a string", "entry"],
    ["no id", good({ id: undefined })],
    ["numeric id", good({ id: 5 })],
    ["string ts", good({ ts: "2026-11-20" })],
    ["missing ts", good({ ts: undefined })],
    ["mood 0", good({ mood: 0 })],
    ["mood 6", good({ mood: 6 })],
    ["mood 3.5", good({ mood: 3.5 })],
    ["string mood", good({ mood: "4" })],
    ["emotions not an array", good({ emotions: "calm" })],
    ["tags not an array", good({ tags: null })],
    ["missing emotions", good({ emotions: undefined })],
  ];

  it.each(invalid)("skips an entry with %s", async (_name, bad) => {
    expect(await importEntries([good({ id: "ok" }), bad])).toBe(1);
    expect((await allEntries()).map((e) => e.id)).toEqual(["ok"]);
  });

  it("imports the valid part of a mixed file and reports only that count", async () => {
    const n = await importEntries({ entries: invalid.map(([, b]) => b).concat([good({ id: "ok1" }), good({ id: "ok2" })]) });
    expect(n).toBe(2);
    expect(await allEntries()).toHaveLength(2);
  });

  it("a file where every entry is invalid imports nothing", async () => {
    expect(await importEntries(invalid.map(([, b]) => b))).toBe(0);
    expect(await allEntries()).toEqual([]);
  });
});

// Known bugs: these assert the CORRECT behaviour and are expected to fail today (it.fails).
// Cause: valid() in src/db.ts checks id/ts/mood/emotions/tags only, so an imported file can put values of the
// wrong type into IndexedDB. The bad value is persisted and rendered on every load.
describe("importEntries: field types (known bugs)", () => {
  const stored = async (over: Record<string, unknown>): Promise<Entry[]> => {
    await importEntries([good({ id: "bad", ...over })]);
    return allEntries();
  };
  // Either the entry is rejected or the field is normalised; the contract is "what is stored is a valid Entry".
  const noteIsString = (all: Entry[]) => all.every((e) => typeof e.note === "string");

  it.fails("BUG-03: a non-string note is rejected or coerced (an object note crashes EntryRow on every load)", async () => {
    expect(noteIsString(await stored({ note: { text: "hi" } }))).toBe(true);
  });

  it.fails("BUG-03: a numeric note is rejected or coerced", async () => {
    expect(noteIsString(await stored({ note: 5 }))).toBe(true);
  });

  it.fails("BUG-04: an out-of-range energy is rejected or normalised to null|1|2|3", async () => {
    const all = await stored({ energy: 9 });
    expect(all.every((e) => e.energy === null || [1, 2, 3].includes(e.energy))).toBe(true);
  });

  it.fails("BUG-05: non-string items in tags/emotions are rejected or dropped", async () => {
    const all = await stored({ tags: [1, { a: 1 }], emotions: [null, 2] });
    expect(all.every((e) => e.tags.every((t) => typeof t === "string") && e.emotions.every((t) => typeof t === "string"))).toBe(true);
  });

  it.fails("BUG-06: a non-finite ts (JSON 1e999) is rejected", async () => {
    await importEntries(JSON.parse(`[{"id":"inf","ts":1e999,"mood":3,"emotions":[],"tags":[]}]`));
    expect((await allEntries()).every((e) => Number.isFinite(e.ts))).toBe(true);
  });

  it("control: a well-typed entry is stored as given", async () => {
    expect(await stored({})).toEqual([good({ id: "bad" })]);
  });
});
