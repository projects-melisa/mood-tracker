import { describe, expect, it } from "vitest";
import { DEFAULT_TAGS } from "../../../src/moods";
import type { ExportV2 } from "../../../src/lib/db";
import { toCsv } from "../../../src/views/exportFiles";
import { at, entry } from "../helpers";

const data = (notes: string[]): ExportV2 => ({
  app: "rasa", version: 2, exportedAt: "2026-12-02T00:00:00.000Z", source: "device",
  settings: { lang: "en", tags: DEFAULT_TAGS, reminderTimes: ["20:00"], skipIfLogged: true },
  entries: notes.map((note, i) => entry(at(`2026-12-01T0${i}:00`), { note })),
  consents: [], pushDevices: [],
});

const lastCell = (csv: string, row: number) => csv.split("\n")[row].split(",").slice(7).join(",");

describe("CSV export", () => {
  it.each(["=1+1", "+SUM(A1)", "-2+3", "@cmd", "\tx", "\rx"])("defuses a note that starts with %j so a spreadsheet will not run it", (note) => {
    const cell = lastCell(toCsv(data([note])), 1);
    expect(cell.replace(/^"/, "")[0]).toBe("'");
  });

  it("leaves ordinary notes, and a minus or equals sign later in the text, alone", () => {
    expect(lastCell(toCsv(data(["fine", "a=b", "x - y"])), 1)).toBe("fine");
    expect(lastCell(toCsv(data(["fine", "a=b", "x - y"])), 2)).toBe("a=b");
    expect(lastCell(toCsv(data(["fine", "a=b", "x - y"])), 3)).toBe("x - y");
  });

  it("still quotes commas, quotes and line breaks", () => {
    expect(lastCell(toCsv(data(['say "hi", ok'])), 1)).toBe('"say ""hi"", ok"');
  });
});
