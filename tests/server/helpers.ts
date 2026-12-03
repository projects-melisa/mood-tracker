import type { SupabaseClient } from "@supabase/supabase-js";
import { createApp, type ApiDeps, type PasswordDeps } from "../../api/index.ts";

type Row = Record<string, unknown>;
type Filter = { op: "eq" | "is" | "in"; col: string; val: unknown };
type DbError = { code?: string; message: string };
type Result = { data: unknown; error: DbError | null; count?: number | null };

export const USER = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";
export const SESSION = "33333333-3333-4333-8333-333333333333";

const b64u = (n: number) => "A".repeat(n);
/** A real P-256 public key: the API refuses bytes that are not a point on the curve. */
export const P256DH = "BMDRneCIu1LBJOTmeQozOzRaK8EOktyxK0x6UKgBNLQM-9KJCc1SHEqUtLqtwQLFuW5DmQLHaCaSSdOyCMQEM6Q";
export const P256DH_OTHER = "BHM4rr4MgjRV3jREfyKtrJeruT_oxO4LllmYGLeNnUeWScFc8uWspliKgFV98ID7oZ4PnuhSCH0oMjKTPBpkGC8";
export const AUTH = b64u(22);
export const FCM = "https://fcm.googleapis.com/fcm/send/abc123";
export const goodSub = (endpoint = FCM) => ({ subscription: { endpoint, keys: { p256dh: P256DH, auth: AUTH } } });
/** A full device registration (D26): the subscription plus this device's reminder settings. */
export const goodDevice = (endpoint = FCM, extra: Record<string, unknown> = {}) =>
  ({ ...goodSub(endpoint), tz: "Asia/Jakarta", times: ["08:00", "20:00"], skipIfLogged: true, lastCheckin: null, ...extra });

/** In-memory stand-in for the slice of supabase-js the API uses. */
export class FakeSupabase {
  tables: Record<string, Row[]> = { user_settings: [], push_subscriptions: [], push_devices: [] };
  /** The project's device cap (private.push_device_cap()). */
  deviceCap = 20000;
  tokens = new Map<string, { sub?: string; role?: string; session_id?: string }>();
  /** Overrides for an rpc; anything not listed runs the built-in stand-in for the database function of that name. */
  rpcs: Record<string, (args: Row) => Result> = {};
  rpcCalls: { fn: string; args: Row }[] = [];
  /** Every select, so tests can check how many users one lookup names. */
  selects: { table: string; inValues: unknown[] | null }[] = [];
  /** The Data API cuts every response at max_rows (1000 on Supabase). */
  maxRows = 1000;
  /** Per-user time of the last test push: state that must outlive the subscription rows. */
  testState = new Map<string, number>();
  /** Errors to return for the next operation matching "<op>:<table>". */
  failures = new Map<string, DbError>();
  private seq = 0;

  signIn(token: string, claims: { sub?: string; role?: string; session_id?: string } = {}) {
    this.tokens.set(token, { sub: USER, role: "authenticated", session_id: SESSION, ...claims });
  }
  consent(user = USER) {
    this.tables.user_settings.push({ user_id: user });
  }
  addSub(row: Row) {
    const full = { id: `sub-${++this.seq}`, user_id: USER, failure_count: 0, last_test_at: null, last_success_at: null, p256dh: P256DH, auth: AUTH, ...row };
    this.tables.push_subscriptions.push(full);
    return full;
  }

  /** A registered device. `due: true` makes claim_due_device_reminders return it on the next run. */
  addDevice(row: Row) {
    const full = { id: `dev-${++this.seq}`, p256dh: P256DH, auth: AUTH, tz: "Asia/Jakarta", reminder_times: ["08:00"], skip_if_logged: true,
      last_checkin: null, failure_count: 0, last_test_at: null, last_success_at: null, ...row };
    this.tables.push_devices.push(full);
    return full;
  }

  auth = {
    getClaims: async (token: string) => {
      const claims = this.tokens.get(token);
      return claims ? { data: { claims }, error: null } : { data: null, error: { message: "invalid jwt" } };
    },
  };

  from(table: string) {
    return new Query(this, table);
  }
  rpc(fn: string, args: Row = {}) {
    this.rpcCalls.push({ fn, args });
    const failure = this.failures.get(`rpc:${fn}`);
    if (failure) {
      this.failures.delete(`rpc:${fn}`);
      return Promise.resolve<Result>({ data: null, error: failure });
    }
    const handler = this.rpcs[fn] ?? this.builtin[fn];
    const result: Result = handler ? handler(args) : { data: null, error: null };
    return Promise.resolve(result);
  }

