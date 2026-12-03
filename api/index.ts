// Rasa API: one Vercel function (ARCHITECTURE.md §4). Health data never passes through here: the client writes to
// Supabase directly under RLS. This function only holds push devices, the reminder cron, and account deletion.
// Push needs no account (D26): a device registers its own subscription and reminder settings, and proves it owns that
// registration with the subscription's `auth` secret.
// Single file on purpose: it imports npm packages and erased types only, so it does not depend on how Vercel
// resolves relative runtime imports.
import { ECDH } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { timingSafeEqual } from "hono/utils/buffer";
import * as webpush from "web-push";
import type { AccountDeleteRequest, ApiError, ApiErrorCode, CronSummary, OkResponse, PushKeyResponse, PushPayload, SubscribeResponse } from "../shared/api-contract.ts";

export type Jwks = NonNullable<NonNullable<Parameters<SupabaseClient["auth"]["getClaims"]>[1]>["jwks"]>;
export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } };
export type ApiDeps = {
  /** null when SUPABASE_URL / SUPABASE_SECRET_KEY are missing: authenticated routes answer server_misconfigured. */
  supabase: SupabaseClient | null;
  sendNotification: (sub: PushTarget, payload: string, options: Record<string, unknown>) => Promise<{ statusCode: number }>;
  now: () => Date;
  random: () => number;
  /** The project's public signing keys (GET <project>/auth/v1/.well-known/jwks.json). */
  fetchJwks: () => Promise<Jwks>;
  env: { VAPID_PUBLIC_KEY: string; VAPID_PRIVATE_KEY: string; VAPID_SUBJECT: string; CRON_SECRET: string };
};

// Push-service host allowlist (SSRF). Must stay identical to private.push_endpoint_allowed() in
// supabase/migrations/*_schema.sql; tests/integration checks both against the same matrix.
const PUSH_HOSTS_EXACT = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const PUSH_HOSTS_SUFFIX = [".push.apple.com", ".notify.windows.com"];
const PUSH_ENDPOINT_RE = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\/\S*$/;

export function isAllowedPushEndpoint(raw: string): boolean {
  if (raw.length > 1024 || !PUSH_ENDPOINT_RE.test(raw)) return false;
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
  const h = u.hostname;
  return PUSH_HOSTS_EXACT.includes(h) || h === "push.apple.com" || PUSH_HOSTS_SUFFIX.some((s) => h.endsWith(s));
}

const STATUS = {
  bad_request: 400, unauthorized: 401, consent_required: 403, not_found: 404, payload_too_large: 413,
  endpoint_not_allowed: 422, subscription_limit: 409, rate_limited: 429, push_failed: 502, forbidden: 403,
  server_misconfigured: 500, delete_incomplete: 500, internal: 500,
} as const satisfies Record<ApiErrorCode, number>;

const err = (c: Context, code: ApiErrorCode) => c.json({ error: { code } } satisfies ApiError, STATUS[code]);

// Rasa speaks Indonesian only.
const MESSAGE = { title: "Lagi merasa apa?", bodies: ["Luangkan sepuluh detik untuk check-in.", "Check-in singkat membantumu melihat pola nanti.", "Berhenti sejenak. Bagaimana suasana hatimu sekarang?"] };
/** Sent once when a device registers: it proves the subscription is real, and shows the person that reminders arrive. */
export const WELCOME: PushPayload = { title: "Pengingat aktif", body: "Rasa akan mengingatkanmu pada jam yang kamu pilih.", url: "/", tag: "test" };

