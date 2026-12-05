// Sign-in (Google, email and password, and the older code + link), consent, device data decisions, sign-out, account deletion
// (ARCHITECTURE.md §2.6, §2.7, §3, §6, §7.6). Signatures are frozen; failures are codes, never text.
import type { SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import type { AccountDeleteRequest, PasswordAuthRequest, PasswordChangeRequest, PasswordSessionResponse } from "../../shared/api-contract";
import type { Lang } from "../i18n";
import { getMeta, listEntries, markAllDirty, outboxSize, setMeta, wipeLocal } from "./db";
import { detachFromAccount, matchServerIds, unconfirmedCount, wipeKeepingPause } from "./local";
import { cancelSyncRuns, holdSync } from "./runstate";
import { clearPrefsStamps, defaultPrefs, EVENTS, KEYS, normalizePrefs, OTP_LENGTH, parseTime, readFieldStamps, readPrefs, readPrefsUpdatedAt, sanitizeTags, SYNCED_FIELDS, toIso, writePrefs, type FieldStamps } from "./internal";
import { disablePush } from "./push";
import type { Prefs } from "./prefs";
import { getSupabase } from "./supabase";
import { requestSync, syncNow } from "./sync";

export type AuthStatus = "unconfigured" | "loading" | "signed-out" | "signed-in";
export type ConsentStatus = "unknown" | "none" | "outdated" | "given";
/** none = no device data waiting; pending = device data waiting for the "Upload?" answer; foreign = data belongs to another account. */
export type LocalDecision = "none" | "pending" | "foreign";
export type AuthState = {
  status: AuthStatus; userId: string | null; email: string | null;
  consent: ConsentStatus; localDecision: LocalDecision;
  /** Signed in with an email and password kept by Rasa (D29), not with Google: such an account can change its password here. */
  passwordAccount: boolean;
};
/** Same as private.min_consent_version() in SQL. Bump both together (PR-07). */
export const CONSENT_VERSION = 1;
/** Version of the privacy notice text shown to the user. */
export const NOTICE_VERSION = "2026-12-05";

export type AuthErrorCode =
  | "invalid_email" | "rate_limited" | "invalid_code" | "expired" | "offline" | "unconfigured" | "provider_disabled"
  | "invalid_credentials" | "email_taken" | "weak_password" | "wrong_password" | "unknown";
export class AuthFlowError extends Error {
  constructor(public code: AuthErrorCode) { super(code); }
}
export type AccountErrorCode = "offline" | "pending_changes" | "age_not_confirmed" | "server" | "delete_incomplete";
export class AccountError extends Error {
  constructor(public code: AccountErrorCode) { super(code); }
}

type Session = { user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }; access_token?: string };
type AuthApiError = { status?: number; code?: string; message?: string; name?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK_TYPES = ["email", "email_change"] as const;

const SIGNED_OUT: AuthState = { status: "signed-out", userId: null, email: null, consent: "unknown", localDecision: "none", passwordAccount: false };
let state: AuthState = { ...SIGNED_OUT, status: "loading" };
const subscribers = new Set<() => void>();
let started = false;
let paused = false;
let session: Session | null = null;
let generation = 0; // a newer refresh makes an older one drop its result

const same = (a: AuthState, b: AuthState) => (Object.keys(a) as (keyof AuthState)[]).every((k) => a[k] === b[k]);

function apply(next: AuthState) {
  if (same(state, next)) return;
  state = next;
  subscribers.forEach((notify) => notify());
  dispatchEvent(new Event(EVENTS.authChanged));
}

// ---- consent and local data decision -------------------------------------------------------------

function cachedConsent(userId: string): ConsentStatus {
  try {
    const saved = JSON.parse(localStorage.getItem(KEYS.consent) ?? "null") as { userId?: string; status?: ConsentStatus } | null;
    return saved?.userId === userId && (saved.status === "given" || saved.status === "outdated" || saved.status === "none") ? saved.status : "unknown";
  } catch {
    return "unknown";
  }
}

type ConsentRead = { status: ConsentStatus; grantId: number | null };

async function readConsent(client: SupabaseClient, userId: string): Promise<ConsentRead> {
  try {
    const { data, error } = await client.from("consents").select("id,consent_version").is("withdrawn_at", null).order("id", { ascending: false }).limit(1);
    if (error || !Array.isArray(data)) return { status: cachedConsent(userId), grantId: null }; // offline or a server hiccup: what was true last time
    const row = data[0] as { id?: unknown; consent_version?: unknown } | undefined;
    const version = row?.consent_version;
    const status: ConsentStatus = typeof version !== "number" ? "none" : version >= CONSENT_VERSION ? "given" : "outdated";
    try { localStorage.setItem(KEYS.consent, JSON.stringify({ userId, status })); } catch { /* the cache is optional */ }
    return { status, grantId: typeof row?.id === "number" ? row.id : null };
  } catch {
    return { status: cachedConsent(userId), grantId: null };
  }
}

/** Every id the account holds on the server, deleted ones included: a delete made elsewhere is something the server knows, not something only this device has. */
async function serverEntryIds(client: SupabaseClient): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from("entries").select("id").order("id", { ascending: true }).range(from, from + 999);
    if (error || !Array.isArray(data)) throw new Error("server ids unreadable");
    for (const r of data as { id?: unknown }[]) if (typeof r.id === "string") ids.add(r.id);
    if (data.length < 1000) return ids;
  }
}

