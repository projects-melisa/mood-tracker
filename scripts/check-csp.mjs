// Pre-deploy guard (ARCHITECTURE.md §4.5): CSP matches the Supabase host, no secrets or third-party hosts in the bundle.
// Usage: node scripts/check-csp.mjs [--root <dir>]   (run after `npm run build`)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const rootArg = process.argv.indexOf("--root");
const root = resolve(rootArg > 0 ? process.argv[rootArg + 1] : ".");
const failures = [];
const fail = (msg) => failures.push(msg);

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

function scan(dirs, needles, why) {
  for (const dir of dirs) {
    for (const file of walk(join(root, dir))) {
      const text = readFileSync(file, "latin1");
      for (const needle of needles) {
        const hit = needle instanceof RegExp ? needle.test(text) : text.toLowerCase().includes(needle.toLowerCase());
        if (hit) fail(`${relative(root, file)} contains "${needle instanceof RegExp ? needle.source : needle}" (${why})`);
      }
    }
  }
}

function envValue(name) {
  if (process.env[name]) return process.env[name];
  for (const f of [".env.local", ".env"]) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    const m = new RegExp(`^${name}=(.*)$`, "m").exec(readFileSync(p, "utf8"));
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

// 1. CSP in vercel.json
const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const csp = (config.headers ?? []).flatMap((h) => h.headers).find((h) => h.key === "Content-Security-Policy")?.value ?? "";
const directive = (name) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? "";
if (!csp) fail("vercel.json has no Content-Security-Policy header");
if (/'unsafe-(inline|eval)'|\*/.test(directive("script-src").replace(/https:\/\/\*\./g, ""))) fail("script-src must not allow unsafe-inline, unsafe-eval or wildcards");

const supabaseUrl = envValue("VITE_SUPABASE_URL");
if (supabaseUrl) {
  const origin = new URL(supabaseUrl).origin;
  if (!directive("connect-src").split(/\s+/).includes(origin)) fail(`connect-src does not contain ${origin} (the host of VITE_SUPABASE_URL)`);
} else {
  console.warn("check-csp: VITE_SUPABASE_URL is not set, skipped the connect-src host check");
}

// 2. Built bundle
if (!existsSync(join(root, "dist"))) fail("dist/ not found; run `npm run build` first");
// supabase-js ships a key-format check containing the bare literal `sb_secret_`, so match a real key's shape instead.
scan(["dist"], [/sb_secret_[A-Za-z0-9_-]{20,}/, "service_role", "VAPID_PRIVATE", "CRON_SECRET"], "secret in the public bundle, PR-20");
scan(["dist", "public"], ["googleapis", "gstatic"], "Google hosts, PR-14");

// A legacy service_role key is a JWT: its role claim is base64url-encoded, so the literal never appears. Decode every
// JWT-shaped token in the bundle. Anon keys are public by design and pass.
const JWT_SHAPE = /eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
for (const file of walk(join(root, "dist"))) {
  for (const token of readFileSync(file, "latin1").match(JWT_SHAPE) ?? []) {
    try {
      const role = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).role;
      if (role === "service_role" || role === "supabase_admin") fail(`${relative(root, file)} contains a ${role} JWT (secret in the public bundle, PR-20)`);
    } catch { /* not a JWT after all */ }
  }
}

// The real values of the server secrets must not appear in the bundle, whatever shape they have. Values are never printed.
for (const name of ["SUPABASE_SECRET_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"]) {
  const value = envValue(name);
  if (value.length < 8) continue;
  for (const file of walk(join(root, "dist"))) {
    if (readFileSync(file, "latin1").includes(value)) fail(`${relative(root, file)} contains the value of ${name} (secret in the public bundle, PR-20)`);
  }
}

// 3. No analytics or third-party trackers. Real markers only: a bare word such as "sentry" also matches ordinary identifiers
// (asEntry, isEntryQuota), so each pattern names a package scope, a host, or a call.
const TRACKERS = [/@vercel\/analytics/i, /speed-insights/i, /\bgtag\s*\(/, /googletagmanager\.com/i, /@sentry\//i, /\bsentry\.io\b/i, /\bSentry\.init\b/, /\bwindow\.gtag\b/, /\bdataLayer\b/, /plausible\.io/i, /posthog/i];
scan(["src", "api"], TRACKERS, "analytics or tracker, PR-13");
const pkg = readFileSync(join(root, "package.json"), "utf8");
for (const needle of [...TRACKERS, /"[^"]*\bsentry\b[^"]*"\s*:/i, /"[^"]*speed-insights[^"]*"\s*:/i, /"[^"]*\bgtag\b[^"]*"\s*:/i]) {
  if (needle.test(pkg)) fail(`package.json mentions "${needle.source}" (analytics or tracker, PR-13)`);
}

if (failures.length) {
  console.error(`check-csp: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("check-csp: ok");
