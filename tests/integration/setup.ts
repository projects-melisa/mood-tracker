// Shared helpers for the integration suite (npm run test:it), which runs against the linked Supabase project.
// Credentials come from .env.local (gitignored). The project is production-bound (D15): every test user is
// <random>@rasa.test and is deleted afterwards, and the suite refuses to run if any other user exists.
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";

// The target must be named on the command line (RASA_IT_TARGET=dev npm run test:it). It is read before .env.local is
// loaded on purpose: a file that is always there would turn the guard into a formality. After launch this suite must
// not be run against the production project at all; it deletes accounts and looks into the future (purge).
const target = process.env.RASA_IT_TARGET;
try { process.loadEnvFile(".env.local"); } catch { /* variables may already be in the environment */ }
// Only the cleanup script (node tests/integration/cleanup.ts) may run without it: it deletes *@rasa.test users and
// counts rows, nothing else, and is exactly what must still work against the project after launch.
const isCleanupScript = process.argv[1]?.endsWith("tests/integration/cleanup.ts") ?? false;
if (target !== "dev" && !isCleanupScript) {
  throw new Error("Refusing to run: set RASA_IT_TARGET=dev on the command line. Never run the integration suite against production.");
}

const need = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set; put it in .env.local (see .env.example)`);
  return v;
};

export const url = need("SUPABASE_URL");
const secretKey = need("SUPABASE_SECRET_KEY");
const publishableKey = need("VITE_SUPABASE_PUBLISHABLE_KEY");
const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;

export const TEST_DOMAIN = "@rasa.test";
export const admin: SupabaseClient = createClient(url, secretKey, noSession);
export const anonClient = (): SupabaseClient => createClient(url, publishableKey, noSession);

export type TestUser = { id: string; email: string; client: SupabaseClient; accessToken: string; sessionId: string };

const created = new Map<string, string | null>(); // user id -> session id once signed in
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const uuid = () => crypto.randomUUID();
export const jwtClaims = (token: string) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as Record<string, unknown>;

async function listAllUsers() {
  const users: { id: string; email?: string; created_at: string }[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 200) return users;
  }
}

/** The destructive tests look into the future (purge) and delete accounts. Never run them where real people exist.
 *  Call it again right before every destructive RPC: a user who signed up after the first check must stop the run. */
export async function assertOnlyTestUsers() {
  const foreign = (await listAllUsers()).filter((u) => !u.email?.endsWith(TEST_DOMAIN));
  if (foreign.length > 0) {
    throw new Error(`Refusing to run: ${foreign.length} user(s) in this project are not ${TEST_DOMAIN} accounts. The integration suite is for an empty dev project.`);
  }
}

export async function createUser(opts: { confirmed?: boolean } = {}) {
  const email = `it-${uuid()}${TEST_DOMAIN}`;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: opts.confirmed ?? true });
  if (error) throw error;
  created.set(data.user.id, null);
  return { id: data.user.id, email };
}

/** The Auth server allows 30 verifications per 5 minutes per IP; wait out a 429 instead of failing the suite. */
export async function verifyOtpPatiently(client: SupabaseClient, params: Parameters<SupabaseClient["auth"]["verifyOtp"]>[0]) {
  for (let attempt = 0; ; attempt++) {
    const result = await client.auth.verifyOtp(params);
    const limited = result.error && (result.error.status === 429 || /rate limit/i.test(result.error.message));
    if (!limited || attempt >= 16) return result;
    await sleep(20_000);
  }
}

/** sync_entries allows 60 calls per user per minute; a test that runs many calls waits for the next minute instead of failing. */
export async function syncPatiently(client: SupabaseClient, rows: unknown[]) {
  for (let attempt = 0; ; attempt++) {
    const result = await client.rpc("sync_entries", { p_rows: rows });
    if (result.error?.message !== "sync_rate_limited" || attempt >= 3) return result;
    await sleep(61_000 - (Date.now() % 60_000));
  }
}

/** purge_old(p_now) looks into the future: it deletes whatever is old by then, so only ever run it on test users. */
export async function purgeAt(pNow: string) {
  await assertOnlyTestUsers();
  return admin.rpc("purge_old", { p_now: pNow });
}

/** Signs in through the same path as the app: an admin-generated one-time code, then verifyOtp (no email is sent). */
export async function signIn(user: { id: string; email: string }): Promise<TestUser> {
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
  if (linkError) throw linkError;
  const client = anonClient();
  const { data, error } = await verifyOtpPatiently(client, { email: user.email, token: link.properties.email_otp, type: "email" });
  if (error) throw error;
  const session = data.session as Session;
  const sessionId = String(jwtClaims(session.access_token).session_id);
  created.set(user.id, sessionId);
  return { id: user.id, email: user.email, client, accessToken: session.access_token, sessionId };
}

export async function newUser() {
  return signIn(await createUser());
}

export async function giveConsent(u: TestUser, settings: Record<string, unknown> = {}, version = 1) {
  const { error } = await u.client.rpc("give_consent", {
    p_consent_version: version, p_notice_version: "2026-12-02", p_locale: "en", p_age_confirmed: true, p_settings: settings,
  });
  if (error) throw error;
}

/** Fixed-ID push subscription fixtures written with the secret key, as the API does. */
export const P256DH = "A".repeat(87);
export const AUTH = "A".repeat(22);
export async function addPushSub(userId: string, endpoint: string, extra: Record<string, unknown> = {}) {
  return admin.from("push_subscriptions").insert({ user_id: userId, endpoint, p256dh: P256DH, auth: AUTH, ...extra }).select("id").single();
}
/** Every test endpoint carries this marker, so cleanup can remove the push devices tests registered (they have no user). */
export const IT_MARK = "rasa-it-";
export const fcm = () => `https://fcm.googleapis.com/fcm/send/${IT_MARK}${uuid()}`;

