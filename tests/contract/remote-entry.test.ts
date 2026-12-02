import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RemoteEntry } from "../../src/lib/sync.ts";

// What sync_entries returns on the wire. The client transport (src/lib/sync.ts, t06) is tested against this file.
// Rows carry user_id and created_at in addition to RemoteEntry; the client maps only the RemoteEntry fields.
const sample = JSON.parse(readFileSync("tests/contract/remote-entry.json", "utf8")) as { live: RemoteEntry; tombstone: RemoteEntry };
const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00:00$/;

describe("remote-entry.json", () => {
  it("a live row has every RemoteEntry field with the right type", () => {
    const r = sample.live;
    expect(typeof r.id).toBe("string");
    expect(r.ts).toMatch(iso);
    expect(r.mood).toBeGreaterThanOrEqual(1);
    expect(r.mood).toBeLessThanOrEqual(5);
    expect([null, 1, 2, 3]).toContain(r.energy);
    expect(Array.isArray(r.emotions) && r.emotions.every((e) => typeof e === "string")).toBe(true);
    expect(Array.isArray(r.tags) && r.tags.every((t) => typeof t === "string")).toBe(true);
    expect(typeof r.note).toBe("string");
    expect(r.client_updated_at).toMatch(iso);
    expect(r.deleted_at).toBeNull();
    expect(r.updated_at).toMatch(iso);
  });

  it("a tombstone carries no health content (PR-31)", () => {
    const r = sample.tombstone;
    expect(r.deleted_at).toMatch(iso);
    expect(r).toMatchObject({ ts: null, mood: null, energy: null, emotions: [], tags: [], note: "" });
  });

  it("both rows have the same keys", () => {
    expect(Object.keys(sample.tombstone).sort()).toEqual(Object.keys(sample.live).sort());
  });
});
