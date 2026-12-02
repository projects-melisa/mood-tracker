// Checks of the e2e tooling itself. No Supabase request is made and no test user is created.
//   node tests/e2e/selftest.mjs                        (.env.local is only needed to load the tool modules; dist/ for the build checks)
//   E2E_SELFTEST_CHROME=1 node tests/e2e/selftest.mjs  also starts Chrome: the screenshot mask under the production CSP, and one Web Push subscription (contacts the push service, not Supabase)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failures++; console.log(`  ✗ ${name}\n      ${e.message}`); }
};
const listen = (port = 0) => new Promise((res, rej) => {
  const s = createServer((req, r) => { r.writeHead(200); r.end(JSON.stringify({ ok: true })); });
  s.once("error", rej); s.listen(port, "127.0.0.1", () => res(s));
});
const tmpProfiles = () => readdirSync(tmpdir()).filter((n) => n.startsWith("rasa-e2e-chrome-")).length;

const { redact, registerSecret, bareUrl } = await import("./lib/redact.mjs");
const { startApi, startStatic, freePort } = await import("./lib/servers.mjs");
const { assertBuildTarget, randomEmail, RUN_ID, ALLOWED_PROJECT_REF } = await import("./lib/env.mjs");
const { launchChrome } = await import("./lib/cdp.mjs");
const { MASK_CODE_INPUT } = await import("./lib/harness.mjs");

console.log("redaction");
await test("registered values, URL parameters and JWTs are removed", () => {
  registerSecret("12345678"); registerSecret("hashed-token-value-abcdef");
  const out = redact("code 12345678 at http://x/?auth=link&token_hash=zzz&type=email and hashed-token-value-abcdef, Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij, #access_token=abc&x=1");
  assert.ok(!/12345678|zzz|hashed-token|eyJhbGci|access_token=abc/.test(out), out);
  assert.ok(out.includes("type=email"), "unrelated parameters stay");
});
await test("a URL can be shown without its query", () => assert.equal(bareUrl("http://localhost:4180/?token_hash=abc#x"), "http://localhost:4180/"));

console.log("ports and the API of this run");
await test("a busy web port is a hard error (no silent reuse)", async () => {
  const busy = await listen();
  try { await assert.rejects(startStatic({ root, port: busy.address().port, apiPort: 1 }), /already in use/); } finally { busy.close(); }
});
await test("an API port held by another server is not mistaken for our API", async () => {
  const impostor = await listen(); // answers 200 on every path, including /api/health
  try { await assert.rejects(startApi({ root, port: impostor.address().port }), /exited while starting|did not report/); } finally { impostor.close(); }
});
await test("the API starts on a random free port, answers, and is gone after stop()", async () => {
  const api = await startApi({ root });
  try {
    assert.ok(api.port > 1023);
    assert.equal((await fetch(`${api.origin}/api/health`)).status, 200);
    assert.equal((await fetch(`${api.origin}/api/cron/reminders`, { method: "POST" })).status, 401);
  } finally { await api.stop(); }
  await assert.rejects(fetch(`${api.origin}/api/health`));
});
await test("two APIs started at once get different ports", async () => {
  const [a, b] = await Promise.all([startApi({ root }), startApi({ root })]);
  try { assert.notEqual(a.port, b.port); } finally { await a.stop(); await b.stop(); }
});
await test("the static server never serves a file outside dist/, also not a sibling folder that shares the prefix (dist-x)", async () => {
  const d = mkdtempSync(join(tmpdir(), "rasa-e2e-trav-"));
  mkdirSync(join(d, "dist"), { recursive: true }); mkdirSync(join(d, "dist-x"), { recursive: true });
  writeFileSync(join(d, "vercel.json"), JSON.stringify({ headers: [] })); writeFileSync(join(d, "dist/index.html"), "<html>shell");
  writeFileSync(join(d, "dist-x/secret"), "OUTSIDE-DIST-CONTENT");
  const web = await startStatic({ root: d, port: await freePort(), apiPort: 1 });
  try {
    for (const path of ["/..%2Fdist-x%2Fsecret", "/../dist-x/secret", "/%2e%2e/dist-x/secret"]) {
      const r = await fetch(`${web.origin}${path}`);
      assert.ok(!(await r.text()).includes("OUTSIDE-DIST-CONTENT"), `${path} leaked a file outside dist/ (status ${r.status})`);
    }
  } finally { await web.stop(); rmSync(d, { recursive: true, force: true }); }
});

