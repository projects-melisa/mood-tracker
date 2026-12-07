// Drawing primitives on A4 pages. Coordinates are in pt from the top-left corner; the PDF's bottom-left origin is applied here.
import { fit, measure } from "./font";
import { PAGE, type FontUse } from "./writer";

export type FontKey = "regular" | "bold" | "serif";
export type Fonts = Record<FontKey, FontUse>;
export const RESOURCE: Record<FontKey, string> = { regular: "F1", bold: "F2", serif: "F3" };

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

  /** The text as it will be drawn in this font. */
  fit(fk: FontKey, s: string): string {
    const r = fit(this.fonts[fk].font, s);
    if (r.dropped) this.dropped = true;
    return r.text;
  }

  width(fk: FontKey, size: number, s: string): number { return measure(this.fonts[fk].font, this.fit(fk, s), size); }

  /** One line of text with its baseline at `y`. With align "right", `x` is the right edge; with "center", the middle. */
  text(fk: FontKey, size: number, x: number, y: number, s: string, color = "#000000", align: "left" | "right" | "center" = "left") {
    const str = this.fit(fk, s).replace(/\n/g, " ");
    if (!str) return;
    const w = measure(this.fonts[fk].font, str, size);
    const x0 = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    this.page.ops.push(`BT ${rgb(color)} rg /${RESOURCE[fk]} ${n(size)} Tf ${n(x0)} ${Y(y)} Td <${this.fonts[fk].hex(str)}> Tj ET`);
    this.page.text.push(str);
  }

  /** Greedy line breaking on spaces; a word wider than the line is broken between characters. Explicit newlines are kept. */
  wrap(fk: FontKey, size: number, width: number, s: string): string[] {
    const font = this.fonts[fk].font;
    const lines: string[] = [];
    for (const para of this.fit(fk, s).split("\n")) {
      let line = "";
      for (const word of para.split(/ +/)) {
        const tryLine = line ? `${line} ${word}` : word;
        if (measure(font, tryLine, size) <= width) { line = tryLine; continue; }
        if (line) lines.push(line);
        line = "";
        let rest = word;
        while (measure(font, rest, size) > width) {
          let cut = 1;
          const chars = [...rest];
          while (cut < chars.length && measure(font, chars.slice(0, cut + 1).join(""), size) <= width) cut++;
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
