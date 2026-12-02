// Runs the e2e scenarios against the production build (dist/), the local API and the mood-tracker Supabase project.
//   npm run build && E2E_OUT=<dir> node tests/e2e/run.mjs [01 02 ...]      (see tests/e2e/README.md)
// Removes the test users of THIS run (e2e-<run id>-…@rasa.test) at the end, also when a scenario fails or the run is interrupted.
// It does not remove other @rasa.test users: `npm run test:it` uses the same domain and project, so never run both at the same time.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchChrome } from "./lib/cdp.mjs";
import { assertBuildTarget, cleanupTestUsers, othersCount, RUN_ID, TEST_DOMAIN } from "./lib/env.mjs";
import { Scenario } from "./lib/harness.mjs";
import { bareUrl, redact, redactJson } from "./lib/redact.mjs";
import { startApi, startStatic } from "./lib/servers.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = process.env.E2E_OUT ?? join(tmpdir(), "rasa-e2e");
const PORT = Number(process.env.E2E_PORT ?? 4180);
const log = (...a) => console.log(...a.map(redact));
const only = process.argv.slice(2);
const files = readdirSync(join(root, "tests/e2e/scenarios")).filter((f) => f.endsWith(".mjs")).sort().filter((f) => !only.length || only.some((o) => f.startsWith(o)));

let api, web, browser, started = false, closing = null;
const scratch = new Set(); // temporary folders the scenarios ask to have removed (ctx.scratch)
const results = [];
const exit = { code: 0 };

/**
 * Stops what this run started and removes this run's users. One promise for the whole run: the normal end and a signal share it,
 * so a Ctrl-C while the cleanup is still deleting users waits for that same cleanup instead of cutting it short.
 */
const shutdown = () => (closing ??= doShutdown());
async function doShutdown() {
  await browser?.close().catch(() => undefined);
  await web?.stop().catch(() => undefined);
  await api?.stop().catch(() => undefined);
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  if (!started) return;
  let left = "unknown", others = { realUsers: "unknown", otherTestUsers: "unknown" };
  try { left = await cleanupTestUsers(); others = await othersCount(); } catch (e) { console.error(redact(`CLEANUP PROBLEM: ${e.message}`)); exit.code = 2; }
  log(`\ncleanup: ${left} users of this run (e2e-${RUN_ID}-*${TEST_DOMAIN}) left; not touched: ${others.realUsers} real users, ${others.otherTestUsers} other ${TEST_DOMAIN} users`);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "e2e-results.json"), redactJson({ chrome: browser?.version, at: new Date().toISOString(), runId: RUN_ID, cleanup: { thisRunUsersLeft: left, ...others }, results }));
}
// First signal: stop and clean up (and wait for a cleanup that is already running). A second one gives up at once.
let signalled = false;
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  if (signalled) {
    console.error(`\n${sig} again: giving up. Users of run ${RUN_ID} (e2e-${RUN_ID}-*${TEST_DOMAIN}) may be left; see "Leftover test users" in tests/e2e/README.md`);
    process.exit(130);
  }
  signalled = true;
  console.error(`\n${sig}: stopping and cleaning up (press again to give up)`);
  shutdown().finally(() => process.exit(130));
});

try {
  mkdirSync(out, { recursive: true });
  const hosts = assertBuildTarget(root); // before anything starts or any request is made
  started = true;
  api = await startApi({ root });
  web = await startStatic({ root, port: PORT, apiPort: api.port });
  browser = await launchChrome({ headless: process.env.E2E_HEADED !== "1" });
  log(`Chrome ${browser.version}; app http://localhost:${PORT}; API 127.0.0.1:${api.port} (started by this run); build points at ${hosts.join(", ")}; run ${RUN_ID}; out ${out}`);

  const ctx = {
    root, out, origin: `http://localhost:${PORT}`, api, browser, TEST_DOMAIN, RUN_ID,
    get web() { return web; },
    stopWeb: () => web.stop(),
    startWeb: async () => { web = await startStatic({ root, port: PORT, apiPort: api.port }); return web; },
    /** A folder in tmp that is removed when the run ends, whatever happens. */
    scratch: (dir) => { scratch.add(dir); return dir; },
  };

  for (const f of files) {
    const mod = await import(pathToFileURL(join(root, "tests/e2e/scenarios", f)).href);
    const s = new Scenario(mod.id, mod.title, out);
    log(`\n▶ ${mod.id} ${mod.title}`);
    // When a step fails, keep what every open page looked like at that moment (addresses without their query, text and screenshots redacted).
    s.onFail = async () => {
      let n = 0;
      for (const pg of browser.pages) {
        n++;
        await s.shot(pg, `failure-page-${n}`);
        const txt = await pg.eval("location.href + '\\n' + document.body.innerText").catch((e) => `(no text: ${e.message})`);
        const [href, ...rest] = String(txt).split("\n");
        s.text(`failure-page-${n}.txt`, `${bareUrl(href)}\n${rest.join("\n")}`.slice(0, 4000));
      }
    };
    try { await mod.run(s, ctx); } catch (e) { s.steps.push({ name: "scenario crashed", ok: false, detail: redact(e.stack?.split("\n").slice(0, 3).join(" | ")) }); s.aborted = redact(e.message); }
    for (const st of s.steps) log(`  ${st.ok ? "✓" : "✗"} ${st.name}${st.detail && !st.ok ? `  → ${st.detail}` : ""}`);
    s.save();
    results.push(s.result());
  }
} catch (e) {
  console.error(redact(`e2e run stopped: ${e.message}`));
  exit.code = 2;
} finally {
  await shutdown();
}
const failed = results.filter((r) => !r.ok);
if (results.length) log(`\n${results.length - failed.length}/${results.length} scenarios passed${failed.length ? `; failed: ${failed.map((r) => r.id).join(", ")}` : ""}`);
if (failed.length && !exit.code) exit.code = 1;
process.exitCode = exit.code;
