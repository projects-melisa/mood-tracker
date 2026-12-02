// Environment and Supabase helpers for the e2e scripts. Credentials come from .env.local (gitignored) and are never printed.
// The target project is production-bound (D15): only *@rasa.test users are ever created or deleted here.
import { createClient } from "@supabase/supabase-js";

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

export const randomEmail = (tag = "u") => `e2e-${tag}-${crypto.randomUUID().slice(0, 8)}${TEST_DOMAIN}`;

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

/** Deletes every @rasa.test user (and, through cascade/delete_account, their rows). Throws if one cannot be removed. */
export async function cleanupTestUsers() {
  const failed = [];
  for (const u of (await allUsers()).filter((x) => x.email?.endsWith(TEST_DOMAIN))) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) failed.push(`${u.id}: ${error.message}`);
  }
  created.clear();
  const left = (await allUsers()).filter((x) => x.email?.endsWith(TEST_DOMAIN)).length;
  if (failed.length || left) throw new Error(`cleanup incomplete: ${failed.length} failed, ${left} @rasa.test users left`);
  return left;
}

/** How many users that are NOT @rasa.test exist (never touched; reported so nobody deletes a real account by accident). */
export async function foreignUserCount() {
  return (await allUsers()).filter((x) => !x.email?.endsWith(TEST_DOMAIN)).length;
}
