// How each screen is laid out on a wide window, read straight from src/styles.css (jsdom has no layout; the real render is checked in a browser).
// What they protect: mobile and print never get a column rule, one DOM order is kept (columns are CSS grid, not reordering), and a sticky
// element is always opaque and always cleared by scroll-padding, so a focused control is not hidden under it (WCAG 2.4.11).
import { describe, expect, it } from "vitest";
import { css, mediaBlocks, rule, topLevel } from "./cssBlocks";

const blocks = mediaBlocks(css);
const at = (query: string) => blocks.find((b) => b.query === query)!;
const tablet = at("screen and (min-width: 768px)");
const desktop = at("screen and (min-width: 1024px)");
const desktopTall = at("screen and (min-width: 1024px) and (min-height: 720px)");
const wide = at("screen and (min-width: 1280px)");
const wideTall = at("screen and (min-width: 1280px) and (min-height: 640px)");
const plain = topLevel(css);
const px = (declarations: string, property: string) => Number(new RegExp(`${property}:\\s*(\\d+)px`).exec(declarations)![1]);

describe("Today", () => {
  it("is one column below 1280 and two (7fr check-in, 5fr list) from 1280", () => {
    expect(tablet.body + desktop.body).not.toMatch(/data-screen="today"/);
    expect(rule(wide.body, 'main[data-screen="today"]')).toMatch(/grid-template-columns:\s*minmax\(0,\s*7fr\)\s*minmax\(0,\s*5fr\)/);
  });

  it("lets the heading and the support card span both columns, and does not stretch the cards to the tallest one", () => {
    expect(wide.body).toMatch(/main\[data-screen="today"\] > \.head, main\[data-screen="today"\] > \.support\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
    expect(rule(wide.body, 'main[data-screen="today"] > .card')).toMatch(/align-self:\s*start/);
  });

  it("keeps Save in reach from 1024px: sticky to the bottom of the check-in, opaque, with a hairline above it", () => {
    const r = rule(desktop.body, ".checkin .details > .actions")!;
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(/bottom:\s*0/);
    expect(r).toMatch(/background:\s*var\(--surface\)/);
    expect(r).toMatch(/border-top:\s*1px solid var\(--line\)/);
    expect(r).not.toMatch(/transparent|backdrop-filter|blur|box-shadow|rgba?\(/);
  });

  it("is cleared by scroll-padding: the sticky bar (12px + a 44px button + 12px) is shorter than the bottom padding", () => {
    const bar = 12 + 44 + 12;
    expect(rule(desktop.body, ".checkin .details > .actions")).toMatch(/padding-block:\s*12px/);
    expect(px(rule(desktop.body, "html")!, "scroll-padding-bottom")).toBeGreaterThanOrEqual(bar);
  });
});
