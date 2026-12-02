import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { byDay, emotionCounts, stats, tagImpact, trend, weekdays } from "../../../src/stats";
import { at, DAY, entry, freezeClock, unfreezeClock } from "../helpers";

// Runs with TZ=Asia/Jakarta (no DST); see vitest.config.ts. DST cases live in tests/unit/dst/.
beforeEach(() => freezeClock("2026-12-02T12:00"));
afterEach(unfreezeClock);

describe("project TZ", () => {
  it("is Asia/Jakarta, so the tests are reproducible on any machine", () => {
    expect(new Date("2026-12-02T12:00").getTimezoneOffset()).toBe(-420);
  });
});

describe("byDay", () => {
  it("returns an empty map for no entries", () => {
    expect(byDay([]).size).toBe(0);
  });

  it("averages the moods of a local day and counts check-ins", () => {
    const d = byDay([entry(at("2026-12-01T08:00"), { mood: 2 }), entry(at("2026-12-01T20:00"), { mood: 5 })]);
    expect(d.get("2026-12-01")).toMatchObject({ avg: 3.5, n: 2 });
  });

  it("unions the tags of a day", () => {
    const d = byDay([entry(at("2026-12-01T08:00"), { tags: ["a", "b"] }), entry(at("2026-12-01T20:00"), { tags: ["b", "c"] })]);
    expect([...d.get("2026-12-01")!.tags].sort()).toEqual(["a", "b", "c"]);
  });

  it("splits days at local midnight, not UTC midnight", () => {
    // 23:59 and 00:00 local are one minute apart but on different days. 00:30 WIB is still the previous day in UTC.
    const d = byDay([entry(at("2026-12-01T23:59")), entry(at("2026-12-02T00:00")), entry(at("2026-12-02T00:30"))]);
    expect([...d.keys()].sort()).toEqual(["2026-12-01", "2026-12-02"]);
    expect(d.get("2026-12-02")!.n).toBe(2);
  });
});

describe("stats: streak", () => {
  const day = (d: string, time = "09:00") => entry(at(`${d}T${time}`));

  it("is 0 with no entries", () => {
    expect(stats([]).streak).toBe(0);
  });

  it("is 1 with a check-in today only", () => {
    expect(stats([day("2026-12-02")]).streak).toBe(1);
  });

  it("counts consecutive days ending today", () => {
    expect(stats([day("2026-12-02"), day("2026-12-01"), day("2026-11-30")]).streak).toBe(3);
  });

  it("counts several check-ins on one day once", () => {
    expect(stats([day("2026-12-02", "07:00"), day("2026-12-02", "21:00"), day("2026-12-01")]).streak).toBe(2);
  });

  it("keeps the streak alive while today is still open (last check-in yesterday)", () => {
    expect(stats([day("2026-12-01"), day("2026-11-30"), day("2026-11-29")]).streak).toBe(3);
  });

  it("is 0 once a whole day was missed (last check-in two days ago)", () => {
    expect(stats([day("2026-11-30"), day("2026-11-29")]).streak).toBe(0);
  });

  it("stops at a gap", () => {
    expect(stats([day("2026-12-02"), day("2026-11-30"), day("2026-11-29")]).streak).toBe(1);
  });

  it("does not depend on the order of entries", () => {
    expect(stats([day("2026-11-30"), day("2026-12-02"), day("2026-12-01")]).streak).toBe(3);
  });

  it("ignores check-ins dated in the future", () => {
    expect(stats([day("2026-12-03"), day("2026-12-01")]).streak).toBe(1);
  });

  it("crosses a month and a year boundary", () => {
    freezeClock("2027-01-02T10:00");
    expect(stats([day("2027-01-02"), day("2027-01-01"), day("2026-12-31"), day("2026-12-30")]).streak).toBe(4);
  });

  it("survives midnight: 23:59 -> 00:01 with yesterday checked in", () => {
    freezeClock("2026-12-02T23:59");
    const entries = [day("2026-12-02", "08:00"), day("2026-12-01")];
    expect(stats(entries).streak).toBe(2);
    freezeClock("2026-12-03T00:01"); // today (the 3rd) is open, nothing logged yet
    expect(stats(entries).streak).toBe(2);
    freezeClock("2026-12-04T00:01"); // a whole day passed without a check-in
    expect(stats(entries).streak).toBe(0);
  });

  it("counts the first check-in after midnight as a new day", () => {
    freezeClock("2026-12-03T00:05");
    expect(stats([day("2026-12-02", "23:55"), day("2026-12-03", "00:02")]).streak).toBe(2);
  });
});