/**
 * A different consent grant is active than the one this device last matched its data against: the account's server data may have
 * been forgotten and started again, here or on another device (D21). Compare, and never guess: what the server holds is confirmed,
 * what only this device holds becomes the device's own data again and the person is asked what to do with it.
 */
async function matchAfterNewGrant(client: SupabaseClient, grantId: number): Promise<LocalDecision> {
  if ((await listEntries()).length === 0) { await setMeta("grantId", grantId); return "none"; }
  let deviceOnly: number;
  try {
    deviceOnly = await matchServerIds(await serverEntryIds(client));
  } catch {
    await setMeta("grantId", null); // not verified: sync will not remove anything until a later refresh can check
    return "none";
  }
  if (deviceOnly === 0) { await setMeta("grantId", grantId); return "none"; }
  await detachFromAccount({ keepConfirmations: true }); // matchServerIds has just told apart what the server holds
  return "pending";
}

/** The person's pause, as stored (the in-memory flag may not be loaded yet). Unreadable counts as paused. */
async function storedPause(): Promise<boolean> {
  try { return (await getMeta("paused")) === true; } catch { return true; }
}

async function decideLocal(userId: string, consent: ConsentStatus, grant: { client: SupabaseClient; id: number | null } | null = null): Promise<LocalDecision> {
  const owner = (await getMeta("ownerId")) ?? null;
  if (owner === userId) {
    if (consent === "given" && grant && grant.id !== null && ((await getMeta("grantId")) ?? null) !== grant.id) {
      // While sync is paused there is no entry traffic at all (PR-28), and no sync that could remove anything: the match waits for the resume.
      if (await storedPause()) return "none";
      return matchAfterNewGrant(grant.client, grant.id);
    }
    return "none";
  }
  if (owner !== null) return "foreign";
  if ((await localDataCount()) > 0) return "pending";
  // An empty device joins the account without a question, but only once consent covers what comes next.
  if (consent === "given") {
    await setMeta("ownerId", userId);
    if (grant?.id != null) await setMeta("grantId", grant.id);
  }
  return "none";
}

// ---- settings belong to an account ---------------------------------------------------------------

const readOwnerKey = (): string | null => {
  try { return localStorage.getItem(KEYS.prefsOwner); } catch { return null; }
};

/** Settings (tags, reminder times) are health data of whoever made them; theme and language are the device's. */
async function clearAccountPrefs() {
  const { lang, theme } = readPrefs();
  const clean = { ...defaultPrefs(), lang, theme };
  const untouched = JSON.stringify(readPrefs()) === JSON.stringify(clean) && localStorage.getItem(KEYS.prefsUpdatedAt) === null && localStorage.getItem(KEYS.prefsFields) === null && readOwnerKey() === null;
  if (!untouched) {
    clearPrefsStamps();
    try {
      localStorage.removeItem(KEYS.prefsOwner);
    } catch { /* storage refused: the write below reports it the same way */ }
    writePrefs(clean, null);
  }
  await setMeta("settingsDirty", false);
}

/** Another account's settings never reach this one: not through consent, not through sync. */
async function bindPrefs(userId: string, consent: ConsentStatus, decision: LocalDecision) {
  const owner = readOwnerKey();
  if (decision === "foreign" || (owner !== null && owner !== userId)) { await clearAccountPrefs(); return; }
  if (consent === "given" && decision === "none" && owner === null) {
    try { localStorage.setItem(KEYS.prefsOwner, userId); } catch { /* the binding is retried on the next refresh */ }
  }
}

