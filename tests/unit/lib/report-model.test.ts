import { afterEach, describe, expect, it, vi } from "vitest";
import { STRINGS, word } from "../../../src/i18n";
import { DEFAULT_TAGS } from "../../../src/moods";
import { buildReport, dayKeys, findStretches, REPORT_MAX_DAYS, RULES, type DayRow, type ReportInput } from "../../../src/report/model";
import { summarize } from "../../../src/stats";
import { at, entry, generateEntries } from "../helpers";

// TZ is Asia/Jakarta in the unit project.
const base = (over: Partial<ReportInput> = {}): ReportInput => ({
  entries: [], from: "2026-11-01", to: "2026-11-10", tags: DEFAULT_TAGS, withNotes: false,
  now: at("2026-11-11T20:15"), timeZone: "Asia/Jakarta", ...over,
});

/** A hand-checked 10-day set, 1 to 10 November 2026. Daily means: 1: 2,5  2: 4  3: –  4: 1  5: 2  6: 2  7: 5  8: –  9: –  10: 3. */
const TEN = [
  entry(at("2026-11-01T08:00"), { mood: 2, energy: 1, emotions: ["tired"], tags: ["work"], note: "  pagi berat  " }),
  entry(at("2026-11-01T20:00"), { mood: 3, energy: null, emotions: ["calm", "tired"], tags: ["work", "sleep-good"] }),
  entry(at("2026-11-02T12:00"), { mood: 4, energy: 3, emotions: ["joyful"], tags: ["exercise"] }),
  entry(at("2026-11-04T04:59"), { mood: 1, energy: 1, emotions: ["sad"], note: "   " }),
  entry(at("2026-11-05T05:00"), { mood: 2, energy: 2, tags: ["work"] }),
  entry(at("2026-11-06T10:59"), { mood: 2, energy: 2 }),
  entry(at("2026-11-07T11:00"), { mood: 5, energy: 3, emotions: ["joyful"], note: "hari baik" }),
  entry(at("2026-11-10T15:00"), { mood: 1, energy: null }),
  entry(at("2026-11-10T18:00"), { mood: 5, energy: 2, tags: ["custom-x"] }),
  // Outside the range on both sides.
  entry(at("2026-10-31T23:59"), { mood: 5 }),
  entry(at("2026-11-11T00:00"), { mood: 5 }),
];

afterEach(() => vi.restoreAllMocks());

describe("buildReport: an empty period", () => {
  it("keeps every calendar day, counts nothing, and reports one gap over the whole period", () => {
    const m = buildReport(base());
    expect(m.empty).toBe(true);
    expect(m.daysInPeriod).toBe(10);
    expect(m.days).toHaveLength(10);
    expect(m.days.every((d) => d.n === 0 && d.mean === null)).toBe(true);
    expect(m.figures.checkins).toBe(0);
    expect(m.figures.moodMean).toBeNaN();
    expect(m.figures.spreadSd).toBeNull();
    expect(m.figures.meanChange).toBeNull();
    expect(m.figures.energyMean).toBeNull();
    expect(m.figures.moodMin).toBeNull();
    expect(m.stretches).toEqual([{ kind: "gap", from: "2026-11-01", to: "2026-11-10", days: 10 }]);
  });
});

