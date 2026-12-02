// Sign-in (code + link), consent, device data decisions, sign-out, account deletion
// (ARCHITECTURE.md §2.6, §2.7, §3, §6, §7.6). Signatures are frozen; failures are codes, never text.
import type { SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import type { AccountDeleteRequest } from "../../shared/api-contract";
import type { Lang } from "../i18n";
import { getMeta, listEntries, markAllDirty, outboxSize, setMeta, wipeLocal } from "./db";
import { wipeKeepingPause } from "./local";
import { cancelSyncRuns, holdSync } from "./runstate";
import { defaultPrefs, EVENTS, KEYS, normalizePrefs, OTP_LENGTH, parseTime, readPrefs, readPrefsUpdatedAt, sanitizeTags, toIso, writePrefs } from "./internal";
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
};
/** Same as private.min_consent_version() in SQL. Bump both together (PR-07). */
export const CONSENT_VERSION = 1;
/** Version of the privacy notice text shown to the user. */
export const NOTICE_VERSION = "2026-12-02";

export type AuthErrorCode = "invalid_email" | "rate_limited" | "invalid_code" | "expired" | "offline" | "unconfigured" | "unknown";
export class AuthFlowError extends Error {
  constructor(public code: AuthErrorCode) { super(code); }
}
export type AccountErrorCode = "offline" | "pending_changes" | "age_not_confirmed" | "server" | "delete_incomplete";
export class AccountError extends Error {
  constructor(public code: AccountErrorCode) { super(code); }
}

