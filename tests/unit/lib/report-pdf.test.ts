import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { STRINGS, tpl } from "../../../src/i18n";
import { DEFAULT_TAGS } from "../../../src/moods";
import { reportFileName } from "../../../src/report/deliver";
import { dateLong } from "../../../src/report/fmt";
import { buildReport, type ReportInput } from "../../../src/report/model";
import { fit, loadFont, parseFont, sfntTables, tableChecksum, woffToSfnt, type Font } from "../../../src/report/pdf/font";
import { renderReport, type ReportFonts } from "../../../src/report/pdf/render";
import { at, entry, generateEntries } from "../helpers";

const p = STRINGS.pdf;
const file = (pkg: string, name: string) => new Uint8Array(readFileSync(`node_modules/@fontsource/${pkg}/files/${name}`));
const FONTS: ReportFonts = {
  regular: file("atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-400-normal.woff"),
  bold: file("atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-700-normal.woff"),
  serif: file("young-serif", "young-serif-latin-400-normal.woff"),
};
const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

// ---- A small reader for the files we write: objects by number, streams, ToUnicode maps, and the text drawn per font.
type Pdf = { s: string; objs: Map<number, string> };
function readPdf(bytes: Uint8Array): Pdf {
  const s = latin1(bytes);
  const objs = new Map<number, string>();
  for (const m of s.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj\n/g)) objs.set(Number(m[1]), m[2]);
  return { s, objs };
}
const streamOf = (obj: string) => obj.slice(obj.indexOf("stream\n") + 7, obj.lastIndexOf("\nendstream"));
function decodeText(pdf: Pdf): string {
  const fonts = new Map<string, Map<string, string>>();
  const res = [...pdf.objs.values()].find((o) => o.startsWith("<< /Font <<"))!;
  for (const [, name, id] of res.matchAll(/\/(F\d) (\d+) 0 R/g)) {
    const type0 = pdf.objs.get(Number(id))!;
    const cmap = streamOf(pdf.objs.get(Number(/\/ToUnicode (\d+) 0 R/.exec(type0)![1]))!);
    const map = new Map<string, string>();
    for (const [, g, u] of cmap.matchAll(/<([0-9A-F]{4})> <([0-9A-F]+)>/g)) map.set(g.toLowerCase(), String.fromCharCode(...u.match(/.{4}/g)!.map((h) => parseInt(h, 16))));
    fonts.set(name, map);
  }
  const pages = [...pdf.objs.values()].filter((o) => o.startsWith("<< /Type /Page "));
  const out: string[] = [];
  for (const page of pages) {
    const content = streamOf(pdf.objs.get(Number(/\/Contents (\d+) 0 R/.exec(page)![1]))!);
    for (const [, f, hex] of content.matchAll(/\/(F\d) [\d.]+ Tf [-\d. ]+ Td <([0-9a-f]*)> Tj/g)) {
      out.push(hex.match(/.{4}/g)!.map((g) => fonts.get(f)!.get(g) ?? "�").join(""));
    }
  }
  return out.join("\n");
}

describe("WOFF to sfnt", () => {
  for (const [name, woff] of Object.entries(FONTS)) {
    it(`${name}: a valid table directory, checksums and head.checkSumAdjustment`, async () => {
      const sfnt = await woffToSfnt(woff);
      const v = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength);
      const n = v.getUint16(4);
      expect(n).toBe(new DataView(woff.buffer, woff.byteOffset).getUint16(12));
      const pow = 2 ** Math.floor(Math.log2(n));
      expect([v.getUint16(6), v.getUint16(8), v.getUint16(10)]).toEqual([pow * 16, Math.log2(pow), n * 16 - pow * 16]);
      const tags: string[] = [];
      for (let i = 0; i < n; i++) {
        const o = 12 + i * 16, tag = String.fromCharCode(...sfnt.subarray(o, o + 4));
        tags.push(tag);
        const data = sfnt.slice(v.getUint32(o + 8), v.getUint32(o + 8) + v.getUint32(o + 12));
        expect(v.getUint32(o + 8) % 4, `${tag} offset`).toBe(0);
        if (tag === "head") data.fill(0, 8, 12);
        expect(tableChecksum(data), `${tag} checksum`).toBe(v.getUint32(o + 4));
      }
      expect(tags).toEqual([...tags].sort());
      expect(tableChecksum(sfnt)).toBe(0xb1b0afba);
      expect(sfntTables(sfnt).has("glyf")).toBe(true);
    });
  }

  it("the cmap has Latin, the en dash and the middle dot, but not ≤", async () => {
    for (const woff of Object.values(FONTS)) {
      const f = await loadFont(woff);
      for (const ch of "Aé–·") expect(f.cmap.get(ch.codePointAt(0)!), ch).toBeGreaterThan(0);
      expect(f.cmap.has(0x2264)).toBe(false);
    }
  });
});

