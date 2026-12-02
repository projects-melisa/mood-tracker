// Runs the e2e scenarios against the production build (dist/), the local API and the mood-tracker Supabase project.
//   npm run build && E2E_OUT=<dir> node tests/e2e/run.mjs [01 02 ...]
// Always removes every *@rasa.test user it created, even if a scenario fails.
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchChrome } from "./lib/cdp.mjs";
import { cleanupTestUsers, foreignUserCount, TEST_DOMAIN } from "./lib/env.mjs";
import { Scenario } from "./lib/harness.mjs";
import { startApi, startStatic } from "./lib/servers.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = process.env.E2E_OUT ?? join(tmpdir(), "rasa-e2e");
const PORT = Number(process.env.E2E_PORT ?? 4180);
mkdirSync(out, { recursive: true });

const only = process.argv.slice(2);
const files = readdirSync(join(root, "tests/e2e/scenarios")).filter((f) => f.endsWith(".mjs")).sort().filter((f) => !only.length || only.some((o) => f.startsWith(o)));

const api = await startApi({ root });
let web = await startStatic({ root, port: PORT });
const browser = await launchChrome({ headless: process.env.E2E_HEADED !== "1" });
console.log(`Chrome ${browser.version}; app http://localhost:${PORT}; out ${out}`);

const ctx = {
  root, out, origin: `http://localhost:${PORT}`, api, browser, TEST_DOMAIN,
  get web() { return web; },
  stopWeb: () => web.stop(),
  startWeb: async () => { web = await startStatic({ root, port: PORT }); return web; },
};

const results = [];
try {
  for (const f of files) {
    const mod = await import(pathToFileURL(join(root, "tests/e2e/scenarios", f)).href);
    const s = new Scenario(mod.id, mod.title, out);
    console.log(`\n▶ ${mod.id} ${mod.title}`);
    // When a step fails, keep what every open page looked like at that moment.
    s.onFail = async () => {
      let n = 0;
      for (const pg of browser.pages) {
        n++;
        await s.shot(pg, `failure-page-${n}`);
        const txt = await pg.eval("location.href + '\\n' + document.body.innerText").catch((e) => `(no text: ${e.message})`);
        writeFileSync(s.file(`failure-page-${n}.txt`), String(txt).slice(0, 4000));
        s.evidence.push(`${s.id}/failure-page-${n}.txt`);
      }
    };
    try { await mod.run(s, ctx); } catch (e) { s.steps.push({ name: "scenario crashed", ok: false, detail: e.stack?.split("\n").slice(0, 3).join(" | ") }); s.aborted = String(e.message); }
    for (const st of s.steps) console.log(`  ${st.ok ? "✓" : "✗"} ${st.name}${st.detail && !st.ok ? `  → ${st.detail}` : ""}`);
    s.save();
    results.push(s.result());
  }
} finally {
  await browser.close();
  await web.stop().catch(() => undefined);
  await api.stop().catch(() => undefined);
  let left = "unknown", foreign = "unknown";
  try { left = await cleanupTestUsers(); foreign = await foreignUserCount(); } catch (e) { console.error(`CLEANUP PROBLEM: ${e.message}`); process.exitCode = 2; }
  console.log(`\ncleanup: ${left} users ending in ${TEST_DOMAIN} left; ${foreign} other users untouched`);
  writeFileSync(join(out, "e2e-results.json"), JSON.stringify({ chrome: browser.version, at: new Date().toISOString(), cleanup: { rasaTestUsersLeft: left, otherUsers: foreign }, results }, null, 2));
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} scenarios passed${failed.length ? `; failed: ${failed.map((r) => r.id).join(", ")}` : ""}`);
if (failed.length) process.exitCode = 1;