async function refreshState() {
  const run = ++generation;
  const client = getSupabase();
  if (!client) { apply({ ...SIGNED_OUT, status: "unconfigured" }); return; }
  if (!session) { apply(SIGNED_OUT); return; }
  const userId = session.user.id;
  // A password account's Auth address is a placeholder that never receives mail; the address the person signs in with is kept
  // beside it (D29).
  const passwordAccount = (session.user.email ?? "").endsWith(`@${PASSWORD_AUTH_DOMAIN}`);
  const login = session.user.user_metadata?.login_email;
  const email = passwordAccount ? (typeof login === "string" ? login : null) : session.user.email ?? null;
  // Signing in is required (D30), so the app waits for this state. When the device's data and settings already belong to this
  // account, the kept session opens the app at once, even offline or on a slow network. Consent stays "unknown" until it is read,
  // so nothing syncs and nothing is asked before then. Any other device (another account's data, or data not yet claimed) waits
  // for the full check below, so nobody sees data that is not theirs.
  if (state.status !== "signed-in" || state.userId !== userId) {
    const prefsOwner = readOwnerKey();
    const owned = (await getMeta("ownerId").catch(() => null)) === userId && (prefsOwner === null || prefsOwner === userId);
    if (run !== generation) return;
    if (owned) apply({ status: "signed-in", userId, email, consent: "unknown", localDecision: "none", passwordAccount });
  }
  const { status: consent, grantId } = await readConsent(client, userId);
  const localDecision = await decideLocal(userId, consent, { client, id: grantId });
  if (run !== generation) return;
  await bindPrefs(userId, consent, localDecision);
  if (run !== generation) return;
  const wasAllowed = syncAllowed();
  apply({ status: "signed-in", userId, email, consent, localDecision, passwordAccount });
  // Sync may have just become allowed: start at once, instead of showing "disabled" until a debounce runs out.
  if (!wasAllowed && syncAllowed()) void syncNow().catch(() => undefined);
  else requestSync();
}

async function recomputeLocal() {
  if (state.status !== "signed-in" || !state.userId) return;
  const next = await decideLocal(state.userId, state.consent);
  if (state.status === "signed-in") apply({ ...state, localDecision: next });
}

function ensureStarted() {
  if (started) return;
  started = true;
  const client = getSupabase();
  if (!client) { apply({ ...SIGNED_OUT, status: "unconfigured" }); return; }
  // Supabase holds a lock while it calls this back, so the work starts on the next tick.
  client.auth.onAuthStateChange((_event, next) => { session = next as Session | null; setTimeout(() => { void refreshState(); }, 0); });
  void client.auth.getSession().then(({ data }) => { session = data.session as Session | null; return refreshState(); });
  void getMeta("paused").then((v) => { paused = v === true; }).catch(() => undefined);
  addEventListener(EVENTS.syncPaused, (e) => {
    paused = (e as CustomEvent<boolean>).detail === true;
    if (!paused) void refreshState(); // a match against the server that waited for the resume can run now
  });
  addEventListener(EVENTS.consentCheck, () => { void refreshState(); });
  addEventListener(EVENTS.entriesChanged, () => { void recomputeLocal(); });
  addEventListener("online", () => { if (state.status === "signed-in" && state.consent === "unknown") void refreshState(); });
}

export function useAuth(): AuthState {
  ensureStarted();
  return useSyncExternalStore((notify) => { subscribers.add(notify); return () => { subscribers.delete(notify); }; }, () => state);
}
export function getAuthState(): AuthState {
  ensureStarted();
  return state;
}
/** true only when signed-in, consent "given", localDecision "none", and sync is not paused. */
export function syncAllowed(): boolean {
  ensureStarted();
  return state.status === "signed-in" && state.consent === "given" && state.localDecision === "none" && !paused;
}

// ---- sign-in -------------------------------------------------------------------------------------

function requireClient(): SupabaseClient {
  const client = getSupabase();
  if (!client) throw new AuthFlowError("unconfigured");
  return client;
}

const isNetwork = (e: AuthApiError) => e.status === 0 || e.name === "AuthRetryableFetchError" || /failed to fetch|load failed|networkerror/i.test(e.message ?? "");

