import { describe, expect, it } from "vitest";
import { parseExport } from "../../../src/lib/db";
import fixture from "../../fixtures/export-v1.json";

const good = (over: Record<string, unknown> = {}) => ({
  id: "x1", ts: Date.UTC(2026, 10, 20, 3, 0), mood: 4, energy: 2, emotions: ["calm"], tags: ["work"], note: "hi", ...over,
});

describe("parseExport: accepted shapes", () => {
  it("reads the v1 fixture: every entry valid, nothing skipped, tags kept", () => {
    const out = parseExport(fixture);
    expect(out.version).toBe(1);
    expect(out.skipped).toBe(0);
    expect(out.entries).toHaveLength(fixture.entries.length);
    expect(out.tags.map((t) => t.id)).toEqual(fixture.tags.map((t) => t.id));
  });

  it("reads a bare array as v1", () => {
    expect(parseExport([good()])).toMatchObject({ version: 1, skipped: 0, tags: [] });
  });

  it("reads v2 and takes the tags from settings", () => {
    const tag = { id: "t", label: "T", icon: "x", group: "custom" };
    const out = parseExport({ app: "rasa", version: 2, entries: [{ ...good(), updatedAt: 5, createdAt: "x" }], settings: { tags: [tag] } });
    expect(out.version).toBe(2);
    expect(out.tags).toEqual([tag]);
    expect(out.entries[0]).toEqual({ id: "x1", ts: good().ts, mood: 4, energy: 2, emotions: ["calm"], tags: ["work"], note: "hi" });
  });

  it("fills a missing energy with null and a missing note with an empty string", () => {
    const { energy: _e, note: _n, ...rest } = good();
    expect(parseExport([rest]).entries[0]).toMatchObject({ energy: null, note: "" });
  });

  it("drops properties it does not know", () => {
    expect(parseExport([good({ evil: "x", __proto__: { a: 1 } })]).entries[0]).not.toHaveProperty("evil");
  });
});

describe("parseExport: refuses what it cannot read", () => {
  it.each([["null", null], ["a string", "x"], ["a number", 3], ["an object without entries", { app: "rasa" }], ["entries that is not a list", { entries: {} }],
    ["another app", { app: "other", entries: [] }], ["a future version", { app: "rasa", version: 3, entries: [] }]])("throws for %s", (_n, data) => {
    expect(() => parseExport(data)).toThrow("invalid_file");
  });
});

describe("parseExport: BUG-03..06 (entries that used to break the app are skipped and counted)", () => {
  it.each([
    ["BUG-03 note is an object", { note: { text: "hi" } }],
    ["BUG-03 note is a number", { note: 5 }],
    ["BUG-04 energy 9", { energy: 9 }],
    ["BUG-04 energy 0", { energy: 0 }],
    ["BUG-04 energy 2.5", { energy: 2.5 }],
    ["BUG-05 tags with a number and an object", { tags: [1, { a: 1 }] }],
    ["BUG-05 emotions with null and a number", { emotions: [null, 2] }],
    ["BUG-06 ts is Infinity (JSON 1e999)", { ts: Infinity }],
    ["ts is NaN", { ts: NaN }],
    ["ts is a string", { ts: "2026-11-20" }],
    ["ts before the year 2000 (the server rejects it)", { ts: 1 }],
    ["ts after the year 2100", { ts: Date.UTC(2100, 0, 1) }],
    ["mood 0", { mood: 0 }],
    ["mood 3.5", { mood: 3.5 }],
    ["mood as a string", { mood: "4" }],
    ["id missing", { id: undefined }],
    ["id empty", { id: "" }],
    ["id is a number", { id: 7 }],
    ["note over 2000 characters", { note: "x".repeat(2001) }],
    ["an empty emotion word", { emotions: [""] }],
    ["more than 60 tags", { tags: Array.from({ length: 61 }, (_, i) => `t${i}`) }],
  ])("%s", (_name, over) => {
    const out = parseExport([good(), good({ id: "x2", ...over })]);
    expect(out.skipped).toBe(1);
    expect(out.entries.map((e) => e.id)).toEqual(["x1"]);
  });

  it("every entry it returns passes the same rules: nothing invalid gets through, whatever the mix", () => {
    const junk = [null, 1, "x", [], {}, good({ mood: 99 }), good({ note: [] }), good({ ts: -Infinity })];
    const out = parseExport([...junk, good({ id: "ok" })]);
    expect(out.entries.map((e) => e.id)).toEqual(["ok"]);
    expect(out.skipped).toBe(junk.length);
  });

  it("drops tags without the fields the chips need, and caps the list at 100", () => {
    const tags = [{ id: "a", label: "A", icon: "x", group: "g" }, { id: "b" }, null, "x", { id: "a", label: "dup", icon: "x", group: "g" },
      ...Array.from({ length: 120 }, (_, i) => ({ id: `t${i}`, label: `T${i}`, icon: "x", group: "g" }))];
    const out = parseExport({ app: "rasa", version: 1, tags, entries: [] });
    expect(out.tags).toHaveLength(100);
    expect(out.tags[0]).toEqual({ id: "a", label: "A", icon: "x", group: "g" });
    expect(new Set(out.tags.map((t) => t.id)).size).toBe(100);
  });
});
