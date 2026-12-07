import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { STRINGS, tpl } from "../../../src/i18n";
import { DEFAULT_TAGS } from "../../../src/moods";
import { reportFileName } from "../../../src/report/deliver";
import { dateLong } from "../../../src/report/fmt";
import { buildReport, type ReportInput } from "../../../src/report/model";
import { fit, loadFont, MISSING_MARK, parseFont, sfntTables, tableChecksum, woffToSfnt, type Font } from "../../../src/report/pdf/font";
import { renderReport, type ReportFonts } from "../../../src/report/pdf/render";
import { at, entry, generateEntries } from "../helpers";

const p = STRINGS.pdf;
const file = (pkg: string, name: string) => new Uint8Array(readFileSync(`node_modules/@fontsource/${pkg}/files/${name}`));
const FONTS: ReportFonts = {
  regular: file("atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-400-normal.woff"),
  regularExt: file("atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-ext-400-normal.woff"),
  bold: file("atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-700-normal.woff"),
  boldExt: file("atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-ext-700-normal.woff"),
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
    for (const woff of [FONTS.regular, FONTS.bold, FONTS.serif]) {
      const f = await loadFont(woff);
      for (const ch of "Aé–·") expect(f.cmap.get(ch.codePointAt(0)!), ch).toBeGreaterThan(0);
      expect(f.cmap.has(0x2264)).toBe(false);
    }
  });
});