function authError(e: AuthApiError, during: "request" | "verify"): AuthFlowError {
  if (e.status === 429 || e.code === "over_email_send_rate_limit" || e.code === "over_request_rate_limit") return new AuthFlowError("rate_limited");
  if (isNetwork(e)) return new AuthFlowError("offline");
  if (during === "request") return new AuthFlowError(e.code === "email_address_invalid" ? "invalid_email" : "unknown");
  if (e.code === "otp_expired") return new AuthFlowError("expired");
  return new AuthFlowError(e.status !== undefined && e.status >= 400 && e.status < 500 ? "invalid_code" : "unknown");
}

const redirectTo = () => `${location.origin}/`;

// ---- Google -------------------------------------------------------------------------------------

/** Set just before leaving for Google; a return without it (a link someone else made) is not signed in. */
const OAUTH_PENDING = "rasa.oauth.pending";
const OAUTH_MAX_AGE_MS = 15 * 60_000;
export const OAUTH_RETURN = "/?auth=oauth";

/**
 * Leaves for Google's sign-in page. Google sends the person back to /?auth=oauth with the session in the fragment, which
 * completeLinkSignIn() takes. Refuses up front when the project has Google turned off, so nobody lands on a raw error page.
 */
export async function signInWithGoogle(): Promise<void> {
  const client = requireClient();
  if (navigator.onLine === false) throw new AuthFlowError("offline");
  let settings: { external?: { google?: boolean } } | null = null;
  try {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "" } });
    settings = res.ok ? await res.json() : null;
  } catch {
    throw new AuthFlowError("offline");
  }
  if (!settings) throw new AuthFlowError("unknown");
  if (settings.external?.google !== true) throw new AuthFlowError("provider_disabled");
  try { localStorage.setItem(OAUTH_PENDING, String(Date.now())); } catch { /* the return is then refused; nothing is lost */ }
  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${location.origin}${OAUTH_RETURN}`, queryParams: { prompt: "select_account" } },
  });
  if (error) {
    try { localStorage.removeItem(OAUTH_PENDING); } catch { /* nothing stored */ }
    throw authError(error, "request");
  }
}

/** Back from Google: #access_token=…&refresh_token=… (or #error=… / ?error=…). Only a return this browser started is taken. */
async function completeOAuthSignIn(params: URLSearchParams, fragment: URLSearchParams): Promise<"signed-in" | "error"> {
  history.replaceState(null, "", "/");
  let started = NaN;
  try { started = Number(localStorage.getItem(OAUTH_PENDING)); localStorage.removeItem(OAUTH_PENDING); } catch { /* treated as not started */ }
  if (!(Date.now() - started <= OAUTH_MAX_AGE_MS)) return "error";
  if (params.has("error") || fragment.has("error") || fragment.has("error_code")) return "error";
  const access = fragment.get("access_token"), refresh = fragment.get("refresh_token");
  const client = getSupabase();
  if (!client || !access || !refresh || access.length > 8192 || refresh.length > 512) return "error";
  const { data, error } = await client.auth.setSession({ access_token: access, refresh_token: refresh });
  if (error || !data.session) return "error";
  session = data.session as Session;
  await refreshState();
  return "signed-in";
}

// ---- email and password (D29) -------------------------------------------------------------------

/** Same as PASSWORD_MIN and PASSWORD_MAX in api/index.ts. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
const PASSWORD_AUTH_DOMAIN = "users.rasa.invalid";

const PASSWORD_ERRORS: Record<string, AuthErrorCode> = {
  invalid_credentials: "invalid_credentials", email_taken: "email_taken", weak_password: "weak_password",
  rate_limited: "rate_limited", bad_request: "invalid_email",
};

async function postAuth(path: string, body: unknown, token?: string): Promise<Response> {
  if (navigator.onLine === false) throw new AuthFlowError("offline");
  try {
    return await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthFlowError("offline");
  }
}

/** The API checks the password against Rasa's own table and answers with an ordinary Supabase session. */
async function passwordSession(path: "/api/auth/login" | "/api/auth/register", email: string, password: string): Promise<void> {
  const client = requireClient();
  const address = email.trim();
  if (!EMAIL_RE.test(address)) throw new AuthFlowError("invalid_email");
  if (path === "/api/auth/register" && ([...password].length < PASSWORD_MIN || password.length > PASSWORD_MAX || !password.trim())) {
    throw new AuthFlowError("weak_password");
  }
  const res = await postAuth(path, { email: address, password } satisfies PasswordAuthRequest);
  if (!res.ok) throw new AuthFlowError(PASSWORD_ERRORS[(await apiErrorCode(res)) ?? ""] ?? "unknown");
  let tokens: PasswordSessionResponse;
  try { tokens = (await res.json()) as PasswordSessionResponse; } catch { throw new AuthFlowError("unknown"); }
  const { data, error } = await client.auth.setSession({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });
  if (error || !data.session) throw new AuthFlowError(error && isNetwork(error) ? "offline" : "unknown");
  session = data.session as Session;
  await refreshState();
}

export const signInWithPassword = (email: string, password: string) => passwordSession("/api/auth/login", email, password);
export const registerWithPassword = (email: string, password: string) => passwordSession("/api/auth/register", email, password);

/** A password account replaces its password. Every other device signed in to it is signed out. */
export async function changePassword(current: string, next: string): Promise<void> {
  const client = requireClient();
  if ([...next].length < PASSWORD_MIN || next.length > PASSWORD_MAX || !next.trim()) throw new AuthFlowError("weak_password");
  const token = (await client.auth.getSession()).data.session?.access_token;
  if (!token) throw new AuthFlowError("unknown");
  const res = await postAuth("/api/auth/password", { current, next } satisfies PasswordChangeRequest, token);
  if (res.ok) return;
  const code = await apiErrorCode(res);
  throw new AuthFlowError(code === "invalid_credentials" ? "wrong_password" : PASSWORD_ERRORS[code ?? ""] ?? "unknown");
}

// ---- email code and link (accounts made before D29) -----------------------------------------------

export async function requestCode(email: string): Promise<void> {
  const client = requireClient();
  const address = email.trim();
  if (!EMAIL_RE.test(address)) throw new AuthFlowError("invalid_email");
  if (navigator.onLine === false) throw new AuthFlowError("offline");
  const { error } = await client.auth.signInWithOtp({ email: address, options: { emailRedirectTo: redirectTo(), shouldCreateUser: true } });
  if (error) throw authError(error, "request");
}

export async function verifyCode(email: string, code: string): Promise<void> {
  const client = requireClient();
  const token = code.replace(/\s/g, "");
  if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(token)) throw new AuthFlowError("invalid_code");
  const { data, error } = await client.auth.verifyOtp({ email: email.trim(), token, type: "email" });
  if (error) throw authError(error, "verify");
  session = data.session as Session | null;
  await refreshState();
}

/**
 * Supabase's default email templates (used while the project has no custom SMTP) link to /auth/v1/verify, which redirects
 * back with the session, or an error, in the fragment: #access_token=…&refresh_token=…&type=magiclink|signup|email_change,
 * or #error=…&error_code=otp_expired. A first-step email-change link (double confirmation) returns only #message=….
 */
const FRAGMENT_TYPES = ["magiclink", "signup", "invite", "email_change"] as const;

async function completeFragmentSignIn(fragment: URLSearchParams): Promise<"signed-in" | "email-changed" | "none" | "error"> {
  // Tokens leave the address bar before anything else happens, as for ?token_hash.
  history.replaceState(null, "", "/");
  if (fragment.has("error") || fragment.has("error_code")) return "error";
  const access = fragment.get("access_token"), refresh = fragment.get("refresh_token"), type = fragment.get("type");
  if (!access) return "none"; // #message=… from the first email-change step: nothing to sign in yet
  const client = getSupabase();
  if (!client || !refresh || access.length > 8192 || refresh.length > 512 || !(FRAGMENT_TYPES as readonly (string | null)[]).includes(type)) return "error";
  // setSession checks the access token with the Auth server (getUser) before it is stored.
  const { data, error } = await client.auth.setSession({ access_token: access, refresh_token: refresh });
  if (error || !data.session) return "error";
  session = data.session as Session;
  await refreshState();
  return type === "email_change" ? "email-changed" : "signed-in";
}

/**
 * Called once by main.tsx. Handles ?auth=link&token_hash=…&type=email|email_change (Rasa's email templates) and the
 * fragment of Supabase's default templates, then removes either from the URL.
 */
export async function completeLinkSignIn(): Promise<"signed-in" | "email-changed" | "none" | "error"> {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  if (query.get("auth") === "oauth") return completeOAuthSignIn(query, fragment);
  if (fragment.has("access_token") || fragment.has("error") || fragment.has("error_code") || (fragment.has("message") && fragment.size === 1)) {
    return completeFragmentSignIn(fragment);
  }
  const params = new URLSearchParams(location.search);
  if (params.get("auth") !== "link") return "none";
  const hash = params.get("token_hash"), type = params.get("type");
  // The token is single-use and sensitive: it leaves the address bar before anything else happens (and the Referer).
  history.replaceState(null, "", "/");
  const client = getSupabase();
  if (!client || !hash || hash.length > 256 || !(LINK_TYPES as readonly (string | null)[]).includes(type)) return "error";
  const { data, error } = await client.auth.verifyOtp({ token_hash: hash, type: type as (typeof LINK_TYPES)[number] });
  if (error) return "error";
  session = data.session as Session | null;
  await refreshState();
  return type === "email_change" ? "email-changed" : "signed-in";
}

export async function requestEmailChange(newEmail: string): Promise<void> {
  const client = requireClient();
  const address = newEmail.trim();
  if (!EMAIL_RE.test(address)) throw new AuthFlowError("invalid_email");
  const { error } = await client.auth.updateUser({ email: address }, { emailRedirectTo: redirectTo() });
  if (error) throw authError(error, "request");
}

// ---- consent and device data ----------------------------------------------------------------------

function requireAccountClient(): SupabaseClient {
  const client = getSupabase();
  if (!client || state.status !== "signed-in") throw new AccountError("server");
  return client;
}

export async function giveConsent(opts: { locale: Lang; ageConfirmed: boolean }): Promise<void> {
  if (opts.ageConfirmed !== true) throw new AccountError("age_not_confirmed");
  const client = requireAccountClient();
  if (navigator.onLine === false) throw new AccountError("offline");
  await bindPrefs(state.userId ?? "", state.consent, state.localDecision); // never send settings that are not this account's
  const device = readPrefs();
  // While the question "upload this device's data?" is open, the device's tags and times are part of that data (PR-01):
  // the account starts with the defaults, and uploadLocalData() sends the device's settings if the user says yes.
  const waiting = state.localDecision === "pending";
  const prefs = waiting ? { ...defaultPrefs(), lang: device.lang, theme: device.theme } : device;
  // The defaults sent while the question is open are a placeholder: stamped at the epoch, so they lose to any real setting.
  // Settings the person never changed on this device are no choice at all: they must not replace an account's settings (a new
  // consent version asks the same account again), so they carry the placeholder too.
  const chosenAt = Math.max(readPrefsUpdatedAt(), ...Object.values(readFieldStamps()));
  let sending = prefs;
  let changedAt = PLACEHOLDER_SETTINGS_AT;
  let merged: { prefs: Prefs; at: number } | null = null;
  if (!waiting && chosenAt > 0) {
    // Same rules as an upload: only what the person chose here goes up, the account's other settings stay as they are.
    merged = mergeIntoAccount(device, readFieldStamps(), await readServerSettings(client));
    if (merged) { sending = merged.prefs; changedAt = merged.at; }
  }
  const { error } = await client.rpc("give_consent", {
    p_consent_version: CONSENT_VERSION, p_notice_version: NOTICE_VERSION, p_locale: opts.locale, p_age_confirmed: true,
    p_settings: {
      lang: sending.lang, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", reminder_times: sending.reminderTimes,
      skip_if_logged: sending.skipIfLogged, tags: sending.tags, client_updated_at: toIso(changedAt),
    },
  });
  if (error) throw new AccountError(isNetwork(error) ? "offline" : "server");
  if (!waiting) {
    // The server now holds exactly these settings (or already held everything this device chose).
    if (merged) writePrefs(merged.prefs, merged.at);
    else if (chosenAt === 0) writePrefs(prefs, PLACEHOLDER_SETTINGS_AT);
    await setMeta("settingsDirty", false);
  }
  await refreshState();
}

/** Live entries that belong to the device itself (no account owns them yet). */
export async function localDataCount(): Promise<number> {
  if (((await getMeta("ownerId")) ?? null) !== null) return 0;
  return unconfirmedCount(); // check-ins the server is known to hold are not the device's to upload
}

/** Settings stamped with this time were never chosen by anyone: any setting made on a device is newer. */
const PLACEHOLDER_SETTINGS_AT = 0;

type ServerSettings = { prefs: Pick<Prefs, "lang" | "tags" | "reminderTimes" | "skipIfLogged">; at: number };

async function readServerSettings(client: SupabaseClient): Promise<ServerSettings | null> {
  const { data, error } = await client.from("user_settings").select("lang,reminder_times,skip_if_logged,tags,client_updated_at").maybeSingle();
  if (error) throw new AccountError(isNetwork(error as AuthApiError) ? "offline" : "server");
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const base = defaultPrefs();
  const prefs = normalizePrefs({ lang: row.lang, tags: row.tags, reminderTimes: row.reminder_times, skipIfLogged: row.skip_if_logged }, base);
  return { prefs: { lang: prefs.lang, tags: prefs.tags, reminderTimes: prefs.reminderTimes, skipIfLogged: prefs.skipIfLogged }, at: parseTime(row.client_updated_at) ?? PLACEHOLDER_SETTINGS_AT };
}

const sameTag = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What the device's settings become when its data joins an account that has settings of its own (D21).
 * Each field follows its own stamp: the device's value wins only if the person chose that field on this device (stamp > 0)
 * after the account last changed (stamp > the account's). A field that was never chosen here never wins.
 * Tags are only added, never removed: the account's come first, then the device's custom or relabelled ones (and only if the person
 * touched the tag list here). A default tag the account does not have is not added back. Past 100 tags the device's surplus is dropped.
 * Returns null when the account already has all of it.
 */
function mergeIntoAccount(device: Prefs, stamps: FieldStamps, server: ServerSettings | null): { prefs: Prefs; at: number } | null {
  const chosen = SYNCED_FIELDS.filter((f) => stamps[f] > 0);
  if (chosen.length === 0) return null;
  if (!server || server.at <= PLACEHOLDER_SETTINGS_AT) return { prefs: device, at: Math.max(...chosen.map((f) => stamps[f])) }; // nothing real to protect: the account holds our own defaults
  const wins = (f: (typeof SYNCED_FIELDS)[number]) => stamps[f] > 0 && stamps[f] > server.at;

  const byId = new Map(server.prefs.tags.map((t) => [t.id, t]));
  if (stamps.tags > 0) {
    const defaults = new Map(defaultPrefs().tags.map((t) => [t.id, t]));
    for (const t of device.tags) {
      if (sameTag(defaults.get(t.id), t)) continue; // a default the person never changed
      if (!byId.has(t.id) || wins("tags")) byId.set(t.id, t);
    }
  }
  const tags = sanitizeTags([...byId.values()]);
  if (byId.size > tags.length && import.meta.env.DEV) console.warn(`[rasa] ${byId.size - tags.length} tag(s) from this device did not fit the account's limit of 100 and were left out`);
  const prefs: Prefs = {
    ...device,
    tags,
    lang: wins("lang") ? device.lang : server.prefs.lang,
    reminderTimes: wins("reminderTimes") ? device.reminderTimes : server.prefs.reminderTimes,
    skipIfLogged: wins("skipIfLogged") ? device.skipIfLogged : server.prefs.skipIfLogged,
  };
  const same = sameTag(tags, server.prefs.tags) && prefs.lang === server.prefs.lang
    && sameTag(prefs.reminderTimes, server.prefs.reminderTimes) && prefs.skipIfLogged === server.prefs.skipIfLogged;
  if (same) return null;
  const winning = SYNCED_FIELDS.filter(wins).map((f) => stamps[f]);
  return { prefs, at: Math.max(server.at + 1, ...winning) };
}

