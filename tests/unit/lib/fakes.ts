// Test doubles for src/lib: an in-memory server that follows the SQL rules of ARCHITECTURE.md §1.6/§2.4
// (LWW on client_updated_at, delete wins, client clock clamped to now()+5 min), and a Supabase client on top of it.
import { vi } from "vitest";
import type { PullAfter, RemoteEntry, RemoteSettings, SyncTransport } from "../../../src/lib/sync";

export type ServerRow = RemoteEntry & { updated_at: string };
export type Failure = { status?: number; code?: string; message?: string } | null;

const iso = (ms: number) => new Date(ms).toISOString();

export function blankTombstone(id: string, clientAt: string, deletedAt: string): RemoteEntry {
  return { id, ts: null, mood: null, energy: null, emotions: [], tags: [], note: "", client_updated_at: clientAt, deleted_at: deletedAt };
}

export function createFakeServer(now: () => number = Date.now) {
  const rows = new Map<string, ServerRow>();
  let clock = Date.UTC(2026, 11, 1); // logical commit clock; updated_at only ever grows
  const commit = () => { const t = iso(clock); clock += 1000; return t; };
  const state = {
    pushes: [] as RemoteEntry[][],
    pulls: [] as { after: PullAfter | null; limit: number }[],
    settingsPushes: [] as RemoteSettings[],
    settings: null as RemoteSettings | null,
    consent: true,
    failure: null as Failure,
    silent: false as boolean | "deaf",
    afterPush: null as null | (() => Promise<void> | void),
    beforePullPage: null as null | ((page: number) => void),
    consents: [] as { id: number; consent_version: number; notice_version: string; locale: string; granted_at: string; withdrawn_at: string | null }[],
    pushDevices: [] as { id: string; created_at: string; last_success_at: string | null }[],
  };
  const fail = (): void => {
    if (!state.failure) return;
    const f = state.failure;
    throw Object.assign(new Error(f.message ?? "failure"), f);
  };

  function upsert(r: RemoteEntry) {
    const cua = Math.min(Date.parse(r.client_updated_at), now() + 5 * 60_000);
    const e = rows.get(r.id);
    const next: ServerRow = r.deleted_at !== null
      ? { ...blankTombstone(r.id, iso(cua), r.deleted_at), updated_at: commit() }
      : { ...r, client_updated_at: iso(cua), updated_at: commit() };
    if (!e || (e.deleted_at === null && cua > Date.parse(e.client_updated_at))) rows.set(r.id, next);
  }

  const transport: SyncTransport = {
    async pushEntries(batch) {
      state.pushes.push(batch);
      fail();
      if (batch.length > 200) throw Object.assign(new Error("batch_too_large"), { code: "22023", status: 400 });
      if (!state.consent) throw Object.assign(new Error("consent_required"), { code: "42501", status: 403 });
      for (const r of batch) upsert(r);
      await state.afterPush?.();
      return batch.map((r) => structuredClone(rows.get(r.id)!));
    },
    async pullEntries(after, limit) {
      state.pulls.push({ after, limit });
      fail();
      state.beforePullPage?.(state.pulls.length);
      return [...rows.values()]
        .filter((r) => after === null || r.updated_at > after.updatedAt || (after.id !== null && r.updated_at === after.updatedAt && r.id > after.id))
        .sort((a, b) => (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : a.id < b.id ? -1 : 1))
        .slice(0, limit)
        .map((r) => structuredClone(r));
    },
    async pushSettings(s) {
      state.settingsPushes.push(s);
      fail();
      if (state.settings && Date.parse(state.settings.client_updated_at) >= Date.parse(s.client_updated_at)) return;
      state.settings = { ...s, updated_at: commit() };
    },
    async pullSettings() {
      fail();
      return state.settings ? structuredClone(state.settings) : null;
    },
  };

  return {
    transport, state, rows,
    /** A write made by another device. */
    edit(id: string, patch: Partial<RemoteEntry>, clientAt: number) {
      const cur = rows.get(id);
      upsert({ ...(cur ?? { id, ts: iso(Date.UTC(2026, 10, 20)), mood: 3, energy: null, emotions: [], tags: [], note: "", client_updated_at: iso(clientAt), deleted_at: null }), ...patch, id, client_updated_at: iso(clientAt) });
    },
    /** Inserts a row with an explicit updated_at (to model a commit that landed late). */
    put(r: RemoteEntry, updatedAt: string) { rows.set(r.id, { ...r, updated_at: updatedAt }); },
    advance(ms: number) { clock += ms; },
    seedSettings(s: Omit<RemoteSettings, "updated_at">) { state.settings = { ...s, updated_at: commit() }; },
    live: () => [...rows.values()].filter((r) => r.deleted_at === null),
  };
}
export type FakeServer = ReturnType<typeof createFakeServer>;

export const remote = (over: Partial<RemoteEntry> & { id: string }): RemoteEntry => ({
  ts: iso(Date.UTC(2026, 10, 20, 3)), mood: 4, energy: 2, emotions: ["calm"], tags: ["work"], note: "", client_updated_at: iso(Date.UTC(2026, 10, 20, 3)), deleted_at: null, ...over,
});