// Notifications never carry mood data (PR-15): fixed titles and bodies only.
function payloadFor(tag: PushPayload["tag"], random: () => number): PushPayload {
  const m = MESSAGE;
  const body = m.bodies[Math.min(m.bodies.length - 1, Math.floor(random() * m.bodies.length))];
  return { title: m.title, body, url: "/?checkin=1", tag };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const P256DH = /^[A-Za-z0-9_-]{80,100}={0,2}$/;
const AUTH_SECRET = /^[A-Za-z0-9_-]{16,32}={0,2}$/;
const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// IANA names such as "Asia/Jakarta" or "UTC"; the database checks the name really exists.
const TZ = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;
const MAX_CONSECUTIVE_FAILURES = 5;
const SEND_CONCURRENCY = 20;

// Cron capacity (vercel.json: maxDuration 60 s, one run per minute). Worst case a send takes its 10 s timeout, so 20 at a
// time is 2 sends/s: only ~90 sends fit in the 45 s send budget. Typical sends take ~0.3 s (~60/s, 2,700 per budget).
// One run claims at most CRON_CLAIM_LIMIT reminders; the rest stay unclaimed (claim_due_device_reminders excludes only slots it
// logged) and the next minute's run takes them, inside the 10 minute window. 200 per run is ~2,000 per slot window.
// If the push services are slow enough to exhaust the budget, the remaining claimed reminders are dropped and counted as
// failed rather than overrunning maxDuration: at-most-once by design (ARCHITECTURE §5.2).
export const CRON_CLAIM_LIMIT = 200;
export const CRON_SEND_BUDGET_MS = 45_000;
const MIN_CRON_SECRET_LENGTH = 32;

// Only these signing algorithms are accepted for access tokens; the project signs with ES256 (JWKS). A token that names
// anything else is refused before any verification, so it cannot make supabase-js call the Auth server for it.
const JWT_ALGS = new Set(["ES256", "RS256"]);
// Access tokens are verified here, against the project's JWKS, which this instance keeps in memory: fetched once, then
// refreshed at most once a minute and only when a token names a key id the cache does not have, plus after JWKS_TTL_MS
// so a revoked key does not stay trusted. A token whose key id is still unknown after a refresh is refused locally:
// supabase-js is never asked to fetch keys or fall back to the Auth server for it, so unknown ids cost nothing upstream
// and cannot lock anybody out.
export const JWKS_REFRESH_MIN_MS = 60_000;
export const JWKS_TTL_MS = 600_000;
// While the instance has no keys at all (the first fetch failed), it may try again after this short pause instead of the
// full minute, and answers 503 meanwhile: the Auth server being unreachable is not the user's token being wrong.
export const JWKS_RETRY_MS = 5_000;
// Keys that could not be refreshed for twice the TTL are dropped (fail closed, appsec L1): a revoked key must not stay
// trusted for as long as the Auth server is unreachable. Requests then get the same 503 as a cold instance without keys.
export const JWKS_MAX_AGE_MS = 2 * JWKS_TTL_MS;

function jwtHeader(token: string): { alg: unknown; kid: string } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const h = JSON.parse(atob(parts[0].replace(/-/g, "+").replace(/_/g, "/")));
    return isObject(h) ? { alg: h.alg, kid: typeof h.kid === "string" ? h.kid.slice(0, 64) : "" } : null;
  } catch {
    return null;
  }
}

type Caller = { sub: string; sessionId: string | null };
type DeviceRow = { id: string; endpoint: string; p256dh: string; auth: string; failure_count: number };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

async function readJson(c: Context): Promise<unknown> {
  try { return await c.req.json(); } catch { return undefined; }
}