describe("buildReport: figures on a hand-checked set", () => {
  const m = buildReport(base({ entries: TEN }));

  it("counts check-ins and logged days inside the range only", () => {
    expect(m.figures.checkins).toBe(9);
    expect(m.figures.daysLogged).toBe(7);
    expect(m.days.map((d) => d.n)).toEqual([2, 1, 0, 1, 1, 1, 1, 0, 0, 2]);
  });

  it("the mean is over check-ins and equals summarize().average", () => {
    expect(m.figures.moodMean).toBeCloseTo(25 / 9, 10);
    expect(m.figures.moodMean).toBe(summarize(TEN, "2026-11-01", "2026-11-10").average);
  });

  it("spread is the sample SD of daily means", () => {
    const means = [2.5, 4, 1, 2, 2, 5, 3];
    const mu = means.reduce((a, b) => a + b) / means.length;
    const sd = Math.sqrt(means.reduce((a, x) => a + (x - mu) ** 2, 0) / (means.length - 1));
    expect(m.figures.spreadSd).toBeCloseTo(sd, 10);
  });

  it("day-to-day change uses only pairs of consecutive logged days; a gap breaks the pair", () => {
    // Pairs: 1-2 (1,5), 4-5 (1), 5-6 (0), 6-7 (3). Not 2-4, not 7-10.
    expect(m.figures.changePairs).toBe(4);
    expect(m.figures.meanChange).toBeCloseTo((1.5 + 1 + 0 + 3) / 4, 10);
  });

  it("min and max are single check-ins; energy ignores check-ins without it", () => {
    expect([m.figures.moodMin, m.figures.moodMax]).toEqual([1, 5]);
    expect(m.figures.energyCount).toBe(7);
    expect(m.figures.energyMean).toBeCloseTo((1 + 3 + 1 + 2 + 2 + 3 + 2) / 7, 10);
    expect(m.days[0].energyMean).toBe(1); // the evening check-in had no energy
  });

  it("low and high days use daily means: 2 or lower, 4 or higher", () => {
    expect(m.figures.lowDays).toBe(3); // 4, 5, 6 Nov
    expect(m.figures.highDays).toBe(2); // 2, 7 Nov
  });

  it("each day's range and words", () => {
    expect(m.days[9]).toMatchObject({ key: "2026-11-10", min: 1, max: 5, mean: 3 });
    expect(m.days[0].emotions).toEqual([word("tired"), word("calm")]); // by frequency
    expect(m.days[0].tags).toEqual(["kerja", "tidur nyenyak"].sort((a, b) => a.localeCompare(b, "id")));
  });
});

describe("buildReport: thresholds", () => {
  const days = (means: (number | null)[]) => means.flatMap((v, i) => (v === null ? [] : [entry(at(`2026-11-${String(i + 1).padStart(2, "0")}T12:00`), { mood: v as 1 })]));

  it("spread needs 3 logged days", () => {
    expect(buildReport(base({ entries: days([3, 4]) })).figures.spreadSd).toBeNull();
    expect(buildReport(base({ entries: days([3, 4, 5]) })).figures.spreadSd).toBeCloseTo(1, 10);
  });
  it("day-to-day change needs 3 pairs", () => {
    expect(buildReport(base({ entries: days([3, 4, 5]) })).figures.meanChange).toBeNull();
    expect(buildReport(base({ entries: days([3, 4, 5, 3]) })).figures.meanChange).toBeCloseTo(4 / 3, 10);
  });
});

