// A minimal PDF 1.7 writer (ISO 32000-1): objects, xref, trailer; Type0 / CIDFontType2 fonts with Identity-H and ToUnicode.
import { deflate, type Font } from "./font";

const enc = new TextEncoder();
const ascii = (s: string) => enc.encode(s); // every string written here is ASCII

/** A font as used in one document: the glyphs drawn, and what text each glyph stands for. */
export class FontUse {
  readonly used = new Map<number, string>();
  constructor(readonly font: Font, readonly name: string, readonly serif = false) {}

  /** The hex string for `<...> Tj`, one 2-byte glyph id per character (Identity-H). */
  hex(text: string): string {
    let out = "";
    for (const ch of text) {
      const g = this.font.cmap.get(ch.codePointAt(0)!) ?? 0;
      if (g && !this.used.has(g)) this.used.set(g, ch);
      out += g.toString(16).padStart(4, "0");
    }
    return out;
  }
}

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
const utf16hex = (s: string) => [...s].map((ch) => {
  const c = ch.codePointAt(0)!;
  if (c < 0x10000) return hex4(c);
  const v = c - 0x10000;
  return hex4(0xd800 + (v >> 10)) + hex4(0xdc00 + (v & 0x3ff));
}).join("");

/** A text string for /Info: UTF-16BE with a byte order mark, hex-encoded. */
export const pdfText = (s: string) => `<FEFF${utf16hex(s)}>`;

/** "D:20261207201500+07'00'" in local time. */
export function pdfDate(ms: number): string {
  const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset(), sign = off >= 0 ? "+" : "-", a = Math.abs(off);
  return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${sign}${p(Math.floor(a / 60))}'${p(a % 60)}'`;
}

export function toUnicodeCMap(fu: FontUse): string {
  const entries = [...fu.used].sort((a, b) => a[0] - b[0]);
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    blocks.push(`${chunk.length} beginbfchar\n${chunk.map(([g, s]) => `<${hex4(g)}> <${utf16hex(s)}>`).join("\n")}\nendbfchar`);
  }
  return [
    "/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
    "1 begincodespacerange", "<0000> <FFFF>", "endcodespacerange",
    ...blocks,
    "endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end",
  ].join("\n");
}

type Part = string | Uint8Array;

export type WriteOptions = { compress?: boolean; title: string; createdAt: number; lang?: string };
export const PAGE = { w: 595.28, h: 841.89 } as const;

/** Builds the file from finished page content streams and the fonts they used (keyed by resource name, e.g. "F1"). */
export async function writePdf(pages: string[], fonts: Record<string, FontUse>, opts: WriteOptions): Promise<Uint8Array> {
  const compress = opts.compress ?? true;
  const objs: Part[][] = [];
  const add = (...parts: Part[]) => { objs.push(parts); return objs.length; };
  const reserve = () => { objs.push([]); return objs.length; };
  const stream = async (dict: string, data: Uint8Array) => {
    const body = compress ? await deflate(data) : data;
    return add(`<< ${dict}${compress ? " /Filter /FlateDecode" : ""} /Length ${body.length} >>\nstream\n`, body, "\nendstream");
  };

  const fontRefs: string[] = [];
  for (const [res, fu] of Object.entries(fonts)) {
    const f = fu.font, k = 1000 / f.upm, sc = (v: number) => Math.round(v * k);
    const file = await stream(`/Length1 ${f.sfnt.length}`, f.sfnt);
    const desc = add(`<< /Type /FontDescriptor /FontName /${fu.name} /Flags ${fu.serif ? 34 : 32} /FontBBox [${f.bbox.map(sc).join(" ")}] /ItalicAngle 0 /Ascent ${sc(f.ascent)} /Descent ${sc(f.descent)} /CapHeight ${sc(f.capHeight)} /StemV 80 /FontFile2 ${file} 0 R >>`);
    const widths = [...fu.used.keys()].sort((a, b) => a - b).map((g) => `${g} [${sc(f.advances[g])}]`).join(" ");
    const cid = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${fu.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /DW 1000 /W [${widths}] /CIDToGIDMap /Identity >>`);
    const tu = await stream("", ascii(toUnicodeCMap(fu)));
    fontRefs.push(`/${res} ${add(`<< /Type /Font /Subtype /Type0 /BaseFont /${fu.name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${tu} 0 R >>`)} 0 R`);
  }
  const resources = add(`<< /Font << ${fontRefs.join(" ")} >> >>`);
  const pagesId = reserve();
  const kids: number[] = [];
  for (const content of pages) {
    const c = await stream("", ascii(content));
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources ${resources} 0 R /Contents ${c} 0 R >>`));
  }
  objs[pagesId - 1] = [`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`];
  const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (${opts.lang ?? "id-ID"}) /ViewerPreferences << /DisplayDocTitle true >> >>`);
  const info = add(`<< /Title ${pdfText(opts.title)} /Producer (Rasa) /CreationDate (${pdfDate(opts.createdAt)}) >>`);

  // Serialise: header (with a binary comment so tools treat the file as binary), objects, xref, trailer.
  const chunks: Uint8Array[] = [ascii("%PDF-1.7\n"), new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
  let off = chunks[0].length + chunks[1].length;
  const offsets: number[] = [];
  objs.forEach((parts, i) => {
    offsets.push(off);
    for (const p of [`${i + 1} 0 obj\n`, ...parts, "\nendobj\n"]) {
      const b = typeof p === "string" ? ascii(p) : p;
      chunks.push(b); off += b.length;
    }
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  chunks.push(ascii(`${xref}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${off}\n%%EOF\n`));
  const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
