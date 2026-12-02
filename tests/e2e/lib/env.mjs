// Environment and Supabase helpers for the e2e scripts. Credentials come from .env.local (gitignored) and are never printed.
// The target project is production-bound (D15): only *@rasa.test users are ever created or deleted here.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { registerSecret } from "./redact.mjs";

try { process.loadEnvFile(".env.local"); } catch { /* variables may already be in the environment */ }

export const ALLOWED_PROJECT_REF = "ahwjgotjsmiiegetmpsy";
export const TEST_DOMAIN = "@rasa.test";

const need = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set; put it in .env.local (see .env.example)`);
  return v;
};

export const supabaseUrl = need("SUPABASE_URL");
if (new URL(supabaseUrl).hostname !== `${ALLOWED_PROJECT_REF}.supabase.co`) {
  throw new Error(`Refusing to run: SUPABASE_URL is not the mood-tracker project (${ALLOWED_PROJECT_REF}).`);
}

export const admin = createClient(supabaseUrl, need("SUPABASE_SECRET_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
export const cronSecret = () => need("CRON_SECRET");
// Whatever these hold must never reach the console or a file (see redact.mjs).
for (const name of ["SUPABASE_SECRET_KEY", "CRON_SECRET", "VAPID_PRIVATE_KEY"]) registerSecret(process.env[name]);

/**
 * Every test user of this run is e2e-<RUN_ID>-…@rasa.test and only those are deleted at the end. The integration tests
 * (tests/integration, `npm run test:it`) use the same domain in the same project: a run of one must not remove the users of the other.
 */
export const RUN_ID = randomBytes(4).toString("hex");
const MY_PREFIX = `e2e-${RUN_ID}-`;
export const randomEmail = (tag = "u") => `${MY_PREFIX}${tag}-${crypto.randomUUID().slice(0, 8)}${TEST_DOMAIN}`;
const isMine = (u) => !!u.email?.startsWith(MY_PREFIX) && u.email.endsWith(TEST_DOMAIN);

/**
 * The browser talks to the Supabase project that was compiled into dist/ (VITE_SUPABASE_URL), not to the one checked above.
 * Refuse to start unless every *.supabase.co host in the build is the mood-tracker project and at least one is there,
 * and unless the build is not older than the sources it was made from.
 */
export function assertBuildTarget(root) {
  const assets = join(root, "dist", "assets");
  if (!existsSync(join(root, "dist", "index.html")) || !existsSync(assets)) throw new Error("dist/ is missing: run `npm run build` first");
  const hosts = new Set();
  for (const f of readdirSync(assets).filter((n) => n.endsWith(".js"))) {
    for (const m of readFileSync(join(assets, f), "utf8").matchAll(/([a-z0-9-]+)\.supabase\.co/gi)) hosts.add(m[1].toLowerCase());
  }
  if (!hosts.has(ALLOWED_PROJECT_REF)) throw new Error(`Refusing to run: dist/ does not point at the mood-tracker project (${ALLOWED_PROJECT_REF}); rebuild with its .env.local`);
  const other = [...hosts].filter((h) => h !== ALLOWED_PROJECT_REF);
  if (other.length) throw new Error(`Refusing to run: dist/ also contains another Supabase project (${other.join(", ")}); rebuild with the right .env.local`);
  const built = statSync(join(root, "dist", "index.html")).mtimeMs;
  const newest = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((m, e) => Math.max(m, e.isDirectory() ? newest(join(dir, e.name)) : statSync(join(dir, e.name)).mtimeMs), 0);
  const sources = Math.max(newest(join(root, "src")), newest(join(root, "public")), statSync(join(root, "index.html")).mtimeMs);
  if (sources > built + 1000 && process.env.E2E_ALLOW_STALE_BUILD !== "1") throw new Error("dist/ is older than src/ or public/: run `npm run build` (or set E2E_ALLOW_STALE_BUILD=1 to test the old build on purpose)");
  return [...hosts];
}

async function allUsers() {
  const out = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    out.push(...data.users);
    if (data.users.length < 200) return out;
  }
}

const created = new Set();

/** Admin-generated sign-in material: no email is sent. `code` is the 8-digit one-time code, `tokenHash` the link token. */
export async function signInMaterial(email) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  created.add(data.user.id);
  registerSecret(data.properties.email_otp);
  registerSecret(data.properties.hashed_token);
  return { userId: data.user.id, code: data.properties.email_otp, tokenHash: data.properties.hashed_token };
}

export async function userIdByEmail(email) {
  return (await allUsers()).find((u) => u.email === email)?.id ?? null;
}

export async function footprint(userId) {
  const { data, error } = await admin.rpc("account_footprint", { p_user: userId });
  if (error) throw error;
  return data;
}

export async function consentActive(userId) {
  const { data, error } = await admin.rpc("consent_active", { p_user: userId });
  if (error) throw error;
  return data === true;
}

export const rowsOf = async (table, userId, columns = "*") => {
  const { data, error } = await admin.from(table).select(columns).eq("user_id", userId);
  if (error) throw error;
  return data;
};

/** Deletes the test users of THIS run (see RUN_ID). Throws if one of them cannot be removed. Returns how many of them are left (0). */
export async function cleanupTestUsers() {
  const failed = [];
  for (const u of (await allUsers()).filter((x) => isMine(x) || created.has(x.id))) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) failed.push(`${u.id}: ${error.message}`);
  }
  created.clear();
  const left = (await allUsers()).filter(isMine).length;
  if (failed.length || left) throw new Error(`cleanup incomplete: ${failed.length} failed, ${left} of this run's users left`);
  return left;
}

/** Users that are not this run's: real accounts and other @rasa.test users (another e2e run, `test:it`). Never touched, only counted. */
export async function othersCount() {
  const users = (await allUsers()).filter((u) => !isMine(u));
  return { realUsers: users.filter((u) => !u.email?.endsWith(TEST_DOMAIN)).length, otherTestUsers: users.filter((u) => u.email?.endsWith(TEST_DOMAIN)).length };
}

/** Kept for the report: users that are NOT @rasa.test. */
export async function foreignUserCount() {
  return (await othersCount()).realUsers;
}