describe("Rentang yang perlu dicatat: the fixed rules", () => {
  const row = (key: string, mean: number | null, min = mean, max = mean): DayRow =>
    ({ key, n: mean === null ? 0 : 1, mean, min, max, energyMean: null, emotions: [], tags: [], notes: [] });
  const k = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;

  it("a run of exactly 3 low days is listed, 2 are not, and a missing day splits a run", () => {
    expect(findStretches([row(k(1), 2), row(k(2), 1), row(k(3), 2)])).toContainEqual({ kind: "low", from: k(1), to: k(3), days: 3 });
    expect(findStretches([row(k(1), 2), row(k(2), 1), row(k(3), 3)]).filter((s) => s.kind === "low")).toEqual([]);
    expect(findStretches([row(k(1), 2), row(k(2), 2), row(k(3), null), row(k(4), 2), row(k(5), 2)]).filter((s) => s.kind === "low")).toEqual([]);
  });
  it("high runs are listed the same way", () => {
    expect(findStretches([row(k(1), 4), row(k(2), 5), row(k(3), 4.5), row(k(4), 4)])).toContainEqual({ kind: "high", from: k(1), to: k(4), days: 4 });
  });
  it("a swing of exactly 2,0 is listed, 1,9 is not, and never across a missing day", () => {
    expect(findStretches([row(k(1), 2), row(k(2), 4)])).toContainEqual({ kind: "swing", a: k(1), b: k(2), from: 2, to: 4, delta: 2 });
    expect(findStretches([row(k(1), 2), row(k(2), 3.9)]).filter((s) => s.kind === "swing")).toEqual([]);
    expect(findStretches([row(k(1), 1), row(k(2), null), row(k(3), 5)]).filter((s) => s.kind === "swing")).toEqual([]);
  });
  it("a day spanning 3 points is listed", () => {
    expect(findStretches([row(k(1), 2.5, 1, 4)])).toContainEqual({ kind: "wide", day: k(1), min: 1, max: 4 });
    expect(findStretches([row(k(1), 2.5, 2, 4)]).filter((s) => s.kind === "wide")).toEqual([]);
  });
  it("3 days without a check-in are a gap, 2 are not", () => {
    expect(findStretches([row(k(1), 3), row(k(2), null), row(k(3), null), row(k(4), null), row(k(5), 3)])).toContainEqual({ kind: "gap", from: k(2), to: k(4), days: 3 });
    expect(findStretches([row(k(1), 3), row(k(2), null), row(k(3), null), row(k(4), 3)])).toEqual([]);
  });
  it("the list is sorted by start date", () => {
    const list = findStretches([row(k(1), null), row(k(2), null), row(k(3), null), row(k(4), 1, 1, 4), row(k(5), 4), row(k(6), 1), row(k(7), 1), row(k(8), 1)]);
    const starts = list.map((s) => (s.kind === "swing" ? s.a : s.kind === "wide" ? s.day : s.from));
    expect(starts).toEqual([...starts].sort());
    expect(list.map((s) => s.kind)).toEqual(["gap", "swing", "wide", "swing", "low"]);
  });
  it("the thresholds are the ones printed in the rules text", () => {
    expect(RULES).toEqual({ lowMax: 2, highMin: 4, runMin: 3, swingMin: 2, wideMin: 3, gapMin: 3 });
    // Each rule is printed as a row of the count table.
    expect(STRINGS.pdf.stretchRuleLow).toBe("3 hari berturut-turut atau lebih dengan rata-rata harian 2 atau lebih rendah");
    expect(STRINGS.pdf.stretchRuleHigh).toBe("3 hari berturut-turut atau lebih dengan rata-rata harian 4 atau lebih tinggi");
    expect(STRINGS.pdf.stretchRuleSwing).toMatch(/2 poin atau lebih antara dua hari berurutan/);
    expect(STRINGS.pdf.stretchRuleWide).toMatch(/^Selisih 3 poin atau lebih .* dalam satu hari$/);
    expect(STRINGS.pdf.stretchRuleGap).toBe("3 hari berturut-turut atau lebih tanpa check-in");
    expect(REPORT_MAX_DAYS).toBe(366);
  });
});

describe("buildReport: words in Indonesian, never icons", () => {
  const m = buildReport(base({ entries: TEN }));
  it("emotion keys come out as Indonesian words, ties alphabetical", () => {
    expect(m.emotions.map((e) => [e.word, e.n])).toEqual([["gembira", 2], ["lelah", 2], ["sedih", 1], ["tenang", 1]]);
    expect(m.emotions[0]).toMatchObject({ key: "joyful", quadrant: "yellow" });
  });
  it("default activities use their Indonesian label, an unknown id falls back to the id, and no icon appears", () => {
    expect(m.activities.map((a) => a.label)).toEqual(["kerja", "custom-x", "olahraga", "tidur nyenyak"]);
    const icons = DEFAULT_TAGS.map((tg) => tg.icon);
    const all = JSON.stringify(m);
    for (const icon of icons) expect(all).not.toContain(icon);
  });
  it("an activity's mean mood is over its check-ins, its difference is tagImpact()'s or null", () => {
    expect(m.activities[0]).toMatchObject({ id: "work", n: 3, delta: null });
    expect(m.activities[0].moodMean).toBeCloseTo(7 / 3, 10);
  });
});