  private consentActive(user: unknown) {
    return this.tables.user_settings.some((r) => r.user_id === user);
  }

  /** The same rules as the SQL functions in supabase/migrations/*0501*, over the in-memory tables. */
  private builtin: Record<string, (args: Row) => Result> = {
    consent_active: (a) => ({ data: this.consentActive(a.p_user), error: null }),
    register_push_subscription: (a) => {
      if (!this.consentActive(a.p_user)) return { data: null, error: { code: "42501", message: "consent_required" } };
      const subs = this.tables.push_subscriptions;
      const existing = subs.find((r) => r.endpoint === a.p_endpoint);
      if (existing && existing.user_id !== a.p_user && !(existing.p256dh === a.p_p256dh && existing.auth === a.p_auth)) {
        return { data: null, error: { code: "22023", message: "endpoint_not_allowed" } };
      }
      if (subs.filter((r) => r.user_id === a.p_user && r.endpoint !== a.p_endpoint).length >= 10) {
        return { data: null, error: { code: "P0001", message: "subscription_limit" } };
      }
      if (existing) {
        Object.assign(existing, { user_id: a.p_user, p256dh: a.p_p256dh, auth: a.p_auth, failure_count: 0 });
        return { data: existing.id, error: null };
      }
      const row = { id: this.nextId(), user_id: a.p_user, endpoint: a.p_endpoint, p256dh: a.p_p256dh, auth: a.p_auth, failure_count: 0 };
      subs.push(row);
      return { data: row.id, error: null };
    },
    // The same rules as supabase/migrations/*0600_device_push.sql.
    register_push_device: (a) => {
      const devices = this.tables.push_devices;
      let validTz = true;
      try { new Intl.DateTimeFormat("en", { timeZone: String(a.p_tz) }); } catch { validTz = false; }
      if (!validTz) return { data: { result: "bad_request" }, error: null };
      const existing = devices.find((r) => r.endpoint === a.p_endpoint);
      if (existing) {
        if (existing.auth !== a.p_auth || existing.p256dh !== a.p_p256dh) return { data: { result: "forbidden" }, error: null };
        Object.assign(existing, { tz: a.p_tz, reminder_times: a.p_times, skip_if_logged: a.p_skip, last_checkin: a.p_skip ? a.p_last_checkin : null });
        return { data: { result: "ok", id: existing.id, created: false }, error: null };
      }
      if (devices.length >= this.deviceCap) return { data: { result: "subscription_limit" }, error: null };
      const row = this.addDevice({ endpoint: a.p_endpoint, p256dh: a.p_p256dh, auth: a.p_auth, tz: a.p_tz, reminder_times: a.p_times,
        skip_if_logged: a.p_skip, last_checkin: a.p_skip ? a.p_last_checkin : null });
      return { data: { result: "ok", id: row.id, created: true }, error: null };
    },
    claim_push_device_test: (a) => {
      const row = this.tables.push_devices.find((r) => r.endpoint === a.p_endpoint && r.auth === a.p_auth);
      if (!row) return { data: { result: "not_found" }, error: null };
      const now = Date.parse(String(a.p_now));
      if (row.last_test_at && now - Date.parse(String(row.last_test_at)) < 60_000) return { data: { result: "rate_limited" }, error: null };
      row.last_test_at = String(a.p_now);
      return { data: { result: "ok", id: row.id, endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth }, error: null };
    },
    claim_due_device_reminders: () => {
      const due = this.tables.push_devices.filter((r) => r.due);
      for (const r of due) r.due = false;
      return { data: due.map((r) => ({ id: r.id, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, failure_count: r.failure_count })), error: null };
    },
    claim_push_test: (a) => {
      if (!this.consentActive(a.p_user)) return { data: { result: "consent_required" }, error: null };
      const row = this.tables.push_subscriptions.find((r) => r.user_id === a.p_user && r.endpoint === a.p_endpoint);
      if (!row) return { data: { result: "not_found" }, error: null };
      const now = Date.parse(String(a.p_now));
      const last = this.testState.get(String(a.p_user));
      if (last !== undefined && now - last < 60_000) return { data: { result: "rate_limited" }, error: null };
      this.testState.set(String(a.p_user), now);
      const settings = this.tables.user_settings.find((r) => r.user_id === a.p_user);
      return { data: { result: "ok", id: row.id, endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth, lang: (settings?.lang as string | undefined) ?? "en" }, error: null };
    },
    // The same rules as supabase/migrations/*0700_password_accounts.sql.
    password_account_create: (a) => {
      const email = String(a.p_email).toLowerCase();
      if (this.passwordAccounts.some((r) => r.email === email || r.user_id === a.p_user)) return { data: "email_taken", error: null };
      this.passwordAccounts.push({ user_id: String(a.p_user), email, auth_email: String(a.p_auth_email), password_hash: String(a.p_hash) });
      return { data: "ok", error: null };
    },
    password_account_get: (a) => ({
      data: this.passwordAccounts.filter((r) => r.email === String(a.p_email).toLowerCase())
        .map(({ user_id, auth_email, password_hash }) => ({ user_id, auth_email, password_hash })),
      error: null,
    }),
    password_account_of: (a) => ({
      data: this.passwordAccounts.filter((r) => r.user_id === a.p_user).map(({ email, auth_email, password_hash }) => ({ email, auth_email, password_hash })),
      error: null,
    }),
    password_account_set_hash: (a) => {
      const row = this.passwordAccounts.find((r) => r.user_id === a.p_user);
      if (row) row.password_hash = String(a.p_hash);
      return { data: Boolean(row), error: null };
    },
    login_attempt_allowed: (a) => {
      const now = Date.parse(String(a.p_now));
      const keys = a.p_keys as string[], limits = a.p_limits as number[];
      return { data: keys.every((k, i) => { const t = this.throttle.get(k); return !t || now - t.start >= 15 * 60_000 || t.failures < limits[i]; }), error: null };
    },
    login_attempt_failed: (a) => {
      const now = Date.parse(String(a.p_now));
      for (const k of a.p_keys as string[]) {
        const t = this.throttle.get(k);
        this.throttle.set(k, t && now - t.start < 15 * 60_000 ? { failures: t.failures + 1, start: t.start } : { failures: 1, start: now });
      }
      return { data: null, error: null };
    },
    login_attempt_clear: (a) => { this.throttle.delete(String(a.p_key)); return { data: null, error: null }; },
  };
  /** private.password_accounts and private.login_throttle. */
  passwordAccounts: { user_id: string; email: string; auth_email: string; password_hash: string }[] = [];
  throttle = new Map<string, { failures: number; start: number }>();
  nextId() {
    return `sub-${++this.seq}`;
  }
  asClient() {
    return this as unknown as SupabaseClient;
  }
}

