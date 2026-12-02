import { describe, expect, it } from "vitest";
import { dayKey, newId } from "../../../src/lib/db";
import { at } from "../helpers";

// dayKey and newId moved to src/lib/db.ts; the entry-store tests of the old src/db.ts now belong to t06 (tests/unit/lib).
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
