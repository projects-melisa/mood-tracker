// Reads src/styles.css the way a stylesheet-level test needs it: comments removed, @media blocks found with balanced braces.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const root = join(__dirname, "../../..");
export const css = readFileSync(join(root, "src/styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

export type Block = { query: string; body: string };

/** Every `@media` block, with balanced braces (nested rules and all). */
export function mediaBlocks(source: string): Block[] {
  const out: Block[] = [];
  for (const m of source.matchAll(/@media\s+([^{]+)\{/g)) {
    let depth = 1, i = m.index! + m[0].length;
    while (depth > 0 && i < source.length) { const c = source[i++]; if (c === "{") depth++; else if (c === "}") depth--; }
    out.push({ query: m[1].trim(), body: source.slice(m.index! + m[0].length, i - 1) });
  }
  return out;
}

/** The stylesheet with every @media block cut out: what applies at every width and in print. */
export function topLevel(source: string): string {
  let out = source, guard = 0;
  for (let m = /@media\s+[^{]+\{/.exec(out); m && guard++ < 100; m = /@media\s+[^{]+\{/.exec(out)) {
    let depth = 1, i = m.index + m[0].length;
    while (depth > 0 && i < out.length) { const c = out[i++]; if (c === "{") depth++; else if (c === "}") depth--; }
    out = out.slice(0, m.index) + out.slice(i);
  }
  return out;
}

/** The declarations of the rule whose selector list is exactly `selector`. */
export function rule(source: string, selector: string) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`).exec(source)?.[1];
}