export async function uploadLocalData(): Promise<{ queued: number }> {
  const client = requireAccountClient();
  if (state.consent !== "given") throw new AccountError("server");
  const owner = (await getMeta("ownerId")) ?? null;
  if (owner === state.userId) return { queued: 0 };
  if (owner !== null) throw new AccountError("server"); // another account's data is never uploaded
  // Settings the user chose on this device go with its data. A device that never changed them has nothing to upload:
  // the next sync takes the account's. Read the account's first, so a failure here changes nothing.
  const device = readPrefs();
  const stamps = readFieldStamps();
  const merge = SYNCED_FIELDS.some((f) => stamps[f] > 0) ? mergeIntoAccount(device, stamps, await readServerSettings(client)) : null;
  // Queue first, claim second: if this is interrupted the user is asked again and queuing is safe to repeat.
  const queued = await markAllDirty();
  await setMeta("ownerId", state.userId);
  if (merge) {
    writePrefs(merge.prefs, merge.at);
    await setMeta("settingsDirty", true);
  } else {
    await setMeta("settingsDirty", false); // the account has all of it, or nothing was chosen here; the next sync takes the account's copy
  }
  await refreshState();
  void syncNow().catch(() => undefined);
  return { queued };
}

export async function discardLocalData(): Promise<void> {
  requireAccountClient();
  await wipeKeepingPause();
  await setMeta("ownerId", state.userId);
  if (readOwnerKey() === null) await clearAccountPrefs(); // settings made on this device belong to the data being discarded
  await refreshState();
  void syncNow().catch(() => undefined); // the first sync on an empty device is a full pull
}

