// TrueType fonts for the PDF: WOFF 1.0 -> sfnt (ISO/W3C WOFF 1.0), plus the few tables the writer and layout need.

/** Runs bytes through a CompressionStream or DecompressionStream. Avoids Blob.stream(), which jsdom lacks. */
export async function pipeBytes(bytes: Uint8Array, stream: TransformStream<Uint8Array, Uint8Array>): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes); c.close(); } });
  const reader = source.pipeThrough(stream).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); size += value.length;
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** zlib format ("deflate" in the Compression Streams spec), which is what WOFF tables and PDF FlateDecode use. */
export const inflate = (b: Uint8Array) => pipeBytes(b, new DecompressionStream("deflate") as unknown as TransformStream<Uint8Array, Uint8Array>);
export const deflate = (b: Uint8Array) => pipeBytes(b, new CompressionStream("deflate") as unknown as TransformStream<Uint8Array, Uint8Array>);

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const tagOf = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

/** The OpenType table checksum: the sum of big-endian uint32 words, zero-padded to 4 bytes. */
export function tableChecksum(b: Uint8Array): number {
  const padded = b.length % 4 ? (() => { const p = new Uint8Array(b.length + 4 - (b.length % 4)); p.set(b); return p; })() : b;
  const v = view(padded);
  let sum = 0;
  for (let i = 0; i < padded.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  return sum;
}

/** WOFF 1.0 to a valid sfnt: tables sorted by tag, binary-search fields, checksums, 4-byte padding, head.checkSumAdjustment. */
export async function woffToSfnt(woff: Uint8Array): Promise<Uint8Array> {
  const w = view(woff);
  if (tagOf(woff, 0) !== "wOFF") throw new Error("not a WOFF 1.0 file");
  const flavor = w.getUint32(4), n = w.getUint16(12);
  const tables: { tag: string; data: Uint8Array }[] = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20;
    const off = w.getUint32(o + 4), comp = w.getUint32(o + 8), orig = w.getUint32(o + 12);
    const raw = woff.subarray(off, off + comp);
    const data = comp < orig ? await inflate(raw) : raw.slice();
    if (data.length !== orig) throw new Error("WOFF table has the wrong length");
    tables.push({ tag: tagOf(woff, o), data });
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));
  const dirLen = 12 + 16 * n;
  const total = dirLen + tables.reduce((s, t) => s + t.data.length + ((4 - (t.data.length % 4)) % 4), 0);
  const out = new Uint8Array(total);
  const v = view(out);
  const pow = 2 ** Math.floor(Math.log2(n));
  v.setUint32(0, flavor); v.setUint16(4, n);
  v.setUint16(6, pow * 16); v.setUint16(8, Math.log2(pow)); v.setUint16(10, n * 16 - pow * 16);
  let pos = dirLen, headAt = -1;
  tables.forEach((t, i) => {
    if (t.tag === "head") { t.data[8] = t.data[9] = t.data[10] = t.data[11] = 0; headAt = pos; }
    const o = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[o + k] = t.tag.charCodeAt(k);
    v.setUint32(o + 4, tableChecksum(t.data)); v.setUint32(o + 8, pos); v.setUint32(o + 12, t.data.length);
    out.set(t.data, pos);
    pos += t.data.length + ((4 - (t.data.length % 4)) % 4);
  });
  if (headAt >= 0) v.setUint32(headAt + 8, (0xb1b0afba - tableChecksum(out)) >>> 0);
  return out;
}

export type Font = {
  sfnt: Uint8Array;
  upm: number;
  advances: number[];
  cmap: Map<number, number>;
  ascent: number; descent: number; capHeight: number;
  bbox: [number, number, number, number];
};

/** Reads an sfnt's table directory. */
export function sfntTables(sfnt: Uint8Array): Map<string, Uint8Array> {
  const v = view(sfnt), n = v.getUint16(4);
  const m = new Map<string, Uint8Array>();
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    m.set(tagOf(sfnt, o), sfnt.subarray(v.getUint32(o + 8), v.getUint32(o + 8) + v.getUint32(o + 12)));
  }
  return m;
}

