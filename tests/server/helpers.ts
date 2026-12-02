import type { SupabaseClient } from "@supabase/supabase-js";
import { createApp, type ApiDeps } from "../../api/index.ts";

type Row = Record<string, unknown>;
type Filter = { op: "eq" | "is" | "in"; col: string; val: unknown };
type DbError = { code?: string; message: string };
type Result = { data: unknown; error: DbError | null; count?: number | null };

export const USER = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";
export const SESSION = "33333333-3333-4333-8333-333333333333";

const b64u = (n: number) => "A".repeat(n);
export const P256DH = b64u(87);
export const AUTH = b64u(22);
export const FCM = "https://fcm.googleapis.com/fcm/send/abc123";
export const goodSub = (endpoint = FCM) => ({ subscription: { endpoint, keys: { p256dh: P256DH, auth: AUTH } } });

/** In-memory stand-in for the slice of supabase-js the API uses. */
export class FakeSupabase {
  tables: Record<string, Row[]> = { user_settings: [], push_subscriptions: [] };
  tokens = new Map<string, { sub?: string; role?: string; session_id?: string }>();
  rpcs: Record<string, (args: Row) => Result> = {};
  rpcCalls: { fn: string; args: Row }[] = [];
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
    const handler = this.rpcs[fn];
    const result: Result = handler ? handler(args) : { data: null, error: null };
    return Promise.resolve(result);
  }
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
      out = rows.filter((r) => this.matches(r));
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
  const state = { clock: new Date("2026-12-02T10:00:00.000Z"), pushError: null as null | ((endpoint: string) => unknown) };
  const sendNotification: ApiDeps["sendNotification"] = async (sub, payload, options) => {
    sent.push({ endpoint: sub.endpoint, payload, options: options as Record<string, unknown> });
    const failure = state.pushError?.(sub.endpoint);
    if (failure) throw failure;
    return { statusCode: 201 };
  };
  const app = createApp({
    supabase: db.asClient(),
    sendNotification,
    now: () => state.clock,
    random: () => 0,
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
  return { app, db, sent, state, call };
}