describe("buildReport: notes and names", () => {
  it("leaves every note out unless asked", () => {
    expect(buildReport(base({ entries: TEN })).days.every((d) => d.notes.length === 0)).toBe(true);
  });
  it("with notes: trimmed, empty ones dropped, in time order", () => {
    const m = buildReport(base({ entries: TEN, withNotes: true }));
    expect(m.days.flatMap((d) => d.notes.map((n) => n.text))).toEqual(["pagi berat", "hari baik"]);
  });
  it("blank names become undefined and nothing is written to storage", () => {
    const set = vi.spyOn(Storage.prototype, "setItem");
    const m = buildReport(base({ entries: TEN, personName: "   ", forName: "  dr. A  " }));
    expect(m.personName).toBeUndefined();
    expect(m.forName).toBe("dr. A");
    expect(set).not.toHaveBeenCalled();
  });
});

describe("buildReport: patterns", () => {
  const m = buildReport(base({ entries: TEN }));
  it("weekdays run Monday to Sunday", () => {
    expect(m.weekdays.map((w) => w.label)).toEqual(["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]);
    // 1 Nov 2026 is a Sunday (2 and 3), 2 Nov a Monday (4), 10 Nov a Tuesday (1 and 5); Thursday 5 Nov is the only Thursday.
    expect(m.weekdays[6]).toMatchObject({ n: 2, mean: 2.5 });
    expect(m.weekdays[0]).toMatchObject({ n: 1, mean: 4 });
    expect(m.weekdays[1]).toMatchObject({ n: 2, mean: 3 });
    expect(m.weekdays[3]).toMatchObject({ n: 1, mean: 2 });
  });
  it("time-of-day buckets at their edges", () => {
    const n = m.timesOfDay.map((x) => x.n);
    // 04:59 dini hari; 05:00, 08:00, 10:59 pagi; 11:00, 12:00 siang; 15:00 sore; 18:00, 20:00 malam.
    expect(n).toEqual([1, 3, 2, 1, 2]);
    expect(m.timesOfDay[0].label).toBe(STRINGS.pdf.timeBuckets[0]);
  });
});

describe("buildReport agrees with the screen", () => {
  it("quadrant counts and top emotion counts equal summarize()'s", () => {
    const m = buildReport(base({ entries: TEN }));
    const sum = summarize(TEN, "2026-11-01", "2026-11-10");
    expect(m.quadrants).toEqual(sum.quadrants);
    for (const [w, n] of sum.topEmotions) expect(m.emotions.find((e) => e.key === w)?.n).toBe(n);
  });

  it("120 generated days: one row per day and counts that add up", () => {
    const entries = generateEntries("2026-11-30", 120);
    const m = buildReport(base({ entries, from: "2026-08-03", to: "2026-11-30", withNotes: true }));
    expect(m.days).toHaveLength(120);
    expect(m.daysInPeriod).toBe(120);
    expect(m.days.reduce((a, d) => a + d.n, 0)).toBe(m.figures.checkins);
    expect(m.figures.checkins).toBe(summarize(entries, "2026-08-03", "2026-11-30").checkins);
    expect(m.monthlyEnergy?.map((x) => x.month)).toEqual(["Agu 2026", "Sep 2026", "Okt 2026", "Nov 2026"]);
    expect(m.monthlyEnergy!.reduce((a, x) => a + x.n, 0)).toBe(m.figures.energyCount);
  });

  it("dayKeys walks whole days and is empty for a reversed range", () => {
    expect(dayKeys("2026-02-27", "2026-03-02")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
    expect(dayKeys("2026-03-02", "2026-03-01")).toEqual([]);
  });
});