console.log("the build the browser will use");
const fakeRoot = (host) => {
  const d = mkdtempSync(join(tmpdir(), "rasa-e2e-fake-"));
  for (const p of ["dist/assets", "src", "public"]) mkdirSync(join(d, p), { recursive: true });
  writeFileSync(join(d, "dist/index.html"), "<html>"); writeFileSync(join(d, "index.html"), "<html>");
  writeFileSync(join(d, "dist/assets/a.js"), `const u="https://${host}.supabase.co";`);
  return d;
};
await test("the real dist/ points only at the mood-tracker project (staleness is not judged here)", () => {
  process.env.E2E_ALLOW_STALE_BUILD = "1";
  try { assert.deepEqual(assertBuildTarget(root), [ALLOWED_PROJECT_REF]); } finally { delete process.env.E2E_ALLOW_STALE_BUILD; }
});
await test("a build for another project is refused", () => {
  const d = fakeRoot("aixotkyuhhuapqsldapu");
  try { assert.throws(() => assertBuildTarget(d), /does not point at the mood-tracker project/); } finally { rmSync(d, { recursive: true, force: true }); }
});
await test("a build that also contains another project is refused", () => {
  const d = fakeRoot(ALLOWED_PROJECT_REF); writeFileSync(join(d, "dist/assets/b.js"), `x="https://other123.supabase.co"`);
  try { assert.throws(() => assertBuildTarget(d), /another Supabase project/); } finally { rmSync(d, { recursive: true, force: true }); }
});
await test("a build older than the sources is refused unless allowed on purpose", async () => {
  const d = fakeRoot(ALLOWED_PROJECT_REF);
  try {
    await new Promise((r) => setTimeout(r, 1200)); writeFileSync(join(d, "src/app.ts"), "x");
    assert.throws(() => assertBuildTarget(d), /older than src/);
    process.env.E2E_ALLOW_STALE_BUILD = "1";
    try { assert.deepEqual(assertBuildTarget(d), [ALLOWED_PROJECT_REF]); } finally { delete process.env.E2E_ALLOW_STALE_BUILD; }
  } finally { rmSync(d, { recursive: true, force: true }); }
});

console.log("test users");
await test("every address of a run carries the run id and the test domain", () => {
  const e = randomEmail("a");
  assert.ok(e.startsWith(`e2e-${RUN_ID}-a-`) && e.endsWith("@rasa.test"), e);
  assert.notEqual(randomEmail("a"), randomEmail("a"));
});

console.log("Chrome");
await test("a Chrome that cannot start leaves no profile folder behind and fails with a clear message", () => {
  const before = tmpProfiles();
  // The Chrome path is read when cdp.mjs loads, so the attempt runs in a child process with another path.
  const code = `import(${JSON.stringify(join(root, "tests/e2e/lib/cdp.mjs"))}).then((m) => m.launchChrome()).then(() => process.exit(3), (e) => { console.log(e.message); process.exit(0); })`;
  const r = spawnSync("node", ["-e", code], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" }, encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /could not be started|exited early/);
  assert.equal(tmpProfiles(), before);
});
if (process.env.E2E_SELFTEST_CHROME === "1") {
  await test("masking the sign-in code field in screenshots causes no CSP violation and really hides the digits", async () => {
    const web = await startStatic({ root, port: await freePort(), apiPort: 1 });
    const browser = await launchChrome();
    try {
      const page = await browser.newContext({ origin: web.origin });
      await page.goto(`${web.origin}/`); // index.html is served with the production headers (CSP style-src 'self')
      await page.eval(`(() => { const i = document.createElement("input"); i.setAttribute("autocomplete", "one-time-code"); i.id = "otp-probe"; document.body.append(i); })()`);
      await page.eval(MASK_CODE_INPUT);
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(await page.eval(`getComputedStyle(document.getElementById("otp-probe")).webkitTextSecurity`), "disc");
      assert.deepEqual(await page.cspSeen(), [], "CSP violations: " + JSON.stringify(await page.cspSeen()));
      assert.deepEqual(page.consoleErrors, []);
      // The detector itself works: the earlier approach (an injected <style> element) is reported under the same headers.
      await page.eval(`(() => { const st = document.createElement("style"); st.textContent = "input { color: red }"; document.head.append(st); })()`);
      await new Promise((r) => setTimeout(r, 300));
      assert.ok((await page.cspSeen()).length > 0, "an inline <style> should be reported as a CSP violation");
      await page.close();
    } finally { await browser.close(); await web.stop(); }
  });
  await test("Chrome with the quiet flags still subscribes to Web Push (contacts the push service; Supabase is not involved)", async () => {
    const web = await startStatic({ root, port: await freePort(), apiPort: 1 });
    const browser = await launchChrome();
    try {
      const page = await browser.newContext({ origin: web.origin, grant: ["notifications"], defaultContext: true });
      await page.goto(`${web.origin}/`);
      await page.waitFor(`navigator.serviceWorker.getRegistration().then((r) => !!r)`, { timeout: 15_000 }).catch(() => undefined);
      const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      const jwk = publicKey.export({ format: "jwk" });
      const key = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url");
      const r = await page.eval(`(async () => { const reg = await navigator.serviceWorker.ready; const pad = "=".repeat((4 - (${JSON.stringify(key)}.length % 4)) % 4);
        const k = Uint8Array.from(atob((${JSON.stringify(key)} + pad).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
        try { const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }); const host = new URL(sub.endpoint).hostname; await sub.unsubscribe(); return { ok: true, host }; }
        catch (e) { return { ok: false, error: e.name + ": " + e.message }; } })()`, { timeout: 150_000 });
      assert.ok(r.ok, JSON.stringify(r));
      assert.match(r.host, /googleapis\.com$/);
      await page.close();
    } finally { await browser.close(); await web.stop(); }
  });
}
console.log(failures ? `\n${failures} self-test(s) failed` : "\nall self-tests passed");
process.exitCode = failures ? 1 : 0;