class Query implements PromiseLike<Result> {
  private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private filters: Filter[] = [];
  private payload: Row = {};
  private onConflict = "id";
  private returning = false;
  private head = false;
  private one: "single" | "maybe" | null = null;
  constructor(private db: FakeSupabase, private table: string) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op === "select") this.head = !!opts?.head;
    else this.returning = true;
    return this;
  }
  insert(row: Row) { this.op = "insert"; this.payload = row; return this; }
  upsert(row: Row, opts?: { onConflict?: string }) { this.op = "upsert"; this.payload = row; this.onConflict = opts?.onConflict ?? "id"; return this; }
  update(patch: Row) { this.op = "update"; this.payload = patch; return this; }
  delete() { this.op = "delete"; return this; }
  eq(col: string, val: unknown) { this.filters.push({ op: "eq", col, val }); return this; }
  is(col: string, val: unknown) { this.filters.push({ op: "is", col, val }); return this; }
  in(col: string, val: unknown[]) { this.filters.push({ op: "in", col, val }); return this; }
  maybeSingle() { this.one = "maybe"; return this; }
  single() { this.one = "single"; return this; }

  private matches(row: Row) {
    return this.filters.every((f) => {
      if (f.op === "in") return (f.val as unknown[]).includes(row[f.col]);
      if (f.op === "is") return (row[f.col] ?? null) === f.val;
      return row[f.col] === f.val;
    });
  }

  private run(): Result {
    const failure = this.db.failures.get(`${this.op}:${this.table}`);
    if (failure) {
      this.db.failures.delete(`${this.op}:${this.table}`);
      return { data: null, error: failure, count: null };
    }
    const rows = (this.db.tables[this.table] ??= []);
    let out: Row[] = [];
    if (this.op === "select") {
      this.db.selects.push({ table: this.table, inValues: (this.filters.find((f) => f.op === "in")?.val as unknown[] | undefined) ?? null });
      out = rows.filter((r) => this.matches(r)).slice(0, this.db.maxRows);
    } else if (this.op === "insert") {
      const row = { id: this.db.nextId(), ...this.payload };
      rows.push(row);
      out = [row];
    } else if (this.op === "upsert") {
      const existing = rows.find((r) => r[this.onConflict] === this.payload[this.onConflict]);
      if (existing) Object.assign(existing, this.payload);
      const row = existing ?? { id: this.db.nextId(), failure_count: 0, ...this.payload };
      if (!existing) rows.push(row);
      out = [row];
    } else if (this.op === "update") {
      out = rows.filter((r) => this.matches(r));
      for (const r of out) Object.assign(r, this.payload);
    } else {
      out = rows.filter((r) => this.matches(r));
      this.db.tables[this.table] = rows.filter((r) => !out.includes(r));
    }
    if (this.head) return { data: null, error: null, count: out.length };
    if (this.one) return { data: out[0] ?? null, error: this.one === "single" && !out[0] ? { message: "no rows" } : null };
    if (this.op !== "select" && !this.returning) return { data: null, error: null };
    return { data: out, error: null };
  }

  then<R1 = Result, R2 = never>(ok?: (v: Result) => R1 | PromiseLike<R1>, bad?: (e: unknown) => R2 | PromiseLike<R2>) {
    return Promise.resolve().then(() => this.run()).then(ok, bad);
  }
}