describe("fit()", () => {
  let font: Font;
  beforeAll(async () => { font = parseFont(await woffToSfnt(FONTS.regular)); });

  it("removes emoji, variation selectors and joiners, and turns other missing characters into ?", () => {
    expect(fit(font, "tenang 😌 hari ini")).toEqual({ text: "tenang  hari ini", dropped: true });
    expect(fit(font, "👩‍👩‍👧 keluarga ❤️").text).toBe(" keluarga ");
    expect(fit(font, "skor ≤ 2")).toEqual({ text: "skor ? 2", dropped: true });
    expect(fit(font, "kafé – teh · © 2026")).toEqual({ text: "kafé – teh · © 2026", dropped: false });
  });
});

const input = (over: Partial<ReportInput> = {}): ReportInput => {
  const entries = [
    ...generateEntries("2026-11-30", 30),
    entry(at("2026-11-12T08:10"), { mood: 2, note: "Rapat beruntun, kepala penuh.", emotions: ["anxious"] }),
  ];
  return { entries, from: "2026-11-01", to: "2026-11-30", tags: DEFAULT_TAGS, withNotes: true, now: at("2026-12-07T20:15"), timeZone: "Asia/Jakarta", ...over };
};

describe("renderReport: a 30-day report with notes", () => {
  let out: Awaited<ReturnType<typeof renderReport>>;
  let raw: Awaited<ReturnType<typeof renderReport>>;
  beforeAll(async () => {
    const model = buildReport(input());
    out = await renderReport(model, FONTS);
    raw = await renderReport(model, FONTS, { compress: false });
  });

  it("is a PDF 1.7 file whose xref points at every object", () => {
    const s = latin1(out.bytes);
    expect(s.startsWith("%PDF-1.7\n")).toBe(true);
    expect(s.endsWith("%%EOF\n")).toBe(true);
    const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)![1]);
    expect(s.slice(start, start + 4)).toBe("xref");
    const [, count] = /xref\n0 (\d+)\n/.exec(s.slice(start))!;
    const rows = s.slice(start).split("\n").slice(3, 2 + Number(count));
    rows.forEach((row, i) => expect(s.slice(Number(row.slice(0, 10)), Number(row.slice(0, 10)) + 12)).toMatch(new RegExp(`^${i + 1} 0 obj\n`)));
    expect(s).toMatch(/\/Lang \(id-ID\)/);
  });

  it("the page count agrees everywhere and the last footer says so", () => {
    const s = latin1(out.bytes);
    const pages = s.match(/\/Type \/Page /g)!.length;
    expect(out.pages).toBeGreaterThanOrEqual(2);
    expect(pages).toBe(out.pages);
    expect(Number(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(s)![1])).toBe(out.pages);
    expect(out.text.at(-1)).toBe(tpl(p.footerRight, { i: out.pages, n: out.pages }));
  });

  it("draws the title, the disclaimer, every section, the scale words, a translated feeling and the note", () => {
    const all = out.text.join(" ");
    for (const s of [p.title, p.subtitle, p.about, p.scale, p.stretchRules]) expect(all.replace(/\s+/g, " ")).toContain(s);
    for (const s of [p.aboutTitle, p.figuresTitle, p.moodChartTitle, p.energyChartTitle, p.quadTitle, p.emotionsTitle, p.tagsTitle, p.weekdayTitle, p.timeTitle, p.stretchTitle, p.logTitle]) {
      expect(out.text, s).toContain(s);
    }
    for (const w of ["buruk sekali", "kurang baik", "biasa", "baik", "sangat baik"]) expect(out.text).toContain(w);
    expect(all).toContain("cemas");
    expect(all).toContain("Rapat beruntun, kepala penuh.");
    expect(out.text).toContain(tpl(p.footerLeft, { from: dateLong("2026-11-01"), to: dateLong("2026-11-30") }));
  });

  it("the text is real: decoded through each font's ToUnicode CMap it reads back", () => {
    const text = decodeText(readPdf(raw.bytes));
    expect(text).toContain(p.title);
    expect(text).toContain(tpl(p.periodValue, { from: dateLong("2026-11-01"), to: dateLong("2026-11-30"), n: 30 }));
    expect(text).toContain("Rapat beruntun, kepala penuh.");
    expect(text).not.toContain("�");
  });

  it("embeds the three fonts as Type0 / CIDFontType2 with Identity-H, a ToUnicode map and the full font file", () => {
    const s = latin1(raw.bytes);
    expect(s.match(/\/Subtype \/Type0 /g)).toHaveLength(3);
    expect(s.match(/\/Subtype \/CIDFontType2 /g)).toHaveLength(3);
    expect(s.match(/\/Encoding \/Identity-H/g)).toHaveLength(3);
    expect(s.match(/\/FontFile2 /g)).toHaveLength(3);
    expect(s).not.toMatch(/\/BaseFont \/[A-Z]{6}\+/); // embedded in full, not subset
  });

  it("names no host and has no link anywhere outside the embedded font programs", () => {
    const pdf = readPdf(raw.bytes);
    for (const [id, o] of pdf.objs) if (!/\/Length1 /.test(o)) expect(o, `object ${id}`).not.toMatch(/http|www\.|\/URI|\/Link/i);
    expect(latin1(out.bytes)).not.toMatch(/https?:/);
  });
});

