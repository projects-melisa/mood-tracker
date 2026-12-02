import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = join(process.cwd(), "scripts/check-release.mjs");
const dirs: string[] = [];

function project(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "rasa-release-"));
  dirs.push(root);
  const all: Record<string, string> = {
    "dist/index.html": "<html></html>",
    "dist/assets/app-abc.js": "console.log('app')",
    "src/views/privacy/notice.en.md": "Controller: Rasa Ltd, 1 Example Street. Contact: privacy@example.org. Effective 2026-12-10.",
    ...files,
  };
  for (const [name, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

function check(root: string) {
  try {
    return { code: 0, out: execFileSync("node", [SCRIPT, "--root", root], { encoding: "utf8", stdio: "pipe" }) };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: err.stdout + err.stderr };
  }
}

afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("check-release", () => {
  it("passes when the notices are filled in", () => {
    const res = check(project());
    expect(res.code).toBe(0);
    expect(res.out).toContain("check-release: ok");
  });

  it.each(["[CONTROLLER]", "[CONTROLLER_ADDRESS]", "[PRIVACY_EMAIL]", "[EMAIL_PROVIDER]", "[EMAIL_PROVIDER_COUNTRY]", "[EFFECTIVE_DATE]"])(
    "fails when dist still contains %s, naming the file and the placeholder", (placeholder) => {
      const res = check(project({ "dist/assets/privacy-xyz.js": `const t = "Contact: ${placeholder}";` }));
      expect(res.code).toBe(1);
      expect(res.out).toContain("dist/assets/privacy-xyz.js");
      expect(res.out).toContain(placeholder);
    });

  it("fails on [EMAIL_PROVIDER_COUNTRY] alone, in dist and in a notice source, reported under its own name (R3d-1)", () => {
    for (const files of <Record<string, string>[]>[{ "dist/assets/p.js": "x [EMAIL_PROVIDER_COUNTRY] y" }, { "src/views/privacy/n.md": "Provider country: [EMAIL_PROVIDER_COUNTRY]" }]) {
      const res = check(project(files));
      expect(res.code).toBe(1);
      expect(res.out).toContain("[EMAIL_PROVIDER_COUNTRY]");
      expect(res.out).not.toMatch(/placeholder \[EMAIL_PROVIDER\];/);
    }
  });

  it("catches a placeholder it has never heard of: any [UPPER_CASE] token in a notice, [UPPER_CASE_WITH_UNDERSCORE] in dist", () => {
    const md = check(project({ "src/views/privacy/n.md": "Representative: [EU_REPRESENTATIVE]. Also [TODO]." }));
    expect(md.code).toBe(1);
    expect(md.out).toContain("[EU_REPRESENTATIVE]");
    expect(md.out).toContain("[TODO]");
    const dist = check(project({ "dist/assets/p.js": "const t = 'Contact [DPO_NAME]';" }));
    expect(dist.code).toBe(1);
    expect(dist.out).toContain("[DPO_NAME]");
  });

  it("ignores regex classes and other bracketed code in dist (no underscore, hyphen or lower case)", () => {
    const res = check(project({ "dist/assets/app.js": "const r = /[ABC]+[A-Z_]*[a-f]/; const a = [NaN, 1]; const b = [MAX];" }));
    expect(res.code).toBe(0);
  });

  it("fails when a privacy source file under src/views/privacy still contains a placeholder", () => {
    const res = check(project({ "src/views/privacy/notice.id.md": "Pengendali: [CONTROLLER], alamat [CONTROLLER_ADDRESS]." }));
    expect(res.code).toBe(1);
    expect(res.out).toContain("src/views/privacy/notice.id.md");
    expect(res.out).toContain("[CONTROLLER]");
    expect(res.out).toContain("[CONTROLLER_ADDRESS]");
  });

  it("names [CONTROLLER_ADDRESS] only once and does not misreport it as [CONTROLLER]", () => {
    const res = check(project({ "dist/a.js": "[CONTROLLER_ADDRESS]" }));
    expect(res.out).toContain("[CONTROLLER_ADDRESS]");
    expect(res.out).not.toMatch(/placeholder \[CONTROLLER\];/);
  });

  it("does not scan other source files and ignores bracketed text that is not a placeholder", () => {
    const res = check(project({ "src/views/Today.tsx": "// [CONTROLLER]", "dist/a.js": "const a = [CONTROLLERS, [1, 2], '[controller]'];" }));
    expect(res.code).toBe(0);
  });

  it("fails when dist is missing, so a skipped build cannot pass", () => {
    const root = project();
    rmSync(join(root, "dist"), { recursive: true });
    expect(check(root).code).toBe(1);
  });
});