export async function forgetServerData(): Promise<void> {
  const client = requireAccountClient();
  if (navigator.onLine === false) throw new AccountError("offline");
  // Stop sync before the withdrawal: a run that is still reading or sending would race the server's cleanup.
  const release = holdSync();
  try {
    await cancelSyncRuns();
    const { error } = await client.rpc("forget_my_data");
    if (error) throw new AccountError(isNetwork(error) ? "offline" : "server");
    await detachFromAccount(); // the entries stay and are the device's own again; consent asks what to do with them (D21)
    // Reminders belong to the device, not the account (D26), so they keep running.
    await refreshState(); // consent is now "none", so syncAllowed() stays false once the hold ends
  } finally {
    release();
  }
}

// ---- sign-out and account deletion ---------------------------------------------------------------

function clearAccountCaches() {
  try { localStorage.removeItem(KEYS.consent); } catch { /* nothing to clear */ }
  clearPrefsStamps();
}

/**
 * How many check-ins exist only on this device. When the server holds no copy of this device's data (no consent, not this
 * account's data, or the account's server data was forgotten) that is every entry; otherwise it is what is still queued.
 */
async function unsentCount(): Promise<number> {
  const owner = (await getMeta("ownerId")) ?? null;
  const covered = state.status === "signed-in" && state.consent === "given" && owner !== null && owner === state.userId && state.localDecision === "none";
  return covered ? outboxSize() : (await listEntries()).length;
}