describe("stats: averages", () => {
  it("avg7 and avg30 are NaN with no data in the window", () => {
    const s = stats([]);
    expect(s.avg7).toBeNaN();
    expect(s.avg30).toBeNaN();
  });

  it("averages the last 7 and 30 calendar days of individual check-ins, today included", () => {
    const s = stats([
      entry(at("2026-12-01T12:00"), { mood: 5 }),
      entry(at("2026-11-28T12:00"), { mood: 3 }),
      entry(at("2026-11-10T12:00"), { mood: 1 }), // 22 days ago: in avg30 only
      entry(at("2026-10-01T12:00"), { mood: 1 }), // out of both
    ]);
    expect(s.avg7).toBe(4);
    expect(s.avg30).toBeCloseTo(3, 10);
  });

  // Insights and the printable summary must give one answer, so both use whole local days (lastDays).
  it("the 7 day window starts at midnight six days ago: 26 November 00:00 is in, 25 November 23:59 is out", () => {
    expect(stats([entry(at("2026-11-26T00:00"), { mood: 5 })]).avg7).toBe(5);
    expect(stats([entry(at("2026-11-25T23:59"), { mood: 5 })]).avg7).toBeNaN();
  });

  it("an entry less than 7 x 24 hours old but on the seventh calendar day back is left out", () => {
    const s = stats([entry(at("2026-12-02T09:00"), { mood: 5 }), entry(at("2026-11-25T18:00"), { mood: 1 })]);
    expect(s.avg7).toBe(5);
  });

  it("the 30 day window starts at midnight 29 days ago: 3 November 00:00 is in, 2 November 23:59 is out", () => {
    expect(stats([entry(at("2026-11-03T00:00"), { mood: 4 })]).avg30).toBe(4);
    expect(stats([entry(at("2026-11-02T23:59"), { mood: 4 })]).avg30).toBeNaN();
  });

  it("exposes the per-day map", () => {
    expect(stats([entry(at("2026-12-01T10:00"))]).days.has("2026-12-01")).toBe(true);
  });
});

describe("stats: lowStretch (support nudge)", () => {
  const low = (daysAgo: number, mood: 1 | 2 | 3 = 2) => entry(Date.now() - daysAgo * DAY - 3_600_000, { mood });

  it("is false with no data", () => {
    expect(stats([]).lowStretch).toBe(false);
  });

  it("is true with 5 check-ins on 4 days in 14 days, averaging 2", () => {
    expect(stats([low(0), low(1), low(2), low(3), low(3)]).lowStretch).toBe(true);
  });

  it("is false with only 4 check-ins", () => {
    expect(stats([low(0), low(1), low(2), low(3)]).lowStretch).toBe(false);
  });

  it("is false when the check-ins fall on only 3 days", () => {
    expect(stats([low(0), low(0), low(1), low(1), low(2)]).lowStretch).toBe(false);
  });

  it("is false when the average is above 2", () => {
    expect(stats([low(0), low(1), low(2), low(3), low(4, 3)]).lowStretch).toBe(false);
  });

  it("is true when the average is exactly 2 and false just above", () => {
    expect(stats([low(0, 1), low(1, 3), low(2), low(3), low(4)]).lowStretch).toBe(true);
    expect(stats([low(0, 1), low(1, 3), low(2, 3), low(3), low(4)]).lowStretch).toBe(false);
  });

  it("ignores check-ins older than 14 days", () => {
    expect(stats([low(0), low(1), low(2), low(15), low(16), low(17)]).lowStretch).toBe(false);
  });

  it("is not masked by a single good day among low ones", () => {
    expect(stats([low(0, 1), low(1, 1), low(2, 1), low(3, 1), low(4, 1), entry(Date.now() - 5 * DAY, { mood: 5 })]).lowStretch).toBe(true);
  });
});

