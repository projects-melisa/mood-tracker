import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../..");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const rel = (p: string) => relative(root, p);

const srcFiles = walk(join(root, "src")).filter((p) => /\.(ts|tsx)$/.test(p));
const viewFiles = [join(root, "src/App.tsx"), ...walk(join(root, "src/views")).filter((p) => p.endsWith(".tsx"))];

/** Source without comments, so a sentence in a comment is not mistaken for UI text. */
const strip = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

describe("no browser dialogs (PR-24/27, acceptance: grep -rn 'confirm(\\|prompt(' src/ is empty)", () => {
  it("src/ calls neither confirm() nor prompt()", () => {
    const hits = srcFiles.flatMap((f) => readFileSync(f, "utf8").split("\n")
      .map((line, i) => ({ line, n: i + 1 })).filter(({ line }) => /confirm\(|prompt\(/.test(line)).map(({ n, line }) => `${rel(f)}:${n}: ${line.trim()}`));
    expect(hits).toEqual([]);
  });
});

describe("touch targets", () => {
  it("the remove button on an activity chip is at least 24 x 24 px", () => {
    const css = readFileSync(join(root, "src/styles.css"), "utf8");
    const rule = css.match(/\.chip-x\s*\{([^}]*)\}/)![1];
    expect(rule).toMatch(/min-width:\s*24px/);
    expect(rule).toMatch(/min-height:\s*24px/);
  });
});

describe("no UI text outside the i18n catalogue", () => {
  const ATTRS = "aria-label|aria-description|aria-roledescription|aria-placeholder|placeholder|title|alt";
  const WORD = /[A-Za-z]{2,}/;
  // `>` that closes a tag, not an arrow function's `=>` or a generic's `->`.
  const TEXT_BETWEEN_TAGS = /(?<![=-])>([^<>{}]+)</g;
  const withoutInterpolations = (s: string) => s.replace(/\$\{[^}]*\}/g, "");

  function findings(file: string) {
    const code = strip(readFileSync(file, "utf8"));
    const out: string[] = [];
    // Text between tags: <p>Hello</p>. Anything with code characters is a comparison or a generic, not text.
    for (const m of code.matchAll(TEXT_BETWEEN_TAGS)) {
      const text = m[1].trim();
      if (text && WORD.test(text) && !/[=;&|()[\]]|\w\.\w/.test(text)) out.push(`text "${text}"`);
    }
    for (const m of code.matchAll(new RegExp(`\\b(${ATTRS})="([^"]*)"`, "g"))) if (WORD.test(m[2])) out.push(`${m[1]}="${m[2]}"`);
    for (const m of code.matchAll(new RegExp(`\\b(${ATTRS})=\\{\\s*(["'\`])([^"'\`]*)\\2\\s*\\}`, "g"))) if (WORD.test(withoutInterpolations(m[3]))) out.push(`${m[1]}={"${m[3]}"}`);
    for (const m of code.matchAll(/\bset(?:Msg|Error|Message|Status|Notice)\(\s*(["'`])([^"'`]*)\1/g)) if (WORD.test(m[2])) out.push(`message "${m[2]}"`);
    return out.map((o) => `${rel(file)}: ${o}`);
  }

  it("views and App contain no literal sentences, labels, placeholders or titles", () => {
    expect(viewFiles.length).toBeGreaterThan(5);
    expect(viewFiles.flatMap(findings)).toEqual([]);
  });

  it("the scanner itself catches the three shapes it claims to (sanity check)", () => {
    const bad = 'export default () => <button aria-label="Mood trend" title={"Hi there"}>Save it</button>;';
    const code = strip(bad);
    expect([...code.matchAll(TEXT_BETWEEN_TAGS)].map((m) => m[1])).toEqual(["Save it"]);
    expect(code).toMatch(/aria-label="Mood trend"/);
    expect(code).toMatch(/title=\{"Hi there"\}/);
  });
});
