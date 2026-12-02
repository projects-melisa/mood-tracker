import axe from "axe-core";
import { expect } from "vitest";

/** The WCAG 2.0 to 2.2 A and AA rules, the same set the browser audit runs (reviews/a11y.md). */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * Rules that need real layout or rendering. jsdom has neither, so they cannot run here: they are proven in Chrome instead
 * (reviews/a11y.md, "axe in the browser"). Contrast of the colour tokens is checked arithmetically in contrast.test.ts.
 */
const NEEDS_A_BROWSER = ["color-contrast", "target-size", "scrollable-region-focusable", "css-orientation-lock"];

/** Fails with a readable list when axe finds any violation of any impact in `root` (default: the whole document). */
export async function expectNoAxeViolations(root: Element | Document = document.body) {
  const rules = Object.fromEntries(NEEDS_A_BROWSER.map((id) => [id, { enabled: false }]));
  const result = await axe.run(root, { runOnly: { type: "tag", values: TAGS }, rules, resultTypes: ["violations"] });
  const lines = result.violations.map((v) => `${v.impact} ${v.id}: ${v.help}\n${v.nodes.slice(0, 3).map((n) => `    ${n.target.join(" ")}\n    ${n.failureSummary?.replace(/\n/g, " ")}`).join("\n")}`);
  expect(lines, lines.join("\n")).toEqual([]);
}