export async function signOut(opts: { wipeDevice: boolean; discardPending: boolean }): Promise<void> {
  const client = getSupabase();
  if (navigator.onLine !== false && syncAllowed()) await syncNow().catch(() => undefined);
  if (opts.wipeDevice && !opts.discardPending && (await unsentCount()) > 0) throw new AccountError("pending_changes");
  // Reminders belong to the device (D26): signing out keeps them, unless the device is being cleared for someone else.
  if (opts.wipeDevice) await disablePush().catch(() => undefined);
  if (client) {
    const { error } = await client.auth.signOut({ scope: "local" }).catch((e: unknown) => ({ error: e }));
    if (error) throw new AccountError("server"); // never wipe the device while the session is still alive
  }
  session = null;
  clearAccountCaches();
  if (opts.wipeDevice) {
    const { lang, theme } = readPrefs();
    await wipeKeepingPause();
    try { localStorage.removeItem(KEYS.prefsOwner); } catch { /* nothing to clear */ }
    writePrefs({ ...defaultPrefs(), lang, theme }, null);
  }
  await refreshState();
}

async function apiErrorCode(res: Response): Promise<string | null> {
  try {
    return ((await res.json()) as { error?: { code?: string } }).error?.code ?? null;
  } catch {
    return null;
  }
}

export async function deleteAccount(): Promise<void> {
  const client = requireAccountClient();
  if (navigator.onLine === false) throw new AccountError("offline");
  const token = (await client.auth.getSession()).data.session?.access_token;
  if (!token) throw new AccountError("server");
  // Deleting the account clears this device too (every rasa.* key and the database), so its reminders stop as well.
  await disablePush().catch(() => undefined);
  let res: Response;
  try {
    res = await fetch("/api/account/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ confirm: "DELETE" } satisfies AccountDeleteRequest),
    });
  } catch {
    throw new AccountError("offline");
  }
  if (!res.ok) throw new AccountError((await apiErrorCode(res)) === "delete_incomplete" ? "delete_incomplete" : "server");
  await client.auth.signOut({ scope: "local" }).catch(() => undefined); // the account is gone; this only clears the local session
  session = null;
  paused = false;
  await wipeLocal();
  dispatchEvent(new CustomEvent(EVENTS.syncPaused, { detail: false })); // the stored pause went with the database
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith("rasa.")) localStorage.removeItem(key);
  }
  dispatchEvent(new Event(EVENTS.prefsChanged));
  await refreshState();
}