export type TestEnv = ApiDeps["env"];
export const ENV: TestEnv = {
  VAPID_PUBLIC_KEY: "BPublicKeyForTests",
  VAPID_PRIVATE_KEY: "private-key-for-tests",
  VAPID_SUBJECT: "mailto:privacy@example.invalid",
  CRON_SECRET: "cron-secret-for-tests-0123456789abcdef",
};

export type SentCall = { endpoint: string; payload: string; options: Record<string, unknown> };

export function setup(overrides: Partial<ApiDeps> = {}) {
  const db = new FakeSupabase();
  const sent: SentCall[] = [];
  const state = {
    clock: new Date("2026-12-02T10:00:00.000Z"),
    pushError: null as null | ((endpoint: string) => unknown),
    /** Key ids the project publishes in its JWKS, and how many times the API fetched them. */
    jwksKids: ["real"],
    jwksFetches: 0,
  };
  const sendNotification: ApiDeps["sendNotification"] = async (sub, payload, options) => {
    sent.push({ endpoint: sub.endpoint, payload, options: options as Record<string, unknown> });
    const failure = state.pushError?.(sub.endpoint);
    if (failure) throw failure;
    return { statusCode: 201 };
  };
  /** Supabase Auth's side of password accounts: users by placeholder address, sessions issued, sessions ended. */
  const auth = {
    users: new Map<string, { id: string; loginEmail: string }>(),
    sessions: [] as string[],
    signedOutOthers: [] as string[],
    failCreate: false,
    failSession: false,
  };
  let userSeq = 0;
  const passwords: PasswordDeps = {
    createUser: async (authEmail, loginEmail) => {
      if (auth.failCreate) return null;
      const id = `aaaaaaaa-0000-4000-8000-${String(++userSeq).padStart(12, "0")}`;
      auth.users.set(authEmail, { id, loginEmail });
      return id;
    },
    deleteUser: async (id) => {
      for (const [k, u] of auth.users) if (u.id === id) auth.users.delete(k);
    },
    session: async (authEmail) => {
      if (auth.failSession || !auth.users.has(authEmail)) return null;
      auth.sessions.push(authEmail);
      return { access_token: `access-for-${authEmail}`, refresh_token: `refresh-${auth.sessions.length}` };
    },
    signOutOthers: async (jwt) => { auth.signedOutOthers.push(jwt); },
  };
  const app = createApp({
    supabase: db.asClient(),
    passwords,
    scryptN: 16,
    sendNotification,
    now: () => state.clock,
    random: () => 0,
    fetchJwks: async () => {
      state.jwksFetches++;
      return { keys: state.jwksKids.map((kid) => ({ kid, kty: "EC", alg: "ES256" })) } as unknown as Awaited<ReturnType<ApiDeps["fetchJwks"]>>;
    },
    env: ENV,
    ...overrides,
  });
  const call = (method: string, path: string, init: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.token) headers.Authorization = `Bearer ${init.token}`;
    const body = init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body);
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return app.request(path, { method, headers, body });
  };
  return { app, db, sent, state, call, auth };
}