// ---------------------------------------------------------------- Supabase client

type FakeUser = { id: string; email: string; user_metadata?: Record<string, unknown> };
type Listener = (event: string, session: unknown) => void;

export function createFakeSupabase(server: FakeServer) {
  const calls = { rest: [] as string[], rpc: [] as { fn: string; args: unknown }[] };
  let user: FakeUser | null = null;
  const listeners = new Set<Listener>();
  const sessionOf = () => (user ? { access_token: `jwt-${user.id}`, user } : null);
  const emit = (event: string) => { for (const l of [...listeners]) l(event, sessionOf()); };
  const httpFail = () => {
    const f = server.state.failure;
    return f ? { data: null, error: { message: f.message ?? "failure", code: f.code ?? "", details: "", hint: "" }, status: f.status ?? 500 } : null;
  };
  const ok = <T>(data: T) => ({ data, error: null, status: 200 });

  class Query implements PromiseLike<unknown> {
    private op: "select" | "update" = "select";
    private filters: { col: string; op: "gt" | "lt" | "is"; val: string | null }[] = [];
    private keyset: PullAfter | null = null;
    private ascending = true;
    private window: [number, number] | null = null;
    private lim = 1000;
    private patch: Record<string, unknown> = {};
    private single = false;
    constructor(private table: string) {}
    private cols: string[] | null = null;
    select(cols?: string) { this.cols = cols ? cols.split(",") : null; return this; }
    update(patch: Record<string, unknown>) { this.op = "update"; this.patch = patch; return this; }
    gt(col: string, val: string) { this.filters.push({ col, op: "gt", val }); return this; }
    lt(col: string, val: string) { this.filters.push({ col, op: "lt", val }); return this; }
    is(col: string, val: null) { this.filters.push({ col, op: "is", val }); return this; }
    or(expr: string) {
      // PostgREST needs values with reserved characters (: . +) in double quotes; the fake refuses anything else.
      const m = /^updated_at\.gt\."([^"]+)",and\(updated_at\.eq\."([^"]+)",id\.gt\."([^"]+)"\)$/.exec(expr);
      if (!m || m[1] !== m[2]) throw new Error(`fake: unsupported or() ${expr}`);
      this.keyset = { updatedAt: m[1], id: m[3] };
      return this;
    }
    order(_col?: string, opts?: { ascending?: boolean }) { this.ascending = opts?.ascending ?? true; return this; }
    limit(n: number) { this.lim = n; return this; }
    range(from: number, to: number) { this.window = [from, to]; return this; }
    maybeSingle() { this.single = true; return this; }
    private signal: AbortSignal | null = null;
    abortSignal(signal: AbortSignal) { this.signal = signal; return this; }
    then<R1 = unknown, R2 = never>(res?: ((v: unknown) => R1 | PromiseLike<R1>) | null, rej?: ((e: unknown) => R2 | PromiseLike<R2>) | null) {
      return this.run().then(res, rej);
    }
    private async run(): Promise<unknown> {
      calls.rest.push(`${this.op}:${this.table}`);
      if (server.state.silent) {
        // A network that accepts the request and never answers; only an abort ends it.
        await new Promise<never>((_resolve, reject) => {
          if (server.state.silent === "deaf") return; // does not even notice an abort
          const abort = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          if (this.signal?.aborted) abort(); else this.signal?.addEventListener("abort", abort, { once: true });
        });
      }
      const failed = httpFail();
      if (failed) return failed;
      if (this.table === "entries") {
        const gt = (this.filters.find((f) => f.col === "updated_at" && f.op === "gt")?.val as string | undefined) ?? null;
        const after: PullAfter | null = this.keyset ?? (gt === null ? null : { updatedAt: gt, id: null });
        try {
          const liveOnly = this.filters.some((f) => f.col === "deleted_at" && f.op === "is"); // like PostgREST: `deleted_at is null`
          const keep = <T extends { deleted_at: string | null }>(rows: T[]) => (liveOnly ? rows.filter((r) => r.deleted_at === null) : rows);
          if (this.window) {
            const all = keep(await server.transport.pullEntries(after, Infinity));
            return ok(all.slice(this.window[0], this.window[1] + 1));
          }
          return ok(keep(await server.transport.pullEntries(after, this.lim)));
        } catch (e) { return { data: null, error: e, status: (e as { status?: number }).status ?? 500 }; }
      }
      if (this.table === "user_settings") {
        if (this.op === "update") {
          const lt = this.filters.find((f) => f.col === "client_updated_at" && f.op === "lt")?.val as string | undefined;
          const cur = server.state.settings;
          if (cur && lt && Date.parse(cur.client_updated_at) < Date.parse(lt)) server.state.settings = { ...cur, ...(this.patch as object) } as typeof cur;
          return ok(null);
        }
        const s = server.state.settings;
        // Like PostgREST: only the columns that were asked for come back.
        const shaped = s && this.cols ? Object.fromEntries(this.cols.map((c) => [c, (s as Record<string, unknown>)[c]])) : s;
        return ok(this.single ? shaped : shaped ? [shaped] : []);
      }
      if (this.table === "consents") {
        let list = [...server.state.consents];
        if (this.filters.some((f) => f.col === "withdrawn_at" && f.op === "is")) list = list.filter((c) => c.withdrawn_at === null);
        list.sort((a, b) => (this.ascending ? a.id - b.id : b.id - a.id));
        return ok(list.slice(0, this.lim));
      }
      if (this.table === "push_subscriptions") return ok(server.state.pushDevices);
      return ok(null);
    }
  }

  const client = {
    from: (table: string) => new Query(table),
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.rest.push(`rpc:${fn}`);
      calls.rpc.push({ fn, args });
      const failed = httpFail();
      if (failed) return failed;
      if (fn === "sync_entries") {
        try { return ok(await server.transport.pushEntries(args.p_rows as RemoteEntry[])); } catch (e) { return { data: null, error: e, status: (e as { status?: number }).status ?? 500 }; }
      }
      if (fn === "give_consent") {
        server.state.consent = true;
        server.state.consents.forEach((c) => { c.withdrawn_at ??= new Date().toISOString(); });
        server.state.consents.push({ id: server.state.consents.length + 1, consent_version: args.p_consent_version as number, notice_version: args.p_notice_version as string, locale: args.p_locale as string, granted_at: new Date().toISOString(), withdrawn_at: null });
        const s = args.p_settings as Omit<RemoteSettings, "updated_at">;
        // As in supabase/migrations (t05): an existing settings row is replaced only by a stamp that is not older.
        const stored = server.state.settings;
        if (!stored || Date.parse(stored.client_updated_at) <= Date.parse(s.client_updated_at)) server.state.settings = { ...s, updated_at: new Date().toISOString() };
        return ok(null);
      }
      if (fn === "forget_my_data") {
        server.state.consent = false;
        server.state.consents.forEach((c) => { c.withdrawn_at ??= new Date().toISOString(); });
        server.state.settings = null;
        server.rows.clear();
        return ok(null);
      }
      return ok(null);
    }),
    auth: {
      getSession: vi.fn(async () => ({ data: { session: sessionOf() }, error: null })),
      onAuthStateChange: vi.fn((cb: Listener) => { listeners.add(cb); return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } }; }),
      signInWithOtp: vi.fn(async (_args: unknown) => (server.state.failure ? { data: {}, error: { ...server.state.failure, message: server.state.failure.message ?? "failure" } } : { data: {}, error: null })),
      verifyOtp: vi.fn(async (args: { email?: string; token?: string; token_hash?: string; type: string }) => {
        const f = server.state.failure;
        if (f) return { data: { session: null, user: null }, error: { ...f, message: f.message ?? "failure" } };
        if (!user) user = { id: "user-1", email: args.email ?? "link@example.com" };
        emit("SIGNED_IN");
        return { data: { session: sessionOf(), user }, error: null };
      }),
      setSession: vi.fn(async (_args: { access_token: string; refresh_token: string }) => {
        const f = server.state.failure;
        if (f) return { data: { session: null, user: null }, error: { ...f, message: f.message ?? "failure" } };
        if (!user) user = { id: "user-1", email: "link@example.com" };
        emit("SIGNED_IN");
        return { data: { session: sessionOf(), user }, error: null };
      }),
      updateUser: vi.fn(async (_attrs: unknown) => (server.state.failure ? { data: { user: null }, error: { ...server.state.failure, message: "failure" } } : { data: { user }, error: null })),
      refreshSession: vi.fn(async () => ({ data: { session: sessionOf() }, error: null })),
      signOut: vi.fn(async (_opts?: unknown) => { user = null; emit("SIGNED_OUT"); return { error: null }; }),
    },
  };

  return {
    client, calls,
    signIn(u: FakeUser = { id: "user-1", email: "me@example.com" }) { user = u; emit("SIGNED_IN"); },
    setUserQuietly(u: FakeUser | null) { user = u; },
    emit,
    /** REST calls that touch the entries table (select or rpc), the ones PR-01/03/06/07 forbid without consent. */
    entriesRequests: () => calls.rest.filter((c) => c === "select:entries" || c === "rpc:sync_entries"),
  };
}
export type FakeSupabase = ReturnType<typeof createFakeSupabase>;

/**
 * Modules register window listeners when they start. A test that re-imports them (vi.resetModules) would otherwise
 * leave the previous instance listening and reacting to the next test's events. Call the returned function after each test.
 */
export function trackWindowListeners(): () => void {
  const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
  const real = window.addEventListener.bind(window);
  const spy = vi.spyOn(window, "addEventListener").mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
    added.push([type, fn, opts]);
    real(type, fn, opts);
  });
  return () => {
    spy.mockRestore();
    for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  };
}
