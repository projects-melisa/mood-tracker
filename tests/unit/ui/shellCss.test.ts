// Rules for the desktop shell that jsdom cannot render, read straight from src/styles.css.
// What they protect: the printed summary (laid out at paper width), mobile (no desktop rule leaks below 768px), and focus not hidden (2.4.11).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { css, mediaBlocks, root, rule, topLevel } from "./cssBlocks";

const blocks = mediaBlocks(css);
const desktop = blocks.find((b) => b.query === "screen and (min-width: 1024px)")!;
const tablet = blocks.find((b) => b.query === "screen and (min-width: 768px)")!;
const plain = topLevel(css);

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

describe("a focused control is not hidden under the install sheet below 1024px (2.4.11)", () => {
  it("adds room at the bottom while the sheet is up: tab bar, the 72px gap and the sheet's height, 272px or more", () => {
    const r = rule(plain, "html:has(.install-sheet)")!;
    expect(r, "an unconditional rule, so it covers phones and tablets").toBeDefined();
    expect(Number(/scroll-padding-bottom:\s*calc\(env\(safe-area-inset-bottom\) \+ (\d+)px\)/.exec(r)![1])).toBeGreaterThanOrEqual(272);
  });

  it("is written before the desktop block, so the desktop value (no tab bar) still wins from 1024px", () => {
    expect(css.indexOf("html:has(.install-sheet)")).toBeLessThan(css.indexOf("@media screen and (min-width: 1024px)"));
    expect(rule(desktop.body, "html:has(.install-sheet)")).toMatch(/scroll-padding-bottom:\s*200px/);
  });
});

describe("the install sheet keeps its reduced-motion rule", () => {
  it("fades instead of sliding, and the rule comes after the sheet's own animation shorthand", () => {
    const sheet = css.search(/^\.install-sheet \{/m);
    const after = css.slice(sheet);
    expect(rule(plain, ".install-sheet")).toMatch(/animation:\s*sheet-in/);
    const reduce = /@media \(prefers-reduced-motion: reduce\) \{\s*\.install-sheet \{\s*animation-name:\s*fade;\s*\}\s*\}/.exec(after);
    expect(reduce, "a reduced-motion block for .install-sheet after the rule that sets `animation`").not.toBeNull();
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

describe("the current navigation item in Windows High Contrast", () => {
  it("is underlined, because forced colours remove its fill and only the weight is left", () => {
    const block = blocks.find((b) => b.query === "(forced-colors: active)");
    expect(block, "@media (forced-colors: active)").toBeDefined();
    expect(rule(block!.body, '.tabbar button[aria-current="page"] span')).toMatch(/text-decoration:\s*underline/);
  });

  it("leaves the normal look alone: no underline on the current item outside forced colours", () => {
    expect(plain + desktop.body + tablet.body).not.toMatch(/aria-current[^{]*\{[^}]*text-decoration/);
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

  it("has no detector-disable comment anywhere in src/ (the directive is spelled in two parts so this file does not contain it)", () => {
    const directive = new RegExp(["impeccable", "disable"].join("-"));
    expect(src.filter((f) => directive.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});

describe("the in-app notification banner (src/views/PushBanner.tsx)", () => {
  const z = (source: string, selector: string) => Number(/z-index:\s*(\d+)/.exec(rule(source, selector) ?? "")?.[1] ?? NaN);

  it("floats above the status bar, the tab bar and the install sheet, and under dialogs and the skip link", () => {
    const banner = z(plain, ".push-banner");
    for (const below of [".statusbar", ".install-sheet"]) expect(banner, below).toBeGreaterThan(z(plain, below));
    expect(banner).toBeGreaterThan(Number(/\.tabbar\s*\{[^}]*z-index:\s*(\d+)/.exec(plain)![1]));
    for (const above of [".dialog-root", ".skip-link"]) expect(banner, above).toBeLessThan(z(plain, above));
  });

  it("sits under the top safe-area inset on phones, at most 560px wide with 8px either side", () => {
    const r = rule(plain, ".push-banner")!;
    expect(r).toMatch(/position:\s*fixed/);
    expect(r).toMatch(/top:\s*calc\(env\(safe-area-inset-top\) \+ 8px\)/);
    expect(r).toMatch(/width:\s*min\(560px, calc\(100% - 16px\)\)/);
  });

  it("from 1024px sits top-right, 24px in from the shell's edge, 360px wide (inside the screen-only desktop block)", () => {
    const r = rule(desktop.body, ".push-banner")!;
    expect(r).toMatch(/top:\s*24px/);
    expect(r).toMatch(/right:\s*max\(24px, calc\(\(100% - 1512px\) \/ 2 \+ 24px\)\)/);
    expect(r).toMatch(/width:\s*360px/);
  });

  it("shows the grabber only where there is a finger to swipe with", () => {
    expect(rule(plain, ".pb-grabber")).toMatch(/display:\s*none/);
    const coarse = blocks.find((b) => b.query === "(pointer: coarse)")!;
    expect(rule(coarse.body, ".pb-grabber")).toMatch(/display:\s*block/);
  });
});