type Session = { user: { id: string; email?: string | null }; access_token?: string };
type AuthApiError = { status?: number; code?: string; message?: string; name?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK_TYPES = ["email", "email_change"] as const;

const SIGNED_OUT: AuthState = { status: "signed-out", userId: null, email: null, consent: "unknown", localDecision: "none" };
let state: AuthState = { status: "loading", userId: null, email: null, consent: "unknown", localDecision: "none" };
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

async function readConsent(client: SupabaseClient, userId: string): Promise<ConsentStatus> {
  try {
    const { data, error } = await client.from("consents").select("consent_version").is("withdrawn_at", null).order("id", { ascending: false }).limit(1);
    if (error || !Array.isArray(data)) return cachedConsent(userId); // offline or a server hiccup: what was true last time
    const version = (data[0] as { consent_version?: number } | undefined)?.consent_version;
    const status: ConsentStatus = typeof version !== "number" ? "none" : version >= CONSENT_VERSION ? "given" : "outdated";
    try { localStorage.setItem(KEYS.consent, JSON.stringify({ userId, status })); } catch { /* the cache is optional */ }
    return status;
  } catch {
    return cachedConsent(userId);
  }
}

async function decideLocal(userId: string, consent: ConsentStatus): Promise<LocalDecision> {
  const owner = (await getMeta("ownerId")) ?? null;
  if (owner === userId) return "none";
  if (owner !== null) return "foreign";
  if ((await localDataCount()) > 0) return "pending";
  // An empty device joins the account without a question, but only once consent covers what comes next.
  if (consent === "given") await setMeta("ownerId", userId);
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
  const untouched = JSON.stringify(readPrefs()) === JSON.stringify(clean) && localStorage.getItem(KEYS.prefsUpdatedAt) === null && readOwnerKey() === null;
  if (!untouched) {
    try {
      localStorage.removeItem(KEYS.prefsUpdatedAt);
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
  const userId = session.user.id, email = session.user.email ?? null;
  const consent = await readConsent(client, userId);
  const localDecision = await decideLocal(userId, consent);
  if (run !== generation) return;
  await bindPrefs(userId, consent, localDecision);
  if (run !== generation) return;
  const wasAllowed = syncAllowed();
  apply({ status: "signed-in", userId, email, consent, localDecision });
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
  addEventListener(EVENTS.syncPaused, (e) => { paused = (e as CustomEvent<boolean>).detail === true; });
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

/** Called once by main.tsx. Handles ?auth=link&token_hash=…&type=email|email_change, then removes it from the URL. */
export async function completeLinkSignIn(): Promise<"signed-in" | "email-changed" | "none" | "error"> {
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
  const changedAt = waiting ? PLACEHOLDER_SETTINGS_AT : (readPrefsUpdatedAt() || Date.now());
  const { error } = await client.rpc("give_consent", {
    p_consent_version: CONSENT_VERSION, p_notice_version: NOTICE_VERSION, p_locale: opts.locale, p_age_confirmed: true,
    p_settings: {
      lang: prefs.lang, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", reminder_times: prefs.reminderTimes,
      skip_if_logged: prefs.skipIfLogged, tags: prefs.tags, client_updated_at: toIso(changedAt),
    },
  });
  if (error) throw new AccountError(isNetwork(error) ? "offline" : "server");
  if (!waiting) {
    // The server now holds exactly these settings.
    writePrefs(prefs, changedAt);
    await setMeta("settingsDirty", false);
  }
  await refreshState();
}

/** Live entries that belong to the device itself (no account owns them yet). */
export async function localDataCount(): Promise<number> {
  if (((await getMeta("ownerId")) ?? null) !== null) return 0;
  return (await listEntries()).length;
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

/**
 * What the device's settings become when its data joins an account that has settings of its own.
 * Tags are only ever added (by id; the device's label wins for the same id only if the device changed it later).
 * Language, times and "skip if logged" follow whoever changed them last, by the device's own timestamp.
 * Returns null when the account already has all of it.
 */
function mergeIntoAccount(device: Prefs, deviceAt: number, server: ServerSettings | null): { prefs: Prefs; at: number } | null {
  if (!server || server.at <= PLACEHOLDER_SETTINGS_AT) return { prefs: device, at: deviceAt }; // nothing real to protect: the account holds our own defaults
  const deviceWins = deviceAt > server.at;
  const byId = new Map(server.prefs.tags.map((t) => [t.id, t]));
  for (const t of device.tags) if (!byId.has(t.id) || deviceWins) byId.set(t.id, t);
  const tags = sanitizeTags([...byId.values()]);
  const chosen = deviceWins ? device : { ...device, ...server.prefs };
  const prefs: Prefs = { ...device, lang: chosen.lang, reminderTimes: chosen.reminderTimes, skipIfLogged: chosen.skipIfLogged, tags };
  const same = JSON.stringify(tags) === JSON.stringify(server.prefs.tags) && prefs.lang === server.prefs.lang
    && JSON.stringify(prefs.reminderTimes) === JSON.stringify(server.prefs.reminderTimes) && prefs.skipIfLogged === server.prefs.skipIfLogged;
  return same ? null : { prefs, at: Math.max(deviceAt, server.at + 1) };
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
  const untouched = JSON.stringify({ ...device, lang: "", theme: "" }) === JSON.stringify({ ...defaultPrefs(), lang: "", theme: "" });
  const deviceAt = readPrefsUpdatedAt() || (untouched ? 0 : 1); // custom settings from before timestamps existed count as the oldest real choice
  const merge = deviceAt > 0 ? mergeIntoAccount(device, deviceAt, await readServerSettings(client)) : null;
  // Queue first, claim second: if this is interrupted the user is asked again and queuing is safe to repeat.
  const queued = await markAllDirty();
  await setMeta("ownerId", state.userId);
  if (merge) {
    writePrefs(merge.prefs, merge.at);
    await setMeta("settingsDirty", true);
  } else if (deviceAt > 0) {
    await setMeta("settingsDirty", false); // the account has all of it; the next sync takes the account's copy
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
    await disablePush().catch(() => undefined);
    await refreshState(); // consent is now "none", so syncAllowed() stays false once the hold ends
  } finally {
    release();
  }
}

// ---- sign-out and account deletion ---------------------------------------------------------------

function clearAccountCaches() {
  try {
    localStorage.removeItem(KEYS.consent);
    localStorage.removeItem(KEYS.prefsUpdatedAt);
  } catch { /* nothing to clear */ }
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
  await disablePush().catch(() => undefined); // needs the session, so before it ends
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
