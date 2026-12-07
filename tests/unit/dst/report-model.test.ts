import { describe, expect, it } from "vitest";
import { buildReport, dayKeys } from "../../../src/report/model";
import { at, entry } from "../helpers";

// TZ=Europe/Berlin: summer time ends on 25 October 2026 (a 25 hour day).
describe("report model across a DST change", () => {
  it("has exactly one row per calendar day, none repeated or skipped", () => {
    const keys = dayKeys("2026-10-20", "2026-10-31");
    expect(keys).toHaveLength(12);
    expect(new Set(keys).size).toBe(12);
    expect(keys).toContain("2026-10-25");
    expect(keys).toContain("2026-10-26");
    // And spring forward (29 March 2026, a 23 hour day).
    expect(dayKeys("2026-03-28", "2026-03-30")).toEqual(["2026-03-28", "2026-03-29", "2026-03-30"]);
  });

  it("a check-in at 23:30 on the change day lands on that day", () => {
    const m = buildReport({
      entries: [entry(at("2026-10-25T23:30"), { mood: 4 }), entry(at("2026-10-26T00:30"), { mood: 2 })],
      from: "2026-10-20", to: "2026-10-31", tags: [], withNotes: false, now: at("2026-11-01T10:00"), timeZone: "Europe/Berlin",
    });
    expect(m.daysInPeriod).toBe(12);
    expect(m.days.find((d) => d.key === "2026-10-25")).toMatchObject({ n: 1, mean: 4 });
    expect(m.days.find((d) => d.key === "2026-10-26")).toMatchObject({ n: 1, mean: 2 });
    expect(m.figures.changePairs).toBe(1);
  });
});
