import { afterEach, describe, expect, it } from "vitest";
import { dayKey } from "../../../src/db";
import { byDay, stats, trend } from "../../../src/stats";
import { at, entry, freezeClock, unfreezeClock } from "../helpers";

// TZ=Europe/Berlin (vitest.config.ts, project "dst").
// 2026-03-29: clocks jump 02:00 -> 03:00 (a 23 hour day).
// 2026-10-25: clocks fall back 03:00 -> 02:00 (a 25 hour day).
afterEach(unfreezeClock);

// Known bugs are written as it.fails: they assert the CORRECT behaviour and are expected to fail today.
// Root cause of BUG-01 and BUG-02: stats() and trend() step back with `now - n * 86_400_000`, but a local
// day is 23 or 25 hours long on DST days. Whoever fixes it turns the it.fails back into it.

const day = (d: string, time = "12:00") => entry(at(`${d}T${time}`));
const keysOf = (n: number) => trend([], n).map((p) => p.key);

describe("environment", () => {
  it("runs in Europe/Berlin with DST", () => {
    expect(new Date("2026-01-15T12:00").getTimezoneOffset()).toBe(-60);
    expect(new Date("2026-07-15T12:00").getTimezoneOffset()).toBe(-120);
    expect(new Date("2026-03-29T12:00").getTimezoneOffset()).toBe(-120);
  });
});

describe("dayKey around DST", () => {
  it("keeps the 23 hour day together and splits at local midnight", () => {
    expect(dayKey(Date.UTC(2026, 2, 28, 23, 0))).toBe("2026-03-29"); // 00:00 CET
    expect(dayKey(Date.UTC(2026, 2, 29, 21, 59))).toBe("2026-03-29"); // 23:59 CEST
    expect(dayKey(Date.UTC(2026, 2, 29, 22, 0))).toBe("2026-03-30"); // 00:00 CEST
  });

  it("keeps the 25 hour day together and splits at local midnight", () => {
    expect(dayKey(Date.UTC(2026, 9, 24, 22, 0))).toBe("2026-10-25"); // 00:00 CEST
    expect(dayKey(Date.UTC(2026, 9, 25, 1, 30))).toBe("2026-10-25"); // 02:30 CET, after the fall back
    expect(dayKey(Date.UTC(2026, 9, 25, 22, 59))).toBe("2026-10-25"); // 23:59 CET
    expect(dayKey(Date.UTC(2026, 9, 25, 23, 0))).toBe("2026-10-26"); // 00:00 CET
  });

  it("byDay puts both sides of the repeated hour on one day", () => {
    const d = byDay([entry(Date.UTC(2026, 9, 25, 0, 30)), entry(Date.UTC(2026, 9, 25, 1, 30))]); // 02:30 CEST and 02:30 CET
    expect([...d.keys()]).toEqual(["2026-10-25"]);
    expect(d.get("2026-10-25")!.n).toBe(2);
  });
});

describe("streak around DST", () => {
  it("control: mid-afternoon after the spring change counts every day", () => {
    freezeClock("2026-03-30T15:00");
    expect(stats([day("2026-03-30"), day("2026-03-29"), day("2026-03-28")]).streak).toBe(3);
  });

  it("control: mid-afternoon after the autumn change counts every day", () => {
    freezeClock("2026-10-26T15:00");
    expect(stats([day("2026-10-26"), day("2026-10-25"), day("2026-10-24")]).streak).toBe(3);
  });

  it.fails("BUG-01: spring forward, just after midnight, does not skip the 23 hour day", () => {
    freezeClock("2026-03-30T00:30");
    expect(stats([day("2026-03-30", "00:10"), day("2026-03-29"), day("2026-03-28"), day("2026-03-27")]).streak).toBe(4);
  });

  it.fails("BUG-01: spring forward, today still open, yesterday is the 23 hour day", () => {
    freezeClock("2026-03-30T00:30"); // nothing logged today yet
    expect(stats([day("2026-03-29"), day("2026-03-28")]).streak).toBe(2);
  });

  it.fails("BUG-01: fall back, last hour of the 25 hour day, does not count that day twice", () => {
    freezeClock("2026-10-25T23:30");
    expect(stats([day("2026-10-25"), day("2026-10-24"), day("2026-10-23")]).streak).toBe(3);
  });
});

describe("trend around DST", () => {
  it("control: mid-afternoon yields consecutive days across the spring change", () => {
    freezeClock("2026-03-30T15:00");
    expect(keysOf(4)).toEqual(["2026-03-27", "2026-03-28", "2026-03-29", "2026-03-30"]);
  });

  it.fails("BUG-02: spring forward, just after midnight, includes the 23 hour day", () => {
    freezeClock("2026-03-30T00:30");
    expect(keysOf(4)).toEqual(["2026-03-27", "2026-03-28", "2026-03-29", "2026-03-30"]);
  });

  it.fails("BUG-02: fall back, last hour of the 25 hour day, lists each day once", () => {
    freezeClock("2026-10-25T23:30");
    expect(keysOf(4)).toEqual(["2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"]);
  });
});
