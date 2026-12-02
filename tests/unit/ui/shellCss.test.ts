// Rules for the desktop shell that jsdom cannot render, read straight from src/styles.css.
// What they protect: the printed summary (laid out at paper width), mobile (no desktop rule leaks below 768px), and focus not hidden (2.4.11).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../..");
const css = readFileSync(join(root, "src/styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

type Block = { query: string; body: string };

/** Every `@media` block, with balanced braces (nested rules and all). */
function mediaBlocks(source: string): Block[] {
  const out: Block[] = [];
  for (const m of source.matchAll(/@media\s+([^{]+)\{/g)) {
    let depth = 1, i = m.index! + m[0].length;
    while (depth > 0 && i < source.length) { const c = source[i++]; if (c === "{") depth++; else if (c === "}") depth--; }
    out.push({ query: m[1].trim(), body: source.slice(m.index! + m[0].length, i - 1) });
  }
  return out;
}

/** The stylesheet with every @media block cut out: what applies at every width and in print. */
function topLevel(source: string): string {
  let out = source, guard = 0;
  for (let m = /@media\s+[^{]+\{/.exec(out); m && guard++ < 100; m = /@media\s+[^{]+\{/.exec(out)) {
    let depth = 1, i = m.index + m[0].length;
    while (depth > 0 && i < out.length) { const c = out[i++]; if (c === "{") depth++; else if (c === "}") depth--; }
    out = out.slice(0, m.index) + out.slice(i);
  }
  return out;
}

const blocks = mediaBlocks(css);
const desktop = blocks.find((b) => b.query === "screen and (min-width: 1024px)")!;
const tablet = blocks.find((b) => b.query === "screen and (min-width: 768px)")!;
const plain = topLevel(css);
const rule = (source: string, selector: string) => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`).exec(source)?.[1];
};

describe("desktop rules never reach print or small screens", () => {
  it("has a tablet block and a desktop block, both for screens only", () => {
    expect(tablet, "@media screen and (min-width: 768px)").toBeDefined();
    expect(desktop, "@media screen and (min-width: 1024px)").toBeDefined();
  });

  it("writes every min-width media query as `screen and (min-width: …)`, except the existing 560px mood-face size", () => {
    const bare = blocks.map((b) => b.query).filter((q) => /min-width/.test(q) && !/^screen\b/.test(q));
    expect(bare).toEqual(["(min-width: 560px)"]);
  });

  it("keeps the rail, the app grid and the per-screen selectors out of the stylesheet's unconditional rules, apart from rules that draw nothing", () => {
    expect(rule(plain, ".rail")?.replace(/\s+/g, "")).toBe("display:contents;");
    expect(plain).not.toMatch(/\.rail\s*[^{]*\{[^}]*(position|grid|flex|height|padding|background)/);
    expect(plain).not.toMatch(/main\[data-screen/);
    expect(rule(plain, ".app")).not.toMatch(/display|grid/);
    expect(rule(plain, ".brand")?.replace(/\s+/g, "")).toBe("display:none;");
  });

  it("hides the rail when printing", () => {
    const print = blocks.find((b) => b.query === "print")!;
    expect(print.body).toMatch(/\.rail\b[^{]*\{[^}]*display:\s*none/);
  });
});

describe("the privacy notice keeps a reading measure on a wider page", () => {
  it("limits the prose card and the lines around it to 60ch plus padding, centred, from 768px", () => {
    const r = /main\[data-screen="privacy"\] > \.card\.prose[^{]*\{([^}]*)\}/.exec(tablet.body)![1];
    expect(r).toMatch(/max-width:\s*calc\(60ch \+ 80px\)/);
    expect(r).toMatch(/margin-inline:\s*auto/);
    expect(tablet.body).toMatch(/main\[data-screen="privacy"\] > \.head[^{]*main\[data-screen="privacy"\] > \.about\s*\{[^}]*max-width:\s*calc\(60ch \+ 80px\)/);
  });
});

describe("the side rail from 1024px", () => {
  it("is opaque and sticky, and a stylesheet-level variable gives its width", () => {
    const r = rule(desktop.body, ".rail")!;
    expect(r).toMatch(/background:\s*var\(--bg\)/);
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(/overflow-y:\s*auto/);
    expect(r).not.toMatch(/transparent|backdrop-filter|rgba?\(/);
  });

  it("paints the navigation inside it with an opaque colour too", () => {
    const r = rule(desktop.body, ".tabbar")!;
    expect(r).toMatch(/position:\s*static/);
    expect(r).toMatch(/background:\s*var\(--bg\)/);
    expect(r).not.toMatch(/transparent|backdrop-filter|color-mix|rgba?\(/);
  });

  it("declares --rail-w and --gutter inside the media query, not in the :root block that carries the colour tokens", () => {
    const firstRoot = /:root\s*\{([^}]*)\}/.exec(css)![1];
    expect(firstRoot).not.toMatch(/--rail-w|--gutter/);
    expect(desktop.body).toMatch(/--rail-w:\s*232px/);
    expect(desktop.body).toMatch(/--gutter:\s*40px/);
  });

  it("makes the navigation items at least 44px tall and their label at least 15px", () => {
    const r = rule(desktop.body, ".tabbar button")!;
    expect(Number(/min-height:\s*(\d+)px/.exec(r)![1])).toBeGreaterThanOrEqual(44);
    expect(Number(/font-size:\s*(\d+)px/.exec(r)![1])).toBeGreaterThanOrEqual(15);
  });

  it("keeps the focus ring inside the rail's padding, so overflow-y: auto cannot clip it", () => {
    const pad = Number(/padding:\s*\d+px\s+(\d+)px/.exec(rule(desktop.body, ".rail")!)![1]);
    // The ring is 2.5px thick at a 2px offset (src/styles.css :focus-visible).
    expect(pad).toBeGreaterThanOrEqual(Math.ceil(2.5 + 2));
  });

  it("stops the shell growing at 1512px, centred", () => {
    const r = rule(desktop.body, ".app")!;
    expect(r).toMatch(/max-width:\s*1512px/);
    expect(r).toMatch(/margin-inline:\s*auto/);
  });
});

describe("nothing sticks over the content, so a focused control stays visible (2.4.11)", () => {
  it("makes the status bar and notices static from 1024px, where the rail sticks at the top", () => {
    const r = /\.app > \.statusbar[^{]*\{([^}]*)\}/.exec(desktop.body)![1];
    expect(r).toMatch(/position:\s*static/);
    expect(r).toMatch(/grid-column:\s*1\s*\/\s*-1/);
  });

  it("keeps the base scroll-padding for the fixed tab bar and sticky status bar below 1024px (bottom at least 80px)", () => {
    const base = rule(plain, "html")!;
    expect(Number(/scroll-padding-top:\s*(\d+)px/.exec(base)![1])).toBe(56);
    expect(Number(/scroll-padding-bottom:\s*(\d+)px/.exec(base)![1])).toBeGreaterThanOrEqual(80);
  });

  it("sets desktop scroll-padding: the top for a page with nothing stuck above it, the bottom at least 80px", () => {
    const r = rule(desktop.body, "html")!;
    expect(Number(/scroll-padding-top:\s*(\d+)px/.exec(r)![1])).toBeLessThan(56);
    expect(Number(/scroll-padding-bottom:\s*(\d+)px/.exec(r)![1])).toBeGreaterThanOrEqual(80);
  });

  it("clears the install sheet at the bottom while it is up: its height (about 140px) plus its 24px offset", () => {
    const r = rule(desktop.body, "html:has(.install-sheet)")!;
    const sheetBottom = Number(/bottom:\s*calc\(env\(safe-area-inset-bottom\) \+ (\d+)px\)/.exec(rule(desktop.body, ".install-sheet")!)![1]);
    expect(Number(/scroll-padding-bottom:\s*(\d+)px/.exec(r)![1])).toBeGreaterThanOrEqual(140 + sheetBottom);
  });
});

describe("the install sheet on desktop", () => {
  it("is centred on the content column: half the rail to the right of the viewport's middle", () => {
    const r = rule(desktop.body, ".install-sheet")!;
    expect(r).toMatch(/left:\s*calc\(50%\s*\+\s*var\(--rail-w\)\s*\/\s*2\)/);
    expect(r).toMatch(/width:\s*min\(560px,\s*calc\(100vw\s*-\s*var\(--rail-w\)\s*-\s*2\s*\*\s*var\(--gutter\)\)\)/);
  });

  it("keeps the base transform, so the slide-in animation still lines up", () => {
    expect(rule(plain, ".install-sheet")).toMatch(/transform:\s*translateX\(-50%\)/);
    expect(rule(desktop.body, ".install-sheet")).not.toMatch(/transform/);
  });

  it("steps aside while the check-in details are open", () => {
    expect(desktop.body).toMatch(/\.app:has\(\.checkin \.details\) \.install-sheet\s*\{[^}]*display:\s*none/);
  });
});

describe("the skip link", () => {
  it("is off-screen until it has keyboard focus, then drawn like the primary button", () => {
    const base = rule(plain, ".skip-link")!;
    expect(base).toMatch(/position:\s*fixed/);
    expect(base).toMatch(/translateY\(-200%\)/);
    expect(base).toMatch(/background:\s*var\(--accent\)/);
    expect(base).toMatch(/color:\s*var\(--accent-ink\)/);
    expect(rule(plain, ".skip-link:focus-visible")).toMatch(/transform:\s*none/);
  });
});

describe("source hygiene for the shell", () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const src = walk(join(root, "src"));

  it("never switches markup by viewport: no width or height media query in JS, no useMediaQuery, no window size", () => {
    // matchMedia itself is fine for display-mode and reduced motion; a size query is not.
    const bySize = /matchMedia\(\s*["'`][^"'`]*\b(?:width|height)\b|useMediaQuery|innerWidth|innerHeight|clientWidth|visualViewport/;
    const hits = src.filter((f) => /\.(ts|tsx)$/.test(f)).filter((f) => bySize.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });

  it("has no impeccable-disable comment anywhere in src/", () => {
    expect(src.filter((f) => /impeccable-disable/.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});