function readCmap(cm: Uint8Array): Map<number, number> {
  const v = view(cm), n = v.getUint16(2);
  let f4 = -1, f12 = -1;
  for (let i = 0; i < n; i++) {
    const pid = v.getUint16(4 + i * 8), eid = v.getUint16(6 + i * 8), off = v.getUint32(8 + i * 8);
    const fmt = v.getUint16(off);
    if (fmt === 12 && (pid === 3 && eid === 10 || pid === 0)) f12 = off;
    if (fmt === 4 && (pid === 3 && eid === 1 || pid === 0)) f4 = f4 < 0 ? off : f4;
  }
  const map = new Map<number, number>();
  if (f4 >= 0) {
    const segX2 = v.getUint16(f4 + 6), ends = f4 + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    for (let s = 0; s < segX2 / 2; s++) {
      const end = v.getUint16(ends + s * 2), start = v.getUint16(starts + s * 2), delta = v.getInt16(deltas + s * 2), ro = v.getUint16(ranges + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let g = ro === 0 ? (c + delta) & 0xffff : v.getUint16(ranges + s * 2 + ro + (c - start) * 2);
        if (ro !== 0 && g) g = (g + delta) & 0xffff;
        if (g) map.set(c, g);
      }
    }
  }
  if (f12 >= 0) {
    const groups = v.getUint32(f12 + 12);
    for (let i = 0; i < groups; i++) {
      const o = f12 + 16 + i * 12, s = v.getUint32(o), e = v.getUint32(o + 4), g = v.getUint32(o + 8);
      for (let c = s; c <= e; c++) if (g + c - s) map.set(c, g + c - s);
    }
  }
  return map;
}

export function parseFont(sfnt: Uint8Array): Font {
  const t = sfntTables(sfnt);
  const need = (tag: string) => { const x = t.get(tag); if (!x) throw new Error(`font has no ${tag} table`); return view(x); };
  const head = need("head"), hhea = need("hhea"), maxp = need("maxp"), hmtx = need("hmtx");
  const upm = head.getUint16(18);
  const numHM = hhea.getUint16(34), numGlyphs = maxp.getUint16(4);
  const advances: number[] = [];
  for (let g = 0; g < numGlyphs; g++) advances.push(hmtx.getUint16(4 * Math.min(g, numHM - 1)));
  const os2 = t.get("OS/2");
  const capHeight = os2 && view(os2).getUint16(0) >= 2 && os2.length >= 90 ? view(os2).getInt16(88) : Math.round(upm * 0.7);
  return {
    sfnt, upm, advances, cmap: readCmap(t.get("cmap")!),
    ascent: hhea.getInt16(4), descent: hhea.getInt16(6), capHeight,
    bbox: [head.getInt16(36), head.getInt16(38), head.getInt16(40), head.getInt16(42)],
  };
}

export async function loadFont(woff: Uint8Array): Promise<Font> {
  return parseFont(await woffToSfnt(woff));
}

const DROP = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}︎️‍⃣]/gu;
const SPACES = /[ -   　\t]/g;

/** What stands in for a run of characters no embedded font can draw (other scripts): visibly not the person's own text. */
export const MISSING_MARK = "[…]";
const HOLE = "\u0000"; // a control character, which never survives into `text` otherwise (they become spaces)
const HOLES = /\u0000(?:[ \p{P}\p{M}]*\u0000)*/gu;

/**
 * Makes a string drawable with `fonts` (a font and its fallbacks, e.g. the latin-ext subset): emoji, variation selectors and
 * joiners are removed, unusual spaces become spaces, and each run of other characters without a glyph (with the spaces and
 * punctuation between them) becomes one MISSING_MARK, never "?", which would read as the person's own question mark.
 * `dropped` says whether anything was lost.
 */
export function fit(fonts: Font | Font[], s: string): { text: string; dropped: boolean } {
  const list = Array.isArray(fonts) ? fonts : [fonts];
  let dropped = false;
  const base = s.normalize("NFC").replace(SPACES, " ").replace(/\r\n?/g, "\n").replace(DROP, (m) => {
    if (m.codePointAt(0)! <= 0xff) return m; // © and ® are pictographic too, and the font has them
    dropped = true;
    return "";
  });
  let text = "";
  for (const ch of base) {
    const c = ch.codePointAt(0)!;
    if (c === 10 || list.some((f) => f.cmap.has(c))) text += ch;
    else if (c < 32) text += " ";
    else { text += HOLE; dropped = true; }
  }
  return { text: dropped ? text.replace(HOLES, MISSING_MARK) : text, dropped };
}
