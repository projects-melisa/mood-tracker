// Drawing primitives on A4 pages. Coordinates are in pt from the top-left corner; the PDF's bottom-left origin is applied here.
import { fit, type Font } from "./font";
import { PAGE, type FontUse } from "./writer";

export type FontKey = "regular" | "bold" | "serif";
/** A typeface as the report uses it: the Latin font, and optionally its latin-ext subset for the letters Latin lacks (Ł, ş, ğ, Đ). */
export type Face = { main: FontUse; ext?: FontUse };
export type Fonts = Record<FontKey, Face>;
/** PDF resource names: the main font, then its fallback. */
export const RESOURCE: Record<FontKey, [string, string]> = { regular: ["F1", "F4"], bold: ["F2", "F5"], serif: ["F3", "F6"] };

const n = (x: number) => String(Math.round(x * 100) / 100);
const rgb = (hex: string) => [1, 3, 5].map((i) => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");
const Y = (y: number) => n(PAGE.h - y);

type Stroke = { width?: number; color?: string; dash?: number[] };
type Paint = { fill?: string; stroke?: string; width?: number };

export class Surface {
  readonly pages: { ops: string[]; text: string[] }[] = [];
  /** True once any character had to be removed or replaced (emoji, other scripts). */
  dropped = false;

  constructor(readonly fonts: Fonts) {}

  /** The page being drawn on: the newest one, unless set (footers are drawn on every page at the end). */
  current = -1;
  get page() { return this.pages[this.current]; }
  addPage() { this.pages.push({ ops: [], text: [] }); this.current = this.pages.length - 1; }

  private list(fk: FontKey): Font[] { const f = this.fonts[fk]; return f.ext ? [f.main.font, f.ext.font] : [f.main.font]; }

  /** The text as it will be drawn in this face. */
  fit(fk: FontKey, s: string): string {
    const r = fit(this.list(fk), s);
    if (r.dropped) this.dropped = true;
    return r.text;
  }

  /** Whether drawing `s` would lose characters (emoji removed, other scripts marked), without recording it. */
  lossy(fk: FontKey, s: string): boolean { return fit(this.list(fk), s).dropped; }

  /** Splits already-fitted text into runs, each drawn with the font of the face that has its glyphs. */
  private runs(fk: FontKey, str: string): { use: FontUse; text: string }[] {
    const { main, ext } = this.fonts[fk];
    const out: { use: FontUse; text: string }[] = [];
    for (const ch of str) {
      const use = ext && !main.font.cmap.has(ch.codePointAt(0)!) && ext.font.cmap.has(ch.codePointAt(0)!) ? ext : main;
      const last = out.at(-1);
      if (last && last.use === use) last.text += ch;
      else out.push({ use, text: ch });
    }
    return out;
  }

  /** Width of already-fitted text. No kerning, so measuring and drawing always agree. */
  private measure(fk: FontKey, str: string, size: number): number {
    let w = 0;
    for (const r of this.runs(fk, str)) {
      const f = r.use.font;
      let units = 0;
      for (const ch of r.text) units += f.advances[f.cmap.get(ch.codePointAt(0)!) ?? 0];
      w += (units / f.upm) * size;
    }
    return w;
  }

  width(fk: FontKey, size: number, s: string): number { return this.measure(fk, this.fit(fk, s), size); }

  /** One line of text with its baseline at `y`. With align "right", `x` is the right edge; with "center", the middle. */
  text(fk: FontKey, size: number, x: number, y: number, s: string, color = "#000000", align: "left" | "right" | "center" = "left") {
    const str = this.fit(fk, s).replace(/\n/g, " ");
    if (!str) return;
    const w = this.measure(fk, str, size);
    let x0 = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    for (const r of this.runs(fk, str)) {
      const res = RESOURCE[fk][r.use === this.fonts[fk].main ? 0 : 1];
      this.page.ops.push(`BT ${rgb(color)} rg /${res} ${n(size)} Tf ${n(x0)} ${Y(y)} Td <${r.use.hex(r.text)}> Tj ET`);
      x0 += this.measure(fk, r.text, size);
    }
    this.page.text.push(str);
  }

  /** Greedy line breaking on spaces; a word wider than the line is broken between characters. Explicit newlines are kept. */
  wrap(fk: FontKey, size: number, width: number, s: string): string[] {
    const lines: string[] = [];
    for (const para of this.fit(fk, s).split("\n")) {
      let line = "";
      for (const word of para.split(/ +/)) {
        const tryLine = line ? `${line} ${word}` : word;
        if (this.measure(fk, tryLine, size) <= width) { line = tryLine; continue; }
        if (line) lines.push(line);
        line = "";
        let rest = word;
        while (this.measure(fk, rest, size) > width) {
          let cut = 1;
          const chars = [...rest];
          while (cut < chars.length && this.measure(fk, chars.slice(0, cut + 1).join(""), size) <= width) cut++;
          lines.push(chars.slice(0, cut).join(""));
          rest = chars.slice(cut).join("");
        }
        line = rest;
      }
      lines.push(line);
    }
    return lines;
  }

  line(x1: number, y1: number, x2: number, y2: number, s: Stroke = {}) {
    this.page.ops.push(`q ${n(s.width ?? 0.5)} w ${rgb(s.color ?? "#000000")} RG ${s.dash ? `[${s.dash.map(n).join(" ")}] 0 d ` : ""}${n(x1)} ${Y(y1)} m ${n(x2)} ${Y(y2)} l S Q`);
  }

  /** A polyline through the points (used to join consecutive logged days). */
  path(points: [number, number][], s: Stroke = {}) {
    if (points.length < 2) return;
    const d = points.map(([x, y], i) => `${n(x)} ${Y(y)} ${i ? "l" : "m"}`).join(" ");
    this.page.ops.push(`q ${n(s.width ?? 0.5)} w ${rgb(s.color ?? "#000000")} RG 1 J 1 j ${d} S Q`);
  }

  rect(x: number, y: number, w: number, h: number, p: Paint) {
    this.page.ops.push(`q ${this.paint(p)} ${n(x)} ${Y(y + h)} ${n(w)} ${n(h)} re ${this.op(p)} Q`);
  }

  circle(cx: number, cy: number, r: number, p: Paint) {
    const k = 0.5523 * r, X = (v: number) => n(cx + v), YY = (v: number) => Y(cy - v);
    const d = [
      `${X(r)} ${YY(0)} m`,
      `${X(r)} ${YY(k)} ${X(k)} ${YY(r)} ${X(0)} ${YY(r)} c`,
      `${X(-k)} ${YY(r)} ${X(-r)} ${YY(k)} ${X(-r)} ${YY(0)} c`,
      `${X(-r)} ${YY(-k)} ${X(-k)} ${YY(-r)} ${X(0)} ${YY(-r)} c`,
      `${X(k)} ${YY(-r)} ${X(r)} ${YY(-k)} ${X(r)} ${YY(0)} c`,
    ].join(" ");
    this.page.ops.push(`q ${this.paint(p)} ${d} ${this.op(p)} Q`);
  }

  private paint(p: Paint) {
    return [p.fill ? `${rgb(p.fill)} rg` : "", p.stroke ? `${rgb(p.stroke)} RG ${n(p.width ?? 0.5)} w` : ""].filter(Boolean).join(" ");
  }
  private op(p: Paint) { return p.fill && p.stroke ? "B" : p.fill ? "f" : "S"; }
}
