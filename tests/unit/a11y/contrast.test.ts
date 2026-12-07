// WCAG 1.4.3 (text 4.5:1) and 1.4.11 (UI parts 3:1), worked out from the colour tokens in src/styles.css in both themes.
// jsdom cannot compute contrast, so axe's own color-contrast rule is run in Chrome (reviews/a11y.md); this keeps the tokens honest.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Vitest runs from the project root.
const css = readFileSync("src/styles.css", "utf8");

/** The `--token: value` pairs declared in the first block that follows `selector`. */
function block(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  expect(start, `block ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const light = block(":root {");
const dark = { ...light, ...block(':root[data-theme="dark"]') };
const darkAuto = { ...light, ...block(":root:not([data-theme=\"light\"])") };

const channel = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
function luminance(hex: string) {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(h.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const themes = { light, dark } as const;

describe("dark theme tokens", () => {
  it("are declared the same for the OS preference and for the manual switch", () => {
    for (const [k, v] of Object.entries(dark)) expect(darkAuto[k], k).toBe(v);
  });
});

describe("the floating banner's tone (--float)", () => {
  // The banner's text is ink, ink-2 and muted on --float, so --float must be one of the surfaces those are tested on above.
  it("is the card colour in light, lifted by the install sheet's shadow", () => {
    expect(light["--float"]).toBe("var(--surface)");
    expect(light["--float-shadow"]).toBe("0 12px 32px rgb(28 35 80 / 0.18), 0 2px 6px rgb(28 35 80 / 0.08)");
  });
  it("is the raised tone in dark, with no shadow (dark separates by tone only)", () => {
    for (const d of [dark, darkAuto]) {
      expect(d["--float"]).toBe("var(--raised)");
      expect(d["--float-shadow"]).toBe("none");
    }
  });
  it.each(Object.entries({ light, dark }))("keeps its text at 4.5:1 in the %s theme", (_name, tokens) => {
    const bg = tokens[tokens["--float"].replace(/^var\((--[\w-]+)\)$/, "$1")];
    for (const fg of ["--ink", "--ink-2", "--muted"]) expect(ratio(tokens[fg], bg), fg).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each(Object.entries(themes))("colour contrast, %s theme", (_name, tokens) => {
  const surfaces = ["--bg", "--surface", "--raised"];

  it.each(["--ink", "--ink-2", "--muted"])("text colour %s reads at 4.5:1 on the page, a card and a raised panel (1.4.3)", (fg) => {
    for (const bg of surfaces) expect(ratio(tokens[fg], tokens[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["--danger", "--up"])("status text %s reads at 4.5:1 on the page and on cards (1.4.3)", (fg) => {
    for (const bg of ["--bg", "--surface"]) expect(ratio(tokens[fg], tokens[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("button text reads at 4.5:1 on the primary and the danger button (1.4.3)", () => {
    expect(ratio(tokens["--accent-ink"], tokens["--accent"])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(tokens["--accent-ink"], tokens["--danger"])).toBeGreaterThanOrEqual(4.5);
  });

  it("text-field borders and the focus ring reach 3:1 on the page and on cards (1.4.11)", () => {
    for (const bg of ["--bg", "--surface"]) {
      expect(ratio(tokens["--field"], tokens[bg]), `--field on ${bg}`).toBeGreaterThanOrEqual(3);
      expect(ratio(tokens["--accent"], tokens[bg]), `--accent on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe.each(Object.entries(themes))("data marks, %s theme (1.4.11)", (_name, tokens) => {
  // Calendar days, bars and chart points: the mood colour, with the edge from `color-mix(in srgb, var(--c) 40%, var(--ink))` when --edge-w is above 0.
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  const mix = (c: string, ink: string) => "#" + [0, 2, 4].map((i) => hex(0.4 * parseInt(c.slice(1 + i, 3 + i), 16) + 0.6 * parseInt(ink.slice(1 + i, 3 + i), 16))).join("");
  const edged = parseFloat(tokens["--edge-w"]) > 0;

  it.each(["--m1", "--m2", "--m3", "--m4", "--m5"])("the mark for %s reaches 3:1 on a card and on a raised panel", (m) => {
    const mark = edged ? mix(tokens[m], tokens["--ink"]) : tokens[m];
    for (const bg of ["--surface", "--raised"]) expect(ratio(mark, tokens[bg]), `${m} on ${bg}`).toBeGreaterThanOrEqual(3);
  });
});

describe("the dark theme's mark for 'biasa'", () => {
  // Cool in dark: a warm grey read as brown beside the indigo-black surfaces. (The light theme's mark is a warm stone on the cotton ground.)
  it.each([["dark", dark], ["automatic dark", darkAuto]] as const)("is a cool neutral in the %s theme (blue channel above red)", (_n, tokens) => {
    const [r, , b] = [1, 3, 5].map((i) => parseInt(tokens["--m3"].slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r);
  });
});

describe("selected chips (1.4.3)", () => {
  // `.chip.q-red.on { background: var(--q-red); ...; color: #14181f; }` and so on
  const chips = [...css.matchAll(/\.chip\.q-(\w+)\.on\s*\{\s*background:\s*var\(--q-(\w+)\);[^}]*?\bcolor:\s*(#[0-9a-f]{3,6})\s*;/gi)];

  it("finds the four quadrant chips", () => expect(chips.map((m) => m[1]).sort()).toEqual(["blue", "green", "red", "yellow"]));

  it.each([["light", light], ["dark", dark]] as const)("the label on each chip reads at 4.5:1 in the %s theme", (_n, tokens) => {
    for (const [, name, , text] of chips) expect(ratio(text, tokens[`--q-${name}`]), `chip ${name}`).toBeGreaterThanOrEqual(4.5);
  });
});

describe("rules that cannot be checked in jsdom", () => {
  it("keeps focused controls clear of the fixed tab bar and sticky status bar (2.4.11)", () => {
    expect(css).toMatch(/html\s*\{[^}]*scroll-padding-bottom:\s*(\d+)px/);
    expect(css).toMatch(/html\s*\{[^}]*scroll-padding-top:\s*(\d+)px/);
    const bottom = Number(/scroll-padding-bottom:\s*(\d+)px/.exec(css)![1]);
    expect(bottom).toBeGreaterThanOrEqual(80);
  });

  it("paints the tab bar with an opaque colour, so its labels keep their contrast over scrolled content (1.4.3)", () => {
    const rule = /\.tabbar\s*\{([^}]*)\}/.exec(css)![1];
    expect(rule).toMatch(/background:\s*var\(--bg\)\s*;/);
    expect(rule).not.toMatch(/backdrop-filter|color-mix|transparent|rgba?\(/);
  });

  it("gives placeholders the muted text colour at full opacity (1.4.3)", () => {
    expect(css).toMatch(/::placeholder\s*\{[^}]*color:\s*var\(--muted\)[^}]*opacity:\s*1/);
  });

  it("makes checkboxes at least 24 by 24 CSS px (2.5.8)", () => {
    const rule = /\.check input\s*\{([^}]*)\}/.exec(css)![1];
    expect(Number(/width:\s*(\d+)px/.exec(rule)![1])).toBeGreaterThanOrEqual(24);
    expect(Number(/height:\s*(\d+)px/.exec(rule)![1])).toBeGreaterThanOrEqual(24);
  });

  it("makes the stand-alone links in dialogs (the help panel's WhatsApp and abroad links) at least 24 CSS px tall (2.5.8)", () => {
    const rule = /\.dialog \.link\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(Number(/min-height:\s*(\d+)px/.exec(rule)?.[1] ?? 0)).toBeGreaterThanOrEqual(24);
  });

  // Reduced motion removes movement (slides, scaling, growing bars, smooth scrolling) and keeps plain fades, which do not move anything.
  it("removes movement when the person asks for reduced motion (2.3.3)", () => {
    const block = css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(block).toMatch(/html \{ scroll-behavior: auto; \}/);
    expect(block).toMatch(/\.details, \.install-sheet, \.thread\.just \{ animation-name: fade; \}/);
    expect(css).toMatch(/@keyframes fade \{ from \{ opacity: 0; \} \}/);
    // The reward after saving opens by growing; with reduced motion it only fades in.
    expect(block).toMatch(/\.toast, \.toast\.show \{ transition: opacity 0\.2s; \}/);
    expect(block).toMatch(/\.mood:active, \.btn:active, \.mood\.on \.mood-mark \{ transform: none; \}/);
    expect(block).toMatch(/\.bar \{ transition: none; \}/);
    // Every keyframe animation outside this block is one of those above, so nothing else can move.
    expect([...css.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]).sort()).toEqual(["drop", "fade", "rise", "sheet-in", "weave"]);
    // The in-app notification banner drops in; with reduced motion it fades, and a banner that leaves fades where it is.
    // Its rule comes after the banner's own `animation` shorthand, so it wins.
    const banner = css.indexOf(".push-banner {");
    const calm = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].find((m) => m[1].includes(".push-banner"));
    expect(calm, "a reduced-motion block for the banner").toBeDefined();
    expect(calm!.index).toBeGreaterThan(banner);
    expect(calm![1]).toMatch(/\.push-banner \{ animation-name: fade; transition: opacity 0\.2s; \}/);
    expect(calm![1]).toMatch(/\.push-banner\.leaving \{ transform: translateY\(var\(--pb-dy, 0px\)\); \}/);
    // Nothing loops: an animation that repeats on its own would need a way to pause it (2.2.2).
    expect(css).not.toMatch(/infinite/);
  });
});
