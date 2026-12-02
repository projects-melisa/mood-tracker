import { describe, expect, it } from "vitest";
import { DEFAULT_TAGS, EMOTIONS, MOODS, moodOf, quadrantOf, quadrants, type Energy, type Mood, type Quadrant } from "../../../src/moods";

describe("moodOf", () => {
  it("returns the mood for each whole value 1..5", () => {
    for (const m of MOODS) expect(moodOf(m.value)).toBe(m);
  });

  it("rounds an average to the nearest mood", () => {
    expect(moodOf(2.4).value).toBe(2);
    expect(moodOf(2.6).value).toBe(3);
    expect(moodOf(3.5).value).toBe(4);
  });

  it("clamps values outside 1..5", () => {
    expect(moodOf(0).value).toBe(1);
    expect(moodOf(-7).value).toBe(1);
    expect(moodOf(5.4).value).toBe(5);
    expect(moodOf(99).value).toBe(5);
  });
});

describe("MOODS", () => {
  it("is a contiguous 1..5 scale, each with a key, face and colour", () => {
    expect(MOODS.map((m) => m.value)).toEqual([1, 2, 3, 4, 5]);
    for (const m of MOODS) {
      expect(m.key).toBeTruthy();
      expect(m.face).toBeTruthy();
      expect(m.color).toMatch(/^var\(--m[1-5]\)$/);
    }
  });
});

describe("quadrantOf", () => {
  const all = Object.entries(EMOTIONS) as [Quadrant, string[]][];

  it("maps every emotion word to the quadrant that lists it", () => {
    for (const [q, words] of all) for (const w of words) expect(quadrantOf(w)).toBe(q);
  });

  it("has no word in two quadrants", () => {
    const flat = all.flatMap(([, words]) => words);
    expect(new Set(flat).size).toBe(flat.length);
  });

  it("returns undefined for unknown or custom words", () => {
    expect(quadrantOf("ecstatic")).toBeUndefined();
    expect(quadrantOf("")).toBeUndefined();
  });

  it("is case sensitive: words are stored lowercase", () => {
    expect(quadrantOf("Calm")).toBeUndefined();
    expect(quadrantOf("calm")).toBe("green");
  });
});

describe("quadrants (mood x energy filter)", () => {
  const sorted = (qs: Quadrant[]) => [...qs].sort();
  const cases: [Mood | null, Energy | null, Quadrant[]][] = [
    [null, null, ["yellow", "green", "red", "blue"]],
    [3, 2, ["yellow", "green", "red", "blue"]],
    [3, null, ["yellow", "green", "red", "blue"]],
    // pleasant moods (4, 5)
    [4, null, ["yellow", "green"]],
    [5, 2, ["yellow", "green"]],
    [4, 3, ["yellow"]],
    [5, 1, ["green"]],
    // unpleasant moods (1, 2)
    [1, null, ["red", "blue"]],
    [2, 2, ["red", "blue"]],
    [1, 3, ["red"]],
    [2, 1, ["blue"]],
    // neutral mood narrows by energy only
    [3, 3, ["yellow", "red"]],
    [3, 1, ["green", "blue"]],
    // energy without mood
    [null, 3, ["yellow", "red"]],
    [null, 1, ["green", "blue"]],
    [null, 2, ["yellow", "green", "red", "blue"]],
  ];

  it.each(cases)("mood %s, energy %s -> %j", (mood, energy, want) => {
    expect(sorted(quadrants(mood, energy))).toEqual(sorted(want));
  });

  it("never returns an empty list for any valid input", () => {
    for (const m of [null, 1, 2, 3, 4, 5] as (Mood | null)[])
      for (const e of [null, 1, 2, 3] as (Energy | null)[]) expect(quadrants(m, e).length).toBeGreaterThan(0);
  });
});

describe("DEFAULT_TAGS", () => {
  it("has unique ids, because entries reference tags by id", () => {
    const ids = DEFAULT_TAGS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
