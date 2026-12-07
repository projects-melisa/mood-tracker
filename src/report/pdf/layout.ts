// Page flow: a cursor that starts a new page when a block does not fit, headings kept with what follows, and tables
// whose header repeats on every page. Pages are laid out first and finished (footers) afterwards, so "dari n" is known.
import type { FontKey, Surface } from "./draw";
import { PAGE } from "./writer";

export const MARGIN = { top: 48, left: 46, right: 46, bottom: 56 } as const;
export const CONTENT_W = PAGE.w - MARGIN.left - MARGIN.right;
export const LEFT = MARGIN.left;
export const RIGHT = PAGE.w - MARGIN.right;

export const C = {
  ink: "#000000", title: "#1c2350", soft: "#444444", rule: "#9a9a9a", hair: "#c8c8c8", bar: "#d4d4d4", join: "#777777",
} as const;

/** Baseline of a line of `size` pt text in a line box of `lead` pt starting at `top`. */
export const baseline = (top: number, size: number, lead: number) => top + (lead - size) / 2 + size * 0.8;

export class Flow {
  y: number = MARGIN.top;
  /** Run after a page break, e.g. to repeat a table header. */
  onPage: (() => void) | null = null;

  constructor(readonly s: Surface) { s.addPage(); }

  get bottom() { return PAGE.h - MARGIN.bottom; }
  get room() { return this.bottom - this.y; }

  newPage() {
    this.s.addPage();
    this.y = MARGIN.top;
    this.onPage?.();
  }

  /** Starts a new page unless `h` pt still fit. */
  need(h: number) { if (this.y + h > this.bottom && this.y > MARGIN.top) this.newPage(); }

  /** Section heading (Young Serif 13/16, rule under it), kept on the page with `follow` pt of what comes after it. */
  heading(title: string, follow: number, x = LEFT, w = CONTENT_W) {
    this.section(follow);
    this.headingAt(title, x, w, this.y);
    this.y += 22;
  }

  /** The space above a section (none at the top of a page), with the heading and `follow` pt kept on one page. */
  section(follow: number) {
    this.need(16 + 22 + follow);
    if (this.y !== MARGIN.top) this.y += 16;
  }

  headingAt(title: string, x: number, w: number, y: number) {
    this.s.text("serif", 13, x, baseline(y, 13, 16), title, C.title);
    this.s.line(x, y + 18.5, x + w, y + 18.5, { width: 0.5, color: C.ink });
  }

  /** A wrapped paragraph. */
  para(text: string, o: { font?: FontKey; size?: number; lead?: number; color?: string; x?: number; w?: number; keep?: boolean } = {}) {
    const size = o.size ?? 10, lead = o.lead ?? 14, x = o.x ?? LEFT, w = o.w ?? CONTENT_W, fk = o.font ?? "regular";
    const lines = this.s.wrap(fk, size, w, text);
    if (o.keep !== false) this.need(lines.length * lead);
    for (const line of lines) {
      this.need(lead);
      this.s.text(fk, size, x, baseline(this.y, size, lead), line, o.color ?? C.ink);
      this.y += lead;
    }
  }
}

/** A column; `gap` is extra room on its right, e.g. after right-aligned numbers so the next column does not touch them. */
export type Col = { w: number; align?: "left" | "right"; gap?: number };
export type Cell = string;
const PAD_X = 3, PAD_Y = 3, SIZE = 9, LEAD = 12;

/** Wraps each cell to its column. */
export function cellLines(s: Surface, cols: Col[], cells: Cell[], fk: FontKey = "regular"): string[][] {
  return cols.map((c, i) => s.wrap(fk, SIZE, c.w - 2 * PAD_X - (c.gap ?? 0), cells[i] ?? ""));
}

export const rowHeight = (lines: string[][]) => Math.max(1, ...lines.map((l) => l.length)) * LEAD + 2 * PAD_Y;

export function drawRow(f: Flow, cols: Col[], lines: string[][], o: { x?: number; font?: FontKey; color?: string; rule?: "head" | "row" | "none" } = {}) {
  const h = rowHeight(lines);
  let x = o.x ?? LEFT;
  cols.forEach((c, i) => {
    lines[i].forEach((line, j) => {
      const by = baseline(f.y + PAD_Y + j * LEAD, SIZE, LEAD);
      if (c.align === "right") f.s.text(o.font ?? "regular", SIZE, x + c.w - PAD_X - (c.gap ?? 0), by, line, o.color ?? C.ink, "right");
      else f.s.text(o.font ?? "regular", SIZE, x + PAD_X, by, line, o.color ?? C.ink);
    });
    x += c.w;
  });
  const total = cols.reduce((a, c) => a + c.w, 0), x0 = o.x ?? LEFT;
  if (o.rule === "head") f.s.line(x0, f.y + h, x0 + total, f.y + h, { width: 0.6, color: C.ink });
  else if (o.rule !== "none") f.s.line(x0, f.y + h, x0 + total, f.y + h, { width: 0.4, color: C.hair });
  f.y += h;
}

/** A table: header row in bold under a black rule, rows under hairlines; rows never split and the header repeats on each page. */
export function table(f: Flow, cols: Col[], header: string[], rows: Cell[][], x = LEFT) {
  const head = cellLines(f.s, cols, header, "bold");
  const drawHead = () => drawRow(f, cols, head, { x, font: "bold", rule: "head" });
  const firstRow = rows.length ? rowHeight(cellLines(f.s, cols, rows[0])) : 0;
  f.need(rowHeight(head) + firstRow);
  drawHead();
  const prev = f.onPage;
  f.onPage = drawHead;
  for (const r of rows) {
    const lines = cellLines(f.s, cols, r);
    f.need(rowHeight(lines));
    drawRow(f, cols, lines, { x });
  }
  f.onPage = prev;
}