describe("renderReport: privacy of notes and names", () => {
  it("without the notes box, no note text is drawn or present in the content", async () => {
    const r = await renderReport(buildReport(input({ withNotes: false })), FONTS, { compress: false });
    expect(r.text.join(" ")).not.toContain("Rapat beruntun");
    expect(decodeText(readPdf(r.bytes))).not.toContain("Rapat beruntun");
  });

  it("a name is printed on page 1 only, never in the metadata or the file name", async () => {
    const r = await renderReport(buildReport(input({ personName: "Dewi", forName: "dr. Ayu" })), FONTS, { compress: false });
    expect(r.text.filter((x) => x.includes("Dewi"))).toEqual(["Dewi"]);
    expect(r.text.indexOf("Dewi")).toBeLessThan(r.text.indexOf(tpl(p.footerRight, { i: 1, n: r.pages })));
    const info = [...readPdf(r.bytes).objs.values()].find((o) => o.includes("/Producer"))!;
    const hex = (s: string) => [...s].map((c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")).join("");
    expect(info).not.toContain("Dewi");
    expect(info).not.toContain(hex("Dewi"));
    expect(info).toContain(hex(p.title));
    expect(reportFileName("2026-11-01", "2026-11-30")).not.toContain("Dewi");
  });

  it("an emoji in a name is left out, and the last page says some characters could not be shown", async () => {
    const r = await renderReport(buildReport(input({ personName: "Dewi 🌸" })), FONTS);
    expect(r.text).toContain("Dewi ");
    expect(r.text.join(" ").replace(/\s+/g, " ")).toContain(p.glyphsDropped);
  });
});

describe("renderReport: a full year", () => {
  it("366 days draw monthly panels and the monthly energy table, in under 3 seconds", async () => {
    const model = buildReport(input({ entries: generateEntries("2026-11-30", 366), from: "2025-11-30", to: "2026-11-30" }));
    expect(model.daysInPeriod).toBe(366);
    const t0 = performance.now();
    const r = await renderReport(model, FONTS);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(r.text).toContain("Nov 2025");
    expect(r.text).toContain(p.energyMonthlyMean);
    expect(r.text).toContain("Jan 2026");
    expect(r.pages).toBeGreaterThan(4);
  });

  it("an empty period still renders, with the whole period as one gap", async () => {
    const r = await renderReport(buildReport(input({ entries: [] })), FONTS);
    expect(r.text.join(" ")).toContain(tpl(p.stretchGap, { from: dateLong("2026-11-01"), to: dateLong("2026-11-30"), n: 30 }));
  });
});