describe("trend", () => {
  it("returns 30 daily points by default, oldest first, ending today", () => {
    const t = trend([]);
    expect(t).toHaveLength(30);
    expect(t[29].key).toBe("2026-12-02");
    expect(t[0].key).toBe("2026-11-03");
  });

  it("has consecutive, unique day keys", () => {
    const keys = trend([], 60).map((p) => p.key);
    expect(new Set(keys).size).toBe(60);
    for (let i = 1; i < keys.length; i++) expect(new Date(keys[i]).getTime() - new Date(keys[i - 1]).getTime()).toBe(DAY);
  });

  it("honours n", () => {
    expect(trend([], 7)).toHaveLength(7);
    expect(trend([], 1).map((p) => p.key)).toEqual(["2026-12-02"]);
  });

  it("fills avg for days with data and null for days without", () => {
    const t = trend([entry(at("2026-12-02T08:00"), { mood: 4 }), entry(at("2026-12-02T09:00"), { mood: 5 }), entry(at("2026-11-30T09:00"), { mood: 1 })], 5);
    expect(t.map((p) => p.avg)).toEqual([null, null, 1, null, 4.5]);
  });

  it("ignores entries outside the window", () => {
    expect(trend([entry(at("2026-01-01T12:00"))], 7).every((p) => p.avg === null)).toBe(true);
  });
});

describe("weekdays", () => {
  it("returns 7 empty buckets for no entries (Sunday first)", () => {
    const w = weekdays([]);
    expect(w).toHaveLength(7);
    for (const b of w) { expect(b.n).toBe(0); expect(b.avg).toBeNaN(); }
  });

  it("buckets by local weekday, index 0 = Sunday", () => {
    // 2026-12-02 is a Wednesday (3), 2026-12-06 a Sunday (0).
    const w = weekdays([
      entry(at("2026-12-02T09:00"), { mood: 2 }),
      entry(at("2026-11-25T09:00"), { mood: 4 }), // Wednesday a week earlier
      entry(at("2026-12-06T09:00"), { mood: 5 }),
    ]);
    expect(w[3]).toEqual({ avg: 3, n: 2 });
    expect(w[0]).toEqual({ avg: 5, n: 1 });
    expect(w[1].n + w[2].n + w[4].n + w[5].n + w[6].n).toBe(0);
  });

  it("uses the local day, not the UTC day", () => {
    // 02:00 WIB on Wednesday is still Tuesday in UTC.
    expect(weekdays([entry(at("2026-12-02T02:00"), { mood: 4 })])[3].n).toBe(1);
  });
});

