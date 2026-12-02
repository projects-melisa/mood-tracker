import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = join(process.cwd(), "scripts/check-csp.mjs");
const REAL_VERCEL_JSON = readFileSync(join(process.cwd(), "vercel.json"), "utf8");
const SUPABASE_URL = "https://ahwjgotjsmiiegetmpsy.supabase.co";
const dirs: string[] = [];

function project(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "rasa-csp-"));
  dirs.push(root);
  const all: Record<string, string> = {
    "vercel.json": REAL_VERCEL_JSON,
    "dist/index.html": "<html></html>",
    "dist/assets/app-abc.js": "console.log('app')",
    "public/sw.js": "self.addEventListener('push', () => {})",
    "src/main.tsx": "export {}",
    "api/index.ts": "export {}",
    "package.json": '{"name":"x"}',
    ...files,
  };
  for (const [name, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

function check(root: string, env: Record<string, string> = { VITE_SUPABASE_URL: SUPABASE_URL }) {
  try {
    const out = execFileSync("node", [SCRIPT, "--root", root], { env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8", stdio: "pipe" });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: err.stdout + err.stderr };
  }
}

afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("check-csp", () => {
  it("passes for a clean project", () => {
    expect(check(project()).code).toBe(0);
  });

  it("fails when the Supabase host is missing from the CSP connect-src", () => {
    const r = check(project(), { VITE_SUPABASE_URL: "https://other.supabase.co" });
    expect(r.code).toBe(1);
    expect(r.out).toContain("other.supabase.co");
  });

  it.each([
    ["sb_secret_abcdefghijklmnopqrstuvwxyz0123", "sb_secret_[A-Za-z0-9_-]{20,}"],
    ["service_role", "service_role"],
    ["VAPID_PRIVATE_KEY", "VAPID_PRIVATE"],
    ["CRON_SECRET", "CRON_SECRET"],
  ])("fails when dist contains %s (PR-20)", (content, reported) => {
    const r = check(project({ "dist/assets/app-abc.js": `const k="${content}";` }));
    expect(r.code).toBe(1);
    expect(r.out).toContain(reported);
  });

  it("does not flag supabase-js's key-format check, which contains the bare literal sb_secret_", () => {
    const snippet = "Gs=e=>e.startsWith(`sb_publishable_`)||e.startsWith(`sb_secret_`)";
    expect(check(project({ "dist/assets/app-abc.js": snippet })).code).toBe(0);
  });

  it.each(["dist/index.html", "public/index.css"])("fails on Google font hosts in %s (PR-14)", (file) => {
    const r = check(project({ [file]: "@import url(https://fonts.googleapis.com/css2)" }));
    expect(r.code).toBe(1);
    expect(r.out).toContain("googleapis");
  });

  it.each(["@vercel/analytics", "speed-insights", "gtag(", "Sentry.init"])("fails when src mentions %s (PR-13)", (needle) => {
    const r = check(project({ "src/main.tsx": `// ${needle}` }));
    expect(r.code).toBe(1);
  });

  it("fails when package.json adds an analytics dependency", () => {
    expect(check(project({ "package.json": '{"dependencies":{"@vercel/analytics":"1"}}' })).code).toBe(1);
  });

  it("fails when script-src allows inline or eval", () => {
    const json = JSON.parse(REAL_VERCEL_JSON);
    json.headers[0].headers[0].value = json.headers[0].headers[0].value.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
    expect(check(project({ "vercel.json": JSON.stringify(json) })).code).toBe(1);
  });

  it("fails when dist is missing, so a skipped build cannot pass", () => {
    const root = project();
    rmSync(join(root, "dist"), { recursive: true });
    const r = check(root);
    expect(r.code).toBe(1);
    expect(r.out).toContain("dist");
  });
});