/** A user with consent, settings and one device, written with the secret key: for tests that need many candidates. */
export async function seedReminderUser(settings: { tz: string; reminder_times: string[]; lang?: string }) {
  const { id } = await createUser();
  const consent = await admin.from("consents").insert({ user_id: id, consent_version: 1, notice_version: "2026-12-02", locale: "en", age_confirmed: true });
  if (consent.error) throw consent.error;
  const row = await admin.from("user_settings").insert({ user_id: id, lang: settings.lang ?? "en", tz: settings.tz, reminder_times: settings.reminder_times });
  if (row.error) throw row.error;
  const sub = await addPushSub(id, fcm());
  if (sub.error) throw sub.error;
  return id;
}

export const entry = (over: Record<string, unknown> = {}) => {
  const now = new Date(Date.now() - 3_600_000).toISOString();
  return { id: uuid(), ts: now, mood: 3, energy: 2, emotions: ["calm"], tags: ["work"], note: "", client_updated_at: now, deleted_at: null, ...over };
};

/** Pass the email for checks made after the account is erased: the audit-log count matches rows by email too (P-7). */
export async function footprint(userId: string, email?: string) {
  const { data, error } = await admin.rpc("account_footprint", { p_user: userId, ...(email ? { p_email: email } : {}) });
  if (error) throw error;
  return data as Record<string, number>;
}

type DeleteFailure = { id: string; error: string };

async function deleteUsers(match: (u: { id: string; created_at: string }) => boolean): Promise<DeleteFailure[]> {
  const failed: DeleteFailure[] = [];
  for (const u of (await listAllUsers()).filter((x) => x.email?.endsWith(TEST_DOMAIN) && match(x))) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) failed.push({ id: u.id, error: error.message });
  }
  return failed;
}

const report = (failed: DeleteFailure[]) =>
  `${failed.length} test user(s) could not be deleted and must be removed by hand: ${failed.map((f) => `${f.id} (${f.error})`).join(", ")}`;

/** afterAll: delete what this file created, then sweep stragglers from crashed runs that are over an hour old.
 *  A failed delete is an error, not a shrug: the project is production-bound and a leftover account is a leak. */
export async function cleanup() {
  // delete_account also removes the user's auth audit-log rows; the plain admin delete is the fallback.
  for (const [id, sessionId] of created) if (sessionId) await admin.rpc("delete_account", { p_user: id, p_session: sessionId });
  await admin.from("push_devices").delete().like("endpoint", `%/${IT_MARK}%`);
  const failed = [
    ...(await deleteUsers((u) => created.has(u.id))),
    ...(await deleteUsers((u) => Date.now() - new Date(u.created_at).getTime() > 3_600_000)),
  ];
  created.clear();
  if (failed.length > 0) {
    const message = report(failed);
    console.error(message);
    throw new Error(message);
  }
}

/** Final proof for the mission: removes every @rasa.test user and counts what is left. */
export async function sweepAllAndCount() {
  const failed = await deleteUsers(() => true);
  if (failed.length > 0) console.error(report(failed));
  const users = (await listAllUsers()).filter((u) => u.email?.endsWith(TEST_DOMAIN)).length;
  const counts: Record<string, number> = { "auth.users (*@rasa.test)": users, "users that failed to delete": failed.length };
  await admin.from("push_devices").delete().like("endpoint", `%/${IT_MARK}%`);
  for (const t of ["entries", "user_settings", "consents", "push_subscriptions", "reminder_log", "push_devices", "device_reminder_log"]) {
    const { count, error } = await admin.from(t).select("*", { count: "exact", head: true });
    if (error) throw error;
    counts[`public.${t}`] = count ?? -1;
  }
  return counts;
}