describe("tagImpact", () => {
  // 6 days: tag "run" on 3 good days (5,5,4), no tag on 3 days (2,3,2).
  const days = [
    ["2026-11-20", 5, ["run"]], ["2026-11-21", 5, ["run", "coffee"]], ["2026-11-22", 4, ["run"]],
    ["2026-11-23", 2, ["coffee"]], ["2026-11-24", 3, []], ["2026-11-25", 2, ["coffee"]],
  ] as const;
  const entries = days.map(([d, mood, tags]) => entry(at(`${d}T10:00`), { mood, tags: [...tags] }));

  it("is empty for no entries", () => {
    expect(tagImpact([])).toEqual([]);
  });

  it("reports the mood delta of days with vs without a tag", () => {
    const run = tagImpact(entries).find((t) => t.tag === "run")!;
    expect(run.withN).toBe(3);
    expect(run.withAvg).toBeCloseTo(14 / 3, 10);
    expect(run.delta).toBeCloseTo(14 / 3 - 7 / 3, 10);
  });

  it("gives a negative delta to tags on harder days", () => {
    expect(tagImpact(entries).find((t) => t.tag === "coffee")!.delta).toBeLessThan(0);
  });

  it("sorts from most positive to most negative", () => {
    const deltas = tagImpact(entries).map((t) => t.delta);
    expect(deltas).toEqual([...deltas].sort((a, b) => b - a));
  });

  it("averages per day, not per check-in", () => {
    // 4 check-ins on day 1 (mood 1) must weigh as one day against 3 other days.
    const e = [
      ...[1, 1, 1, 1].map((m) => entry(at("2026-11-20T10:00"), { mood: m as 1, tags: ["x"] })),
      entry(at("2026-11-21T10:00"), { mood: 5, tags: ["x"] }), entry(at("2026-11-22T10:00"), { mood: 5, tags: ["x"] }),
      entry(at("2026-11-23T10:00"), { mood: 3 }), entry(at("2026-11-24T10:00"), { mood: 3 }), entry(at("2026-11-25T10:00"), { mood: 3 }),
    ];
    expect(tagImpact(e)[0].withAvg).toBeCloseTo((1 + 5 + 5) / 3, 10);
  });

  it("omits tags with fewer than `min` days on either side", () => {
    // Full set: run is on 3 days and off 3 days, coffee on 3 and off 3.
    expect(tagImpact(entries).map((t) => t.tag).sort()).toEqual(["coffee", "run"]);
    // Raising min to 4 leaves neither side long enough.
    expect(tagImpact(entries, 4)).toEqual([]);
    // First 5 days: only 2 days without "run", so it drops out at min 3 but returns at min 2.
    expect(tagImpact(entries.slice(0, 5)).find((t) => t.tag === "run")).toBeUndefined();
    expect(tagImpact(entries.slice(0, 5), 2).find((t) => t.tag === "run")).toBeDefined();
  });

  it("omits a tag used on every day (nothing to compare against)", () => {
    const all = entries.map((e) => ({ ...e, tags: ["always"] }));
    expect(tagImpact(all)).toEqual([]);
  });
});

describe("emotionCounts", () => {
  it("is empty for no entries", () => {
    expect(emotionCounts([])).toEqual({ top: [], quadrants: { yellow: 0, green: 0, red: 0, blue: 0 } });
  });

  it("counts words, sorted by frequency", () => {
    const e = emotionCounts([
      entry(1, { emotions: ["calm", "sad"] }), entry(2, { emotions: ["calm"] }), entry(3, { emotions: ["calm", "sad", "angry"] }),
    ]);
    expect(e.top).toEqual([["calm", 3], ["sad", 2], ["angry", 1]]);
  });

  it("tallies the quadrant of each word occurrence", () => {
    const e = emotionCounts([entry(1, { emotions: ["excited", "calm", "calm", "angry", "sad"] })]);
    expect(e.quadrants).toEqual({ yellow: 1, green: 2, red: 1, blue: 1 });
  });

  it("keeps custom words in the top list but outside any quadrant", () => {
    const e = emotionCounts([entry(1, { emotions: ["ecstatic", "calm"] })]);
    expect(e.top.map(([w]) => w)).toContain("ecstatic");
    expect(Object.values(e.quadrants).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it("returns at most the 8 most frequent words", () => {
    const words = ["calm", "sad", "angry", "excited", "proud", "tired", "lonely", "safe", "loved", "cozy"];
    const e = emotionCounts([entry(1, { emotions: words })]);
    expect(e.top).toHaveLength(8);
    const heavier = emotionCounts([entry(1, { emotions: words }), entry(2, { emotions: ["cozy", "loved"] })]);
    expect(heavier.top.slice(0, 2).map(([w]) => w).sort()).toEqual(["cozy", "loved"]);
  });
});