export function createApp(deps: ApiDeps): Hono {
  const { env } = deps;

  const getPath = (request: Request) => {
    const url = new URL(request.url);
    const rewritten = url.searchParams.get("__path");
    return url.pathname === "/api" && rewritten !== null ? `/api/${rewritten}` : url.pathname;
  };

  const app = new Hono({ getPath }).basePath("/api");

  app.use("*", bodyLimit({ maxSize: 4 * 1024, onError: (c) => err(c, "payload_too_large") }));
  app.use("*", async (c, next) => {
    await next();
    if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
  });
  app.notFound((c) => err(c, "not_found"));
  app.onError((_e, c) => {
    console.error("unhandled_error");
    return err(c, "internal");
  });

  const smallBody = bodyLimit({ maxSize: 1024, onError: (c) => err(c, "payload_too_large") });

  let jwks: Jwks | null = null;
  let jwksFetchedAt = 0; // last attempt, successful or not
  let jwksOkAt = 0; // last successful fetch
  let jwksInflight: Promise<void> | null = null;

  // One fetch at a time, shared by every request waiting for it. A failed fetch keeps whatever is cached. The time of the
  // attempt is noted when it ENDS, so a slow fetch does not eat into the pause before the next one.
  function refreshJwks(): Promise<void> {
    jwksInflight ??= (async () => {
      try {
        const fresh = await deps.fetchJwks();
        if (Array.isArray(fresh?.keys) && fresh.keys.length > 0) {
          jwks = fresh;
          jwksOkAt = deps.now().getTime();
        }
      } catch { /* keep the cached keys */ } finally {
        jwksFetchedAt = deps.now().getTime();
        jwksInflight = null;
      }
    })();
    return jwksInflight;
  }

  async function keyFor(kid: string): Promise<Jwks | null | "unavailable"> {
    const now = () => deps.now().getTime();
    const age = () => now() - jwksFetchedAt;
    const has = (k: Jwks | null) => k?.keys.some((x) => x.kid === kid) ?? false;

    // Fast path (t08 R3-1): a known kid in keys younger than 2x TTL is served at once. Past the TTL a refresh starts in
    // the background, but no request waits for it, so a slow Auth server cannot stall signed-in users.
    let keys = jwks as Jwks | null;
    if (keys !== null && now() - jwksOkAt <= JWKS_MAX_AGE_MS && has(keys)) {
      if (now() - jwksOkAt > JWKS_TTL_MS && !jwksInflight && age() >= JWKS_RETRY_MS) void refreshJwks();
      return keys;
    }

    // Wait only when there are no keys, the kid is unknown, or the keys are too old to trust.
    if (jwksInflight) await jwksInflight; // a fetch is already running: wait for it instead of starting another
    if (jwks !== null && now() - jwksOkAt > JWKS_MAX_AGE_MS) jwks = null;
    keys = jwks as Jwks | null;
    if (keys === null) {
      if (jwksFetchedAt === 0 || age() >= JWKS_RETRY_MS) await refreshJwks();
      keys = jwks as Jwks | null;
      return keys === null ? "unavailable" : has(keys) ? keys : null;
    }
    if (has(keys)) return keys;
    if (age() >= JWKS_REFRESH_MIN_MS) {
      await refreshJwks();
      keys = jwks as Jwks | null;
      if (has(keys)) return keys;
    }
    return null;
  }

  // Any verification failure is a 401, never a 500 (appsec F8).
  async function authenticate(c: Context): Promise<Caller | Response> {
    const token = /^Bearer\s+(\S+)$/i.exec(c.req.header("Authorization") ?? "")?.[1];
    if (!token) return err(c, "unauthorized");
    if (!deps.supabase) return err(c, "server_misconfigured");

    let keys: Jwks | undefined;
    if (token.split(".").length === 3) {
      const header = jwtHeader(token);
      if (!header || typeof header.alg !== "string" || !JWT_ALGS.has(header.alg) || header.kid === "") return err(c, "unauthorized");
      const known = await keyFor(header.kid);
      // No keys at all: the Auth server could not be reached. 503 with the existing `internal` code, not a 401, so a
      // client does not ask a signed-in user to sign in again.
      if (known === "unavailable") return c.json({ error: { code: "internal" } } satisfies ApiError, 503);
      if (!known) return err(c, "unauthorized");
      keys = known;
    }

    let claims: Record<string, unknown> | undefined;
    try {
      const { data, error } = await deps.supabase.auth.getClaims(token, keys ? { jwks: keys } : undefined);
      if (error) return err(c, "unauthorized");
      claims = data?.claims as Record<string, unknown> | undefined;
    } catch {
      return err(c, "unauthorized");
    }
    if (!claims || claims.role !== "authenticated" || typeof claims.sub !== "string" || !UUID.test(claims.sub)) return err(c, "unauthorized");
    return { sub: claims.sub, sessionId: typeof claims.session_id === "string" ? claims.session_id : null };
  }

  async function send(sub: PushTarget, payload: PushPayload): Promise<{ ok: true } | { ok: false; status: number | null }> {
    if (!isAllowedPushEndpoint(sub.endpoint)) {
      console.warn("push_endpoint_rejected");
      return { ok: false, status: null };
    }
    try {
      await deps.sendNotification(sub, JSON.stringify(payload), {
        TTL: 3600, urgency: "normal", timeout: 10_000,
        vapidDetails: { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY },
      });
      return { ok: true };
    } catch (e) {
      const status = (e as { statusCode?: unknown }).statusCode;
      console.error("push_send_failed", typeof status === "number" ? status : null);
      return { ok: false, status: typeof status === "number" ? status : null };
    }
  }

  const gone = (status: number | null) => status === 404 || status === 410;

  app.get("/health", (c) => c.json({ ok: true } satisfies OkResponse));

  app.get("/push/key", (c) => {
    if (!env.VAPID_PUBLIC_KEY) return err(c, "server_misconfigured");
    c.header("Cache-Control", "public, max-age=3600");
    return c.json({ publicKey: env.VAPID_PUBLIC_KEY } satisfies PushKeyResponse);
  });

  /**
   * Whether the browser keys can be used at all: p256dh a P-256 public point, auth 16 bytes. A key that is not a point
   * makes the encryption fail here, before the push service is asked, so the welcome could not tell it is fake.
   */
  function usableKeys(p256dh: string, auth: string): boolean {
    try {
      const point = Buffer.from(p256dh, "base64url");
      if (point.length !== 65 || point[0] !== 4 || Buffer.from(auth, "base64url").length !== 16) return false;
      ECDH.convertKey(point, "prime256v1"); // throws for bytes that are not on the curve
      return true;
    } catch {
      return false;
    }
  }

  /** The device's subscription keys from a request body, or null when they are not well formed. */
  function deviceKeys(body: unknown): { endpoint: string; auth: string } | null {
    if (!isObject(body) || typeof body.endpoint !== "string" || typeof body.auth !== "string") return null;
    if (body.endpoint.length > 1024 || !AUTH_SECRET.test(body.auth)) return null;
    return { endpoint: body.endpoint, auth: body.auth };
  }

  app.post("/push/subscribe", async (c) => {
    if (!deps.supabase) return err(c, "server_misconfigured");
    const db = deps.supabase;
    const body = await readJson(c);
    const s = isObject(body) && isObject(body.subscription) ? body.subscription : null;
    const keys = s && isObject(s.keys) ? s.keys : null;
    if (!isObject(body) || !s || !keys || typeof s.endpoint !== "string" || s.endpoint.length > 1024
      || typeof keys.p256dh !== "string" || typeof keys.auth !== "string" || !P256DH.test(keys.p256dh) || !AUTH_SECRET.test(keys.auth)
      || !usableKeys(keys.p256dh, keys.auth)) return err(c, "bad_request");
    const { tz, times, skipIfLogged, lastCheckin } = body;
    if (typeof tz !== "string" || !TZ.test(tz) || !Array.isArray(times) || times.length > 6 || !times.every((t) => typeof t === "string" && HHMM.test(t))
      || typeof skipIfLogged !== "boolean" || !(lastCheckin === null || lastCheckin === undefined || (typeof lastCheckin === "string" && DATE.test(lastCheckin)))) return err(c, "bad_request");
    if (!isAllowedPushEndpoint(s.endpoint)) return err(c, "endpoint_not_allowed");

    // Owner check, the device cap, and the upsert are one locked database operation.
    const { data, error } = await db.rpc("register_push_device", {
      p_endpoint: s.endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_tz: tz, p_times: [...new Set(times as string[])].sort(),
      p_skip: skipIfLogged, p_last_checkin: skipIfLogged ? (lastCheckin ?? null) : null,
    });
    if (error || !isObject(data)) throw new Error("register_failed");
    if (data.result === "endpoint_not_allowed" || data.result === "bad_request" || data.result === "forbidden" || data.result === "subscription_limit") return err(c, data.result);
    if (data.result !== "ok" || typeof data.id !== "string") throw new Error("register_failed");
    if (data.created !== true) return c.json({ id: data.id, created: false } satisfies SubscribeResponse);

    // A new device gets one notification at once. It shows the person that reminders reach this device, and it proves
    // the subscription is real: one the push service refuses (made up, expired, or made with another key) is not kept.
    const result = await send({ endpoint: s.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }, WELCOME);
    if (!result.ok && result.status !== null && result.status >= 400 && result.status < 500 && result.status !== 429) {
      await db.from("push_devices").delete().eq("id", data.id);
      return err(c, "push_failed");
    }
    if (result.ok) await db.from("push_devices").update({ last_success_at: deps.now().toISOString() }).eq("id", data.id);
    return c.json({ id: data.id, created: true } satisfies SubscribeResponse);
  });

  app.post("/push/unsubscribe", async (c) => {
    if (!deps.supabase) return err(c, "server_misconfigured");
    const device = deviceKeys(await readJson(c));
    if (!device) return err(c, "bad_request");
    // Only the browser that holds the auth secret can remove its registration. An unknown pair is not an error.
    const { error } = await deps.supabase.from("push_devices").delete().eq("endpoint", device.endpoint).eq("auth", device.auth);
    if (error) throw new Error("unsubscribe_failed");
    return c.json({ ok: true } satisfies OkResponse);
  });

  app.post("/push/test", async (c) => {
    if (!deps.supabase) return err(c, "server_misconfigured");
    const db = deps.supabase;
    const device = deviceKeys(await readJson(c));
    if (!device) return err(c, "bad_request");

    // Owner check and the per-device 60 s limit in one locked operation.
    const { data, error } = await db.rpc("claim_push_device_test", { p_endpoint: device.endpoint, p_auth: device.auth, p_now: deps.now().toISOString() });
    if (error || !isObject(data)) throw new Error("test_claim_failed");
    if (data.result === "rate_limited") return err(c, "rate_limited");
    if (data.result !== "ok" || typeof data.endpoint !== "string" || !isAllowedPushEndpoint(data.endpoint)) return err(c, "not_found");

    const result = await send({ endpoint: data.endpoint, keys: { p256dh: String(data.p256dh), auth: String(data.auth) } },
      payloadFor("test", deps.random));
    if (result.ok) {
      await db.from("push_devices").update({ last_success_at: deps.now().toISOString(), failure_count: 0 }).eq("id", String(data.id));
      return c.json({ ok: true } satisfies OkResponse);
    }
    if (gone(result.status)) await db.from("push_devices").delete().eq("id", String(data.id));
    return err(c, "push_failed");
  });

  app.post("/account/delete", smallBody, async (c) => {
    const caller = await authenticate(c);
    if (caller instanceof Response) return caller;
    const body = (await readJson(c)) as Partial<AccountDeleteRequest> | undefined;
    if (!isObject(body) || body.confirm !== "DELETE") return err(c, "bad_request");
    if (!caller.sessionId) return err(c, "unauthorized");

    const { error } = await deps.supabase!.rpc("delete_account", { p_user: caller.sub, p_session: caller.sessionId });
    if (error) {
      if (error.code === "42501") return err(c, "unauthorized");
      console.error("account_delete_failed");
      return err(c, "delete_incomplete");
    }
    return c.json({ ok: true } satisfies OkResponse);
  });

  app.post("/cron/reminders", smallBody, async (c) => {
    if (!env.CRON_SECRET || env.CRON_SECRET.length < MIN_CRON_SECRET_LENGTH || !deps.supabase) return err(c, "server_misconfigured");
    const given = /^Bearer (.+)$/.exec(c.req.header("Authorization") ?? "")?.[1] ?? "";
    if (!(await timingSafeEqual(given, env.CRON_SECRET))) return err(c, "unauthorized");
    const db = deps.supabase;
    const started = deps.now().getTime();

    // Claiming happens before sending: a slow or overlapping run can never send twice (at-most-once, by design).
    // One row per device that has a reminder due, with the keys to send to.
    const { data: claims, error } = await db.rpc("claim_due_device_reminders", { p_now: deps.now().toISOString(), p_limit: CRON_CLAIM_LIMIT });
    if (error || !Array.isArray(claims)) throw new Error("claim_failed");
    const summary: CronSummary = { claimed: claims.length, sent: 0, removed: 0, failed: 0 };
    if (claims.length === 0) return c.json(summary);

    const deliver = async (device: DeviceRow) => {
      if (deps.now().getTime() - started > CRON_SEND_BUDGET_MS) {
        summary.failed++;
        return;
      }
      const result = await send({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        payloadFor("checkin", deps.random));
      if (result.ok) {
        summary.sent++;
        await db.from("push_devices").update({ last_success_at: deps.now().toISOString(), failure_count: 0 }).eq("id", device.id);
      } else if (gone(result.status)) {
        summary.removed++;
        await db.from("push_devices").delete().eq("id", device.id);
      } else {
        summary.failed++;
        const failures = device.failure_count + 1;
        if (failures >= MAX_CONSECUTIVE_FAILURES) {
          summary.removed++;
          await db.from("push_devices").delete().eq("id", device.id);
        } else {
          await db.from("push_devices").update({ failure_count: failures }).eq("id", device.id);
        }
      }
    };

    const queue = [...(claims as DeviceRow[])];
    const worker = async () => {
      for (let device = queue.shift(); device; device = queue.shift()) await deliver(device);
    };
    await Promise.all(Array.from({ length: Math.min(SEND_CONCURRENCY, queue.length) }, worker));
    return c.json(summary);
  });

  return app;
}

function defaultDeps(): ApiDeps {
  const e = process.env;
  const supabase = e.SUPABASE_URL && e.SUPABASE_SECRET_KEY
    ? createClient(e.SUPABASE_URL, e.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  return {
    supabase,
    sendNotification: (sub, payload, options) => webpush.sendNotification(sub, payload, options as webpush.RequestOptions),
    now: () => new Date(),
    random: Math.random,
    fetchJwks: async () => {
      const res = await fetch(`${e.SUPABASE_URL}/auth/v1/.well-known/jwks.json`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error("jwks_fetch_failed");
      return (await res.json()) as Jwks;
    },
    env: {
      VAPID_PUBLIC_KEY: e.VAPID_PUBLIC_KEY ?? "",
      VAPID_PRIVATE_KEY: e.VAPID_PRIVATE_KEY ?? "",
      VAPID_SUBJECT: e.VAPID_SUBJECT ?? "",
      CRON_SECRET: e.CRON_SECRET ?? "",
    },
  };
}

let app: Hono | undefined;
export default { fetch: (req: Request) => (app ??= createApp(defaultDeps())).fetch(req) };