describe("fit()", () => {
  let font: Font;
  beforeAll(async () => { font = parseFont(await woffToSfnt(FONTS.regular)); });

  it("removes emoji, variation selectors and joiners, and marks other missing characters with […], never ?", () => {
    expect(fit(font, "tenang 😌 hari ini")).toEqual({ text: "tenang  hari ini", dropped: true });
    expect(fit(font, "👩‍👩‍👧 keluarga ❤️").text).toBe(" keluarga ");
    expect(fit(font, "skor ≤ 2")).toEqual({ text: `skor ${MISSING_MARK} 2`, dropped: true });
    expect(fit(font, "kafé – teh · © 2026")).toEqual({ text: "kafé – teh · © 2026", dropped: false });
  });

  it("a run of another script, with its spaces and punctuation, becomes one marker; the person's own ? stays", () => {
    expect(fit(font, "Saya? أنا بخير، شكرا. Lalu tidur")).toEqual({ text: `Saya? ${MISSING_MARK}. Lalu tidur`, dropped: true });
    expect(fit(font, "我很好").text).toBe(MISSING_MARK);
    expect(fit(font, "Привет, мир!").text).toBe(`${MISSING_MARK}!`);
  });

  it("with the latin-ext subset as a fallback, Ł, ş, ğ and Đ are kept", async () => {
    const ext = await loadFont(FONTS.regularExt);
    expect(fit([font, ext], "Łódź, ş, ğ, Đông")).toEqual({ text: "Łódź, ş, ğ, Đông", dropped: false });
    expect(fit(font, "Łódź").text).toBe(`${MISSING_MARK}ód${MISSING_MARK}`);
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

describe("renderReport: review fixes (t-pdf-review)", () => {
  const joined = (r: { text: string[] }) => r.text.join(" ").replace(/\s+/g, " ");

  it("draws the figure values in Atkinson 700 at 16pt (lining numerals), not Young Serif", async () => {
    const r = await renderReport(buildReport(input()), FONTS, { compress: false });
    const s = latin1(r.bytes);
    expect(s).toMatch(/\/F2 16 Tf/);
    expect(s).not.toMatch(/\/F3 16 Tf/);
  });

  it("gives the low-day and high-day counts the same weight, side by side", async () => {
    const r = await renderReport(buildReport(input()), FONTS);
    const page = r.pageText[0];
    const low = page.indexOf(p.fLow), high = page.indexOf(p.fHigh);
    expect(low).toBeGreaterThan(-1);
    expect(high).toBe(low + 3); // neighbouring cells: label, value and share of logged days each
    for (const i of [low, high]) {
      expect(page[i + 1]).toMatch(/^\d+ hari$/);
      expect(page[i + 2]).toMatch(/^\d+% dari hari tercatat$/);
    }
  });

  it("prints Ł, ş and ğ from the latin-ext subset, embedded only when used, and marks other scripts instead of printing ?", async () => {
    const plain = await renderReport(buildReport(input()), FONTS, { compress: false });
    expect(latin1(plain.bytes).match(/\/Subtype \/Type0 /g)).toHaveLength(3);

    const r = await renderReport(buildReport(input({ personName: "Łukasz Şahin Doğan", entries: [
      entry(at("2026-11-10T09:00"), { mood: 3, note: "Saya? أنا بخير. Pergi ke Łódź 😌" }),
    ] })), FONTS, { compress: false });
    const s = latin1(r.bytes);
    expect(s.match(/\/Subtype \/Type0 /g)).toHaveLength(4); // F4: the regular weight's latin-ext subset
    expect(decodeText(readPdf(r.bytes)).replace(/\n/g, "")).toContain("Łukasz Şahin Doğan");
    expect(r.text).toContain("Łukasz Şahin Doğan");
    const all = joined(r);
    expect(all).toContain(`Saya? ${MISSING_MARK}. Pergi ke Łódź`);
    expect(all).not.toMatch(/\?{2,}/);
    expect(all).toContain(p.logNoteGlyphs); // beside the note
    expect(all).toContain(p.glyphsDropped); // and once at the end
  });

  it("the daily log's heading never ends a page on its own, even when the first day has a note", async () => {
    const heavy = generateEntries("2026-12-07", 366).map((e, i) => ({ ...e, note: i % 2 ? `Catatan ${i}. ${"Hari ini cukup berat. ".repeat(1 + (i % 5))}` : e.note }));
    const r = await renderReport(buildReport(input({ entries: heavy, from: "2025-12-07", to: "2026-12-07" })), FONTS);
    const page = r.pageText.find((x) => x.includes(p.logTitle))!;
    expect(page.at(-3)).not.toBe(p.logCols.at(-1));
  });

  it("over 92 days, a run of months without check-ins is one line instead of empty panels", async () => {
    const entries = [entry(at("2025-12-03T09:00"), { mood: 4 }), entry(at("2026-11-20T09:00"), { mood: 2 })];
    const r = await renderReport(buildReport(input({ entries, from: "2025-12-01", to: "2026-11-30" })), FONTS);
    const month = (k: string) => { const d = new Date(`${k}-01T12:00`); return `${d.toLocaleDateString("id-ID", { month: "short" })} ${d.getFullYear()}`; };
    expect(r.text).toContain(tpl(p.monthsEmpty, { from: month("2026-01"), to: month("2026-10"), n: 10 }));
    expect(r.text).toContain(month("2025-12"));
    expect(r.text).toContain(month("2026-11"));
  });

  it("prints a count for every stretch rule, and past the cap lists the most recent ones and says so", async () => {
    const model = buildReport(input({ entries: generateEntries("2026-11-30", 366), from: "2025-11-30", to: "2026-11-30" }));
    expect(model.stretches.length).toBeGreaterThan(20);
    const r = await renderReport(model, FONTS);
    for (const [rule, kind] of [[p.stretchRuleLow, "low"], [p.stretchRuleHigh, "high"], [p.stretchRuleSwing, "swing"], [p.stretchRuleWide, "wide"], [p.stretchRuleGap, "gap"]] as const) {
      const i = r.text.indexOf(rule);
      expect(i, rule).toBeGreaterThan(-1);
      expect(r.text[i + 1]).toBe(String(model.stretches.filter((x) => x.kind === kind).length));
    }
    const shown = model.stretches.slice(-20), first = shown[0];
    const from = first.kind === "swing" ? first.a : first.kind === "wide" ? first.day : first.from;
    expect(joined(r)).toContain(tpl(p.stretchRecent, { k: 20, n: model.stretches.length, from: dateLong(from) }));
    const oldest = model.stretches[0];
    const oldestDate = dateLong(oldest.kind === "swing" ? oldest.a : oldest.kind === "wide" ? oldest.day : oldest.from);
    const list = r.text.slice(r.text.indexOf(p.stretchTitle), r.text.indexOf(p.logTitle));
    expect(list.some((x) => x.startsWith(`${oldestDate} `) || x.startsWith(`${oldestDate}:`))).toBe(false);
  });

  it("a note that starts a page, or carries on there, first names its day, never opening with a bare note", async () => {
    const long = (i: number) => `Hari ke-${i}. ${"Banyak yang terjadi hari ini dan semuanya terasa penting untuk dicatat. ".repeat(6)}`;
    const entries = [];
    for (let d = 1; d <= 20; d++) {
      const key = `2026-11-${String(d).padStart(2, "0")}`;
      for (const h of ["08:00", "13:00", "19:00"]) entries.push(entry(at(`${key}T${h}`), { mood: 3, note: long(d) }));
    }
    entries.push(entry(at("2026-11-21T09:30"), { mood: 3, note: "Sangat panjang. ".repeat(450) })); // longer than half a page: it splits
    const r = await renderReport(buildReport(input({ entries })), FONTS);
    const lastHead = p.logCols.at(-1)!;
    const notePrefix = tpl(p.logNote, { time: "" }).trim();
    let carried = 0;
    r.pageText.forEach((page, i) => {
      expect(page.at(-3), `page ${i + 1} ends with a bare table header`).not.toBe(lastHead); // the last two are the footer
      const h = page.lastIndexOf(lastHead);
      if (i === 0 || h < 0 || !r.pageText[i - 1].includes(lastHead)) return; // only pages the log continues onto
      const first = page[h + 1];
      expect(first.startsWith(notePrefix), `page ${i + 1} opens with "${first}"`).toBe(false);
      if (/\(lanjutan\)$/.test(first)) carried++;
    });
    expect(carried).toBeGreaterThan(0);
    const day21 = tpl(p.logNoteMore, { day: "Sab 21 Nov", time: "09.30" });
    expect(r.text).toContain(day21);
  });
});
