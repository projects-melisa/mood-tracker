// Pre-launch guard: the privacy notices must not ship with unfilled placeholders (privacy review P-2, K-01/K-02).
// Usage: node scripts/check-release.mjs [--root <dir>]   (run after `npm run build`; wire it up as `npm run check:release`)
// Scans dist/ (the built site) and src/views/privacy/*.md (the notice sources) for the named placeholders below and for
// any other bracketed UPPER_CASE token, and names the file and the placeholder for every hit.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const rootArg = process.argv.indexOf("--root");
const root = resolve(rootArg > 0 ? process.argv[rootArg + 1] : ".");

// 1. The named placeholders, in dist/ and in the notice sources. The lookahead stops [CONTROLLER from matching inside
//    [CONTROLLER_ADDRESS, and [EMAIL_PROVIDER inside [EMAIL_PROVIDER_COUNTRY (each is reported under its own name).
const NAMED = /\[(CONTROLLER_ADDRESS|CONTROLLER|PRIVACY_EMAIL|EMAIL_PROVIDER_COUNTRY|EMAIL_PROVIDER|EFFECTIVE_DATE)(?![A-Za-z0-9_])/g;
// 2. Any other [UPPER_CASE] token, so a placeholder added to a notice later is caught without editing this file.
//    In the notice sources any bracketed all-caps word counts. In dist/ it must contain an underscore, because minified
//    code holds regex classes such as [ABC]. A token that is meant to stay goes into ALLOWED (none at the moment).
const GENERIC_NOTICE = /\[([A-Z][A-Z0-9_]{2,})\]/g;
const GENERIC_DIST = /\[([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\]/g;
const ALLOWED = new Set([]);
const failures = [];

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

function scanFile(file, generic) {
  const found = new Set();
  const text = readFileSync(file, "latin1");
  for (const m of text.matchAll(NAMED)) found.add(m[1]);
  for (const m of text.matchAll(generic)) if (!ALLOWED.has(m[1])) found.add(m[1]);
  for (const name of found) failures.push(`${relative(root, file)} still contains the placeholder [${name}]; fill it in before launch`);
}

if (!existsSync(join(root, "dist"))) failures.push("dist/ not found; run `npm run build` first");
for (const file of walk(join(root, "dist"))) scanFile(file, GENERIC_DIST);
for (const file of walk(join(root, "src/views/privacy"))) if (file.endsWith(".md")) scanFile(file, GENERIC_NOTICE);

if (failures.length) {
  console.error(`check-release: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("check-release: ok");
