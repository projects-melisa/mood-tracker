// Pre-launch guard: the privacy notices must not ship with unfilled placeholders (privacy review P-2, K-01/K-02).
// Usage: node scripts/check-release.mjs [--root <dir>]   (run after `npm run build`; wire it up as `npm run check:release`)
// Scans dist/ (the built site) and src/views/privacy/*.md (the notice sources) for the bracketed placeholders below and
// names the file and the placeholder for every hit.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const rootArg = process.argv.indexOf("--root");
const root = resolve(rootArg > 0 ? process.argv[rootArg + 1] : ".");

// Longest name first would not matter: the lookahead stops [CONTROLLER from matching inside [CONTROLLER_ADDRESS.
const PLACEHOLDER = /\[(CONTROLLER_ADDRESS|CONTROLLER|PRIVACY_EMAIL|EMAIL_PROVIDER|EFFECTIVE_DATE)(?![A-Za-z0-9_])/g;
const failures = [];

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

function scanFile(file) {
  const found = new Set();
  for (const m of readFileSync(file, "latin1").matchAll(PLACEHOLDER)) found.add(`[${m[1]}]`);
  for (const name of found) failures.push(`${relative(root, file)} still contains the placeholder ${name}; fill it in before launch`);
}

if (!existsSync(join(root, "dist"))) failures.push("dist/ not found; run `npm run build` first");
for (const file of walk(join(root, "dist"))) scanFile(file);
for (const file of walk(join(root, "src/views/privacy"))) if (file.endsWith(".md")) scanFile(file);

if (failures.length) {
  console.error(`check-release: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("check-release: ok");
