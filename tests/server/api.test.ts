import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountDeleteRequest, ApiError, CronSummary, OkResponse, PushKeyResponse, PushPayload, SubscribeResponse } from "../../shared/api-contract.ts";
import { CRON_CLAIM_LIMIT, CRON_LOOKUP_BATCH, CRON_SEND_BUDGET_MS } from "../../api/index.ts";
import { ENV, FCM, OTHER, SESSION, USER, goodSub, setup } from "./helpers.ts";

const code = async (res: Response) => ((await res.json()) as ApiError).error.code;

afterEach(() => vi.restoreAllMocks());

describe("routing and plumbing", () => {
  it("GET /api/health answers ok and exposes nothing else", async () => {
    const { call } = setup();
    const res = await call("GET", "/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true } satisfies OkResponse);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("serves the original path when Vercel rewrites to /api?__path=", async () => {
    const { call } = setup();
    const res = await call("GET", "/api?__path=health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("serves the original path when Vercel keeps it and appends __path", async () => {
    const { call } = setup();
    const res = await call("GET", "/api/health?__path=health");
    expect(res.status).toBe(200);
  });

  it("answers unknown routes with a not_found error body", async () => {
    const { call } = setup();
    const res = await call("GET", "/api/nope");
    expect(res.status).toBe(404);
    expect(await code(res)).toBe("not_found");
  });

  it("turns an unexpected failure into a stack-free 500", async () => {
    const { call, db } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.signIn("t");
    db.failures.set("delete:push_subscriptions", { message: "boom secret-detail" });
    const res = await call("POST", "/api/push/unsubscribe", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "internal" } });
    expect(text).not.toContain("secret-detail");
  });

  it("sets no CORS headers", async () => {
    const { call } = setup();
    const res = await call("GET", "/api/health", { headers: { Origin: "https://evil.example" } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("GET /api/push/key", () => {
  it("returns the public VAPID key with a one hour public cache", async () => {
    const { call } = setup();
    const res = await call("GET", "/api/push/key");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ publicKey: ENV.VAPID_PUBLIC_KEY } satisfies PushKeyResponse);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");
  });

  it("fails with server_misconfigured when no key is configured", async () => {
    const { call } = setup({ env: { ...ENV, VAPID_PUBLIC_KEY: "" } });
    const res = await call("GET", "/api/push/key");
    expect(res.status).toBe(500);
    expect(await code(res)).toBe("server_misconfigured");
  });
});

describe("authentication", () => {
  const authed = [
    ["POST", "/api/push/subscribe"],
    ["POST", "/api/push/unsubscribe"],
    ["POST", "/api/push/test"],
    ["POST", "/api/account/delete"],
  ] as const;

  it.each(authed)("%s %s: 401 without a token", async (method, path) => {
    const { call } = setup();
    const res = await call(method, path, { body: {} });
    expect(res.status).toBe(401);
    expect(await code(res)).toBe("unauthorized");
  });

  it.each(authed)("%s %s: 401 with an invalid token", async (method, path) => {
    const { call } = setup();
    const res = await call(method, path, { token: "forged", body: {} });
    expect(res.status).toBe(401);
  });

  it.each(authed)("%s %s: 401 with a non-bearer scheme", async (method, path) => {
    const { call, db } = setup();
    db.signIn("good");
    const res = await call(method, path, { headers: { Authorization: "Basic good" }, body: {} });
    expect(res.status).toBe(401);
  });

  it("rejects a valid JWT whose role is not authenticated (e.g. the anon key)", async () => {
    const { call, db } = setup();
    db.signIn("anon", { role: "anon", sub: undefined });
    const res = await call("POST", "/api/push/unsubscribe", { token: "anon", body: { endpoint: FCM } });
    expect(res.status).toBe(401);
  });

  it("rejects an authenticated JWT with no subject", async () => {
    const { call, db } = setup();
    db.signIn("nosub", { sub: undefined });
    const res = await call("POST", "/api/push/unsubscribe", { token: "nosub", body: { endpoint: FCM } });
    expect(res.status).toBe(401);
  });

  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jwt = (header: Record<string, unknown>) => `${b64(header)}.${b64({ sub: USER })}.c2ln`;

  it("401, not 500, when verification throws (appsec F8)", async () => {
    const { call, db } = setup();
    db.auth.getClaims = async () => { throw new Error("importKey failed"); };
    const res = await call("POST", "/api/push/unsubscribe", { token: jwt({ alg: "ES256", kid: "real" }), body: { endpoint: FCM } });
    expect(res.status).toBe(401);
    expect(await code(res)).toBe("unauthorized");
  });

  it("401 for an unsupported algorithm, without asking Supabase to verify it", async () => {
    const { call, db } = setup();
    let verified = 0;
    db.auth.getClaims = async () => { verified++; return { data: null, error: { message: "x" } }; };
    for (const alg of ["none", "HS256", "RS512", 5, undefined]) {
      const res = await call("POST", "/api/push/unsubscribe", { token: jwt({ alg, kid: "k" }), body: { endpoint: FCM } });
      expect(res.status, String(alg)).toBe(401);
    }
    expect(verified).toBe(0);
  });

  describe("JWKS cache instead of a request budget (t08 F1, appsec N1)", () => {
    const post = (call: ReturnType<typeof setup>["call"], token: string) => call("POST", "/api/push/unsubscribe", { token, body: { endpoint: FCM } });

    it("a cold instance flooded with random key ids still accepts a real token", async () => {
      const { call, db } = setup();
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      for (let i = 0; i < 50; i++) expect((await post(call, jwt({ alg: "ES256", kid: `random-${i}` }))).status).toBe(401);
      expect((await post(call, good)).status).toBe(200);
      expect((await post(call, good)).status).toBe(200);
    });

    it("after a key rotation the new key id works as soon as the JWKS is refreshed, flood or not", async () => {
      const { call, db, state } = setup();
      const old = jwt({ alg: "ES256", kid: "real" });
      const fresh = jwt({ alg: "ES256", kid: "rotated" });
      db.signIn(old);
      db.signIn(fresh);
      expect((await post(call, old)).status).toBe(200);
      state.jwksKids = ["real", "rotated"];
      for (let i = 0; i < 20; i++) await post(call, jwt({ alg: "ES256", kid: `random-${i}` }));
      state.clock = new Date(state.clock.getTime() + 61_000);
      expect((await post(call, fresh)).status).toBe(200);
      expect((await post(call, old)).status).toBe(200);
    });

    it("fetches the JWKS at most once a minute, and only for an unknown key id", async () => {
      const { call, db, state } = setup();
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      for (let i = 0; i < 50; i++) await post(call, jwt({ alg: "ES256", kid: `random-${i}` }));
      await post(call, good);
      expect(state.jwksFetches).toBe(1);
      state.clock = new Date(state.clock.getTime() + 30_000);
      for (let i = 0; i < 20; i++) await post(call, jwt({ alg: "ES256", kid: `again-${i}` }));
      expect(state.jwksFetches).toBe(1);
      state.clock = new Date(state.clock.getTime() + 31_000);
      await post(call, jwt({ alg: "ES256", kid: "later" }));
      expect(state.jwksFetches).toBe(2);
      for (let i = 0; i < 20; i++) await post(call, good);
      expect(state.jwksFetches).toBe(2);
    });

    it("never asks Supabase to verify a token whose key id is not in the JWKS (no getUser fallback)", async () => {
      const { call, db } = setup();
      let verified = 0;
      db.auth.getClaims = async () => { verified++; return { data: null, error: { message: "x" } }; };
      for (const token of [jwt({ alg: "ES256", kid: "ghost" }), jwt({ alg: "ES256" }), jwt({ alg: "ES256", kid: "" })]) {
        expect((await post(call, token)).status).toBe(401);
      }
      expect(verified).toBe(0);
    });

    it("hands the cached keys to getClaims, so verification fetches nothing itself", async () => {
      const { call, db } = setup();
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      let options: unknown;
      const verify = db.auth.getClaims;
      db.auth.getClaims = async (t: string, o?: unknown) => { options = o; return verify(t); };
      expect((await post(call, good)).status).toBe(200);
      expect((options as { jwks: { keys: { kid: string }[] } }).jwks.keys.map((k) => k.kid)).toEqual(["real"]);
    });

    it("refetches the JWKS after ten minutes, so a revoked key stops being trusted", async () => {
      const { call, db, state } = setup();
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      expect((await post(call, good)).status).toBe(200);
      state.jwksKids = ["other"];
      state.clock = new Date(state.clock.getTime() + 601_000);
      // R3-1: the request that finds the keys past the TTL is served from the cache and starts a refresh in the
      // background; the revoked key stops being trusted from the next request on.
      expect((await post(call, good)).status).toBe(200);
      await new Promise((r) => setTimeout(r, 0));
      expect((await post(call, good)).status).toBe(401);
    });

    // t08 R3-1 / PW2: a hanging Auth server must not stall signed-in users while their key is cached.
    it("serves a known kid at once between 10 and 20 minutes even when the refresh hangs, and starts only one fetch (PW2)", async () => {
      let calls = 0;
      const { call, db, state } = setup({
        fetchJwks: async () => {
          if (++calls === 1) return { keys: [{ kid: "real", kty: "EC", alg: "ES256" }] } as never;
          return new Promise(() => {}); // never answers
        },
      });
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      const t0 = state.clock.getTime();
      expect((await post(call, good)).status).toBe(200);
      const within = (ms: number, p: Promise<Response> | Response) => Promise.race([Promise.resolve(p), new Promise<"waited">((r) => setTimeout(() => r("waited"), ms))]);
      for (const sec of [660, 661, 700, 900]) {
        state.clock = new Date(t0 + sec * 1000);
        const res = await within(500, post(call, good));
        expect(res).not.toBe("waited");
        expect((res as Response).status).toBe(200);
      }
      expect(calls).toBe(2); // one background fetch, still running: nobody started a second
    });

    it("a failing background refresh is retried at most every 5 s, and the cache keeps serving (PW2, N1)", async () => {
      let calls = 0;
      const { call, db, state } = setup({
        fetchJwks: async () => {
          if (++calls === 1) return { keys: [{ kid: "real", kty: "EC", alg: "ES256" }] } as never;
          throw new Error("down");
        },
      });
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      const t0 = state.clock.getTime();
      expect((await post(call, good)).status).toBe(200);
      for (let sec = 660; sec < 680; sec++) {
        state.clock = new Date(t0 + sec * 1000);
        expect((await post(call, good)).status).toBe(200);
        await new Promise((r) => setTimeout(r, 0));
      }
      expect(calls).toBe(1 + 4); // 20 requests over 20 s: one fetch per 5 s
    });

    // t08 R2-1: a failed FIRST fetch must not lock everybody out for a minute, and must not look like a bad token.
    it("when the first JWKS fetch fails: 503 (not 401) meanwhile, a retry after 5 s, then 200", async () => {
      let calls = 0;
      const { call, db, state } = setup({
        fetchJwks: async () => {
          if (++calls === 1) throw new Error("auth server unreachable");
          return { keys: [{ kid: "real", kty: "EC", alg: "ES256" }] } as never;
        },
      });
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      const at = async (seconds: number) => {
        state.clock = new Date(Date.parse("2026-12-02T10:00:00.000Z") + seconds * 1000);
        return post(call, good);
      };
      const first = await at(0);
      expect(first.status).toBe(503);
      expect(await code(first)).toBe("internal");
      expect((await at(1)).status).toBe(503);
      expect((await at(4)).status).toBe(503);
      expect(calls).toBe(1);
      expect((await at(6)).status).toBe(200);
      expect(calls).toBe(2);
      expect((await at(7)).status).toBe(200);
    });

    it("keeps answering 503 while the JWKS endpoint stays down, retrying at most every 5 s", async () => {
      let calls = 0;
      const { call, state } = setup({ fetchJwks: async () => { calls++; throw new Error("down"); } });
      const token = jwt({ alg: "ES256", kid: "real" });
      for (let t = 0; t < 30; t++) {
        state.clock = new Date(Date.parse("2026-12-02T10:00:00.000Z") + t * 1000);
        expect((await post(call, token)).status).toBe(503);
      }
      expect(calls).toBe(6);
    });

    it("two simultaneous requests on a cold instance share one JWKS fetch (t08 N1)", async () => {
      let calls = 0;
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      const { call, db } = setup({
        fetchJwks: async () => {
          calls++;
          await gate;
          return { keys: [{ kid: "real", kty: "EC", alg: "ES256" }] } as never;
        },
      });
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      const both = Promise.all([post(call, good), post(call, good)]);
      await new Promise((r) => setTimeout(r, 20));
      release();
      const [a, b] = await both;
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(calls).toBe(1);
    });

    it("keeps serving from the cache when a refresh fails", async () => {
      let calls = 0;
      const { call, db, state } = setup({
        fetchJwks: async () => {
          if (++calls > 1) throw new Error("jwks endpoint down");
          return { keys: [{ kid: "real", kty: "EC", alg: "ES256" }] } as never;
        },
      });
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      expect((await post(call, good)).status).toBe(200);
      state.clock = new Date(state.clock.getTime() + 700_000);
      expect((await post(call, good)).status).toBe(200);
      expect(calls).toBe(2);
    });

    // appsec L1: a revoked key must not stay trusted for as long as the Auth server is unreachable.
    it("drops the cached keys after 2x TTL without a successful refresh: 503, then recovery", async () => {
      let calls = 0;
      let down = false;
      const { call, db, state } = setup({
        fetchJwks: async () => {
          calls++;
          if (down) throw new Error("jwks endpoint down");
          return { keys: [{ kid: "real", kty: "EC", alg: "ES256" }] } as never;
        },
      });
      const good = jwt({ alg: "ES256", kid: "real" });
      db.signIn(good);
      const t0 = state.clock.getTime();
      expect((await post(call, good)).status).toBe(200);
      down = true;
      for (const min of [11, 15, 19.9]) { // past the TTL but within 2x TTL: still served from the cache
        state.clock = new Date(t0 + min * 60_000);
        expect((await post(call, good)).status).toBe(200);
      }
      state.clock = new Date(t0 + 20.1 * 60_000);
      const dropped = await post(call, good);
      expect(dropped.status).toBe(503);
      expect(await code(dropped)).toBe("internal");
      down = false;
      state.clock = new Date(t0 + 20.2 * 60_000);
      expect((await post(call, good)).status).toBe(200);
      expect(calls).toBeGreaterThan(2);
    });
  });

  it("reports server_misconfigured when Supabase is not configured", async () => {
    const { call } = setup({ supabase: null });
    const res = await call("POST", "/api/push/unsubscribe", { token: "x", body: { endpoint: FCM } });
    expect(res.status).toBe(500);
    expect(await code(res)).toBe("server_misconfigured");
  });
});

describe("POST /api/push/subscribe", () => {
  it("403 consent_required without consent", async () => {
    const { call, db } = setup();
    db.signIn("t");
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    expect(res.status).toBe(403);
    expect(await code(res)).toBe("consent_required");
    expect(db.tables.push_subscriptions).toHaveLength(0);
  });

  it("stores the subscription for the caller and returns its id", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SubscribeResponse;
    expect(body.id).toBeTruthy();
    expect(db.tables.push_subscriptions).toHaveLength(1);
    expect(db.tables.push_subscriptions[0]).toMatchObject({ user_id: USER, endpoint: FCM });
  });

  it("is an upsert per endpoint: re-subscribing the same endpoint keeps one row", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    expect(db.tables.push_subscriptions).toHaveLength(1);
  });

  it("moves an endpoint registered by another user to the caller", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ user_id: OTHER, endpoint: FCM });
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    expect(res.status).toBe(200);
    expect(db.tables.push_subscriptions).toHaveLength(1);
    expect(db.tables.push_subscriptions[0].user_id).toBe(USER);
  });

  it("422 endpoint_not_allowed when the endpoint belongs to another user and the keys differ (appsec F5)", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ user_id: OTHER, endpoint: FCM, p256dh: "B".repeat(87), auth: "B".repeat(22) });
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    expect(res.status).toBe(422);
    expect(await code(res)).toBe("endpoint_not_allowed");
    expect(db.tables.push_subscriptions).toHaveLength(1);
    expect(db.tables.push_subscriptions[0]).toMatchObject({ user_id: OTHER, p256dh: "B".repeat(87) });
  });

  it("registers through one database operation and never writes the table itself (Codex #1)", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    const writes: string[] = [];
    const from = db.from.bind(db);
    db.from = (table: string) => {
      const q = from(table) as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const op of ["insert", "upsert", "update", "delete"]) {
        const original = q[op].bind(q);
        q[op] = (...a: unknown[]) => { writes.push(`${op}:${table}`); return original(...a); };
      }
      return q as unknown as ReturnType<typeof from>;
    };
    expect((await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() })).status).toBe(200);
    expect(writes).toEqual([]);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["consent_active", "register_push_subscription"]);
  });

  it("403 when consent is withdrawn after the first check: the database operation decides", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    db.rpcs.consent_active = () => {
      db.tables.user_settings = [];
      return { data: true, error: null };
    };
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    expect(res.status).toBe(403);
    expect(await code(res)).toBe("consent_required");
    expect(db.tables.push_subscriptions).toHaveLength(0);
  });

  it("409 subscription_limit when the database refuses the 11th subscription", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    db.failures.set("rpc:register_push_subscription", { code: "P0001", message: "subscription_limit" });
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    expect(res.status).toBe(409);
    expect(await code(res)).toBe("subscription_limit");
  });

  it("413 payload_too_large for a body over 4 KB, before any other check", async () => {
    const { call } = setup();
    const big = JSON.stringify({ subscription: { endpoint: FCM, keys: { p256dh: "A".repeat(87), auth: "A".repeat(22) } }, pad: "x".repeat(5000) });
    const res = await call("POST", "/api/push/subscribe", { body: big });
    expect(res.status).toBe(413);
    expect(await code(res)).toBe("payload_too_large");
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["a JSON array", []],
    ["no subscription", {}],
    ["a numeric endpoint", { subscription: { endpoint: 5, keys: goodSub().subscription.keys } }],
    ["no keys", { subscription: { endpoint: FCM } }],
    ["short p256dh", { subscription: { endpoint: FCM, keys: { p256dh: "AAAA", auth: "A".repeat(22) } } }],
    ["p256dh with illegal characters", { subscription: { endpoint: FCM, keys: { p256dh: "!".repeat(87), auth: "A".repeat(22) } } }],
    ["short auth", { subscription: { endpoint: FCM, keys: { p256dh: "A".repeat(87), auth: "A" } } }],
    ["an over-long endpoint", { subscription: { endpoint: "https://fcm.googleapis.com/" + "a".repeat(1100), keys: goodSub().subscription.keys } }],
  ])("400 bad_request for %s", async (_name, body) => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    const res = await call("POST", "/api/push/subscribe", { token: "t", body });
    expect(res.status).toBe(400);
    expect(await code(res)).toBe("bad_request");
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://fcm.googleapis.com.evil.com/fcm/send/abc",
    "https://evil.com/fcm.googleapis.com",
    "https://user@fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://xn--fcm-googleapis-1ib.com/x",
  ])("422 endpoint_not_allowed for %s", async (endpoint) => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub(endpoint) });
    expect(res.status).toBe(422);
    expect(await code(res)).toBe("endpoint_not_allowed");
    expect(db.tables.push_subscriptions).toHaveLength(0);
  });

  it("accepts an Apple endpoint", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub("https://web.push.apple.com/QAbc-_123") });
    expect(res.status).toBe(200);
  });

  it("ignores fields it does not know", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    const body = { ...goodSub(), user_id: OTHER, times: ["08:00"], tz: "Asia/Jakarta" };
    const res = await call("POST", "/api/push/subscribe", { token: "t", body });
    expect(res.status).toBe(200);
    expect(db.tables.push_subscriptions[0].user_id).toBe(USER);
    expect(db.tables.push_subscriptions[0]).not.toHaveProperty("times");
  });
});

describe("POST /api/push/unsubscribe", () => {
  it("deletes only the caller's row for that endpoint", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.addSub({ endpoint: FCM, user_id: USER });
    db.addSub({ endpoint: "https://updates.push.services.mozilla.com/x", user_id: USER });
    const res = await call("POST", "/api/push/unsubscribe", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(db.tables.push_subscriptions.map((r) => r.endpoint)).toEqual(["https://updates.push.services.mozilla.com/x"]);
  });

  it("does not delete another user's subscription (IDOR) yet still answers ok", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.addSub({ endpoint: FCM, user_id: OTHER });
    const res = await call("POST", "/api/push/unsubscribe", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(200);
    expect(db.tables.push_subscriptions).toHaveLength(1);
  });

  it("is idempotent for an unknown endpoint", async () => {
    const { call, db } = setup();
    db.signIn("t");
    const res = await call("POST", "/api/push/unsubscribe", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(200);
  });

  it("400 when endpoint is missing or not a string", async () => {
    const { call, db } = setup();
    db.signIn("t");
    expect((await call("POST", "/api/push/unsubscribe", { token: "t", body: {} })).status).toBe(400);
    expect((await call("POST", "/api/push/unsubscribe", { token: "t", body: { endpoint: 1 } })).status).toBe(400);
  });
});

describe("POST /api/push/test", () => {
  it("sends a test push to the caller's own subscription", async () => {
    const { call, db, sent } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    const res = await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].endpoint).toBe(FCM);
    expect(JSON.parse(sent[0].payload)).toMatchObject({ tag: "test", url: "/?checkin=1" });
  });

  it("404 not_found for an endpoint that belongs to someone else (IDOR), without sending", async () => {
    const { call, db, sent } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM, user_id: OTHER });
    const res = await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(404);
    expect(await code(res)).toBe("not_found");
    expect(sent).toHaveLength(0);
  });

  it("429 rate_limited when the last test was under 60 seconds ago", async () => {
    const { call, db, sent, state } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    db.testState.set(USER, state.clock.getTime() - 30_000);
    const res = await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(429);
    expect(await code(res)).toBe("rate_limited");
    expect(sent).toHaveLength(0);
  });

  it("allows a test again once 60 seconds have passed", async () => {
    const { call, db, state } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    db.testState.set(USER, state.clock.getTime() - 61_000);
    const res = await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(200);
  });

  it("rate-limits two back-to-back tests", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    expect((await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } })).status).toBe(200);
    expect((await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } })).status).toBe(429);
  });

  it("502 push_failed when the push service rejects, and removes a gone subscription", async () => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    state.pushError = () => Object.assign(new Error("gone"), { statusCode: 410 });
    const res = await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(502);
    expect(await code(res)).toBe("push_failed");
    expect(db.tables.push_subscriptions).toHaveLength(0);
  });

  it("502 push_failed keeps the subscription on other errors", async () => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    state.pushError = () => Object.assign(new Error("server error"), { statusCode: 500 });
    const res = await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(502);
    expect(db.tables.push_subscriptions).toHaveLength(1);
  });

  it("403 consent_required without active consent, and nothing is sent", async () => {
    const { call, db, sent } = setup();
    db.signIn("t");
    db.addSub({ endpoint: FCM });
    const res = await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(res.status).toBe(403);
    expect(await code(res)).toBe("consent_required");
    expect(sent).toHaveLength(0);
  });

  // The app is Indonesian only, so every push is too, whatever language an older version stored.
  it("writes the test push in Indonesian, even for an account that stored English", async () => {
    const { call, db, sent } = setup();
    db.signIn("t");
    db.tables.user_settings.push({ user_id: USER, lang: "en" });
    db.addSub({ endpoint: FCM });
    await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(JSON.parse(sent[0].payload).title).toBe("Lagi merasa apa?");
  });

  it("writes it in Indonesian when no language is stored", async () => {
    const { call, db, sent } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(JSON.parse(sent[0].payload).title).toBe("Lagi merasa apa?");
  });

  it("never sends to a stored endpoint outside the allowlist", async () => {
    const { call, db, sent } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: "https://169.254.169.254/latest" });
    const res = await call("POST", "/api/push/test", { token: "t", body: { endpoint: "https://169.254.169.254/latest" } });
    expect(res.status).toBe(404);
    expect(sent).toHaveLength(0);
  });

  it("uses a 10 s timeout, a 1 h TTL, and VAPID details from the environment", async () => {
    const { call, db, sent } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    expect(sent[0].options).toMatchObject({
      TTL: 3600, urgency: "normal", timeout: 10_000,
      vapidDetails: { subject: ENV.VAPID_SUBJECT, publicKey: ENV.VAPID_PUBLIC_KEY, privateKey: ENV.VAPID_PRIVATE_KEY },
    });
  });
});

describe("POST /api/account/delete", () => {
  const ok = () => ({ data: null, error: null });

  it("calls delete_account with the token's subject and session, then 200", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.rpcs.delete_account = ok;
    const body: AccountDeleteRequest = { confirm: "DELETE" };
    const res = await call("POST", "/api/account/delete", { token: "t", body });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(db.rpcCalls).toEqual([{ fn: "delete_account", args: { p_user: USER, p_session: SESSION } }]);
  });

  it("uses the subject from the token, never from the body", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.rpcs.delete_account = ok;
    await call("POST", "/api/account/delete", { token: "t", body: { confirm: "DELETE", user_id: OTHER, p_user: OTHER } });
    expect(db.rpcCalls[0].args.p_user).toBe(USER);
  });

  it("400 without the DELETE confirmation, and does not call the database", async () => {
    const { call, db } = setup();
    db.signIn("t");
    for (const body of [{}, { confirm: "delete" }, { confirm: true }, "nope"]) {
      const res = await call("POST", "/api/account/delete", { token: "t", body });
      expect(res.status).toBe(400);
    }
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("401 when the token carries no session id", async () => {
    const { call, db } = setup();
    db.signIn("t", { session_id: undefined });
    const res = await call("POST", "/api/account/delete", { token: "t", body: { confirm: "DELETE" } });
    expect(res.status).toBe(401);
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("401 when the session is unknown to the database (logged-out token)", async () => {
    const { call, db } = setup();
    db.signIn("t");
    db.rpcs.delete_account = () => ({ data: null, error: { code: "42501", message: "session_not_found" } });
    const res = await call("POST", "/api/account/delete", { token: "t", body: { confirm: "DELETE" } });
    expect(res.status).toBe(401);
    expect(await code(res)).toBe("unauthorized");
  });

  it("500 delete_incomplete on any other RPC error", async () => {
    const { call, db } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.signIn("t");
    db.rpcs.delete_account = () => ({ data: null, error: { code: "XX000", message: "boom" } });
    const res = await call("POST", "/api/account/delete", { token: "t", body: { confirm: "DELETE" } });
    expect(res.status).toBe(500);
    expect(await code(res)).toBe("delete_incomplete");
  });

  it("413 for a body over 1 KB", async () => {
    const { call, db } = setup();
    db.signIn("t");
    const res = await call("POST", "/api/account/delete", { token: "t", body: { confirm: "DELETE", pad: "x".repeat(1100) } });
    expect(res.status).toBe(413);
  });
});

describe("POST /api/cron/reminders", () => {
  const bearer = { Authorization: `Bearer ${ENV.CRON_SECRET}` };
  const claim = (db: ReturnType<typeof setup>["db"], rows: { user_id: string; lang: string; local_date?: string; slot?: string }[]) => {
    db.rpcs.claim_due_reminders = () => ({ data: rows.map((r) => ({ local_date: "2026-12-02", slot: "08:00", ...r })), error: null });
  };

  it("401 without a secret, with a wrong secret, or with a prefix of the secret", async () => {
    const { call, db } = setup();
    claim(db, []);
    const wrong: Record<string, string>[] = [{}, { Authorization: "Bearer wrong" }, { Authorization: `Bearer ${ENV.CRON_SECRET.slice(0, -1)}` }, { Authorization: ENV.CRON_SECRET }];
    for (const headers of wrong) {
      const res = await call("POST", "/api/cron/reminders", { headers });
      expect(res.status).toBe(401);
      expect(await code(res)).toBe("unauthorized");
    }
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("does not accept a user JWT as the cron secret", async () => {
    const { call, db } = setup();
    db.signIn("t");
    const res = await call("POST", "/api/cron/reminders", { token: "t" });
    expect(res.status).toBe(401);
  });

  it("500 server_misconfigured when CRON_SECRET is not set (never an open endpoint)", async () => {
    const { call } = setup({ env: { ...ENV, CRON_SECRET: "" } });
    const res = await call("POST", "/api/cron/reminders", { headers: { Authorization: "Bearer " } });
    expect(res.status).toBe(500);
    expect(await code(res)).toBe("server_misconfigured");
  });

  it("200 with a zero summary when nothing is due", async () => {
    const { call, db, sent } = setup();
    claim(db, []);
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ claimed: 0, sent: 0, removed: 0, failed: 0 } satisfies CronSummary);
    expect(sent).toHaveLength(0);
  });

  it("passes the clock to claim_due_reminders and sends to every device of a claimed user", async () => {
    const { call, db, sent, state } = setup();
    claim(db, [{ user_id: USER, lang: "id" }]);
    db.addSub({ endpoint: FCM });
    db.addSub({ endpoint: "https://updates.push.services.mozilla.com/x" });
    db.addSub({ endpoint: "https://web.push.apple.com/other", user_id: OTHER });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(await res.json()).toEqual({ claimed: 1, sent: 2, removed: 0, failed: 0 });
    expect(db.rpcCalls[0]).toEqual({ fn: "claim_due_reminders", args: { p_now: state.clock.toISOString(), p_limit: CRON_CLAIM_LIMIT } });
    expect(sent.map((s) => s.endpoint).sort()).toEqual([FCM, "https://updates.push.services.mozilla.com/x"].sort());
    expect(JSON.parse(sent[0].payload)).toMatchObject({ title: "Lagi merasa apa?", tag: "checkin" });
  });

  it("sends one notification per device even when a user claimed two slots in the same run", async () => {
    const { call, db, sent } = setup();
    claim(db, [{ user_id: USER, lang: "en", slot: "08:00" }, { user_id: USER, lang: "en", slot: "08:05" }]);
    db.addSub({ endpoint: FCM });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(((await res.json()) as CronSummary).claimed).toBe(2);
    expect(sent).toHaveLength(1);
  });

  it("records success: last_success_at set, failure_count reset", async () => {
    const { call, db, state } = setup();
    claim(db, [{ user_id: USER, lang: "en" }]);
    const sub = db.addSub({ endpoint: FCM, failure_count: 3 });
    await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(sub.failure_count).toBe(0);
    expect(sub.last_success_at).toBe(state.clock.toISOString());
  });

  it.each([404, 410])("a %i from the push service deletes the subscription", async (statusCode) => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    claim(db, [{ user_id: USER, lang: "en" }]);
    db.addSub({ endpoint: FCM });
    db.addSub({ endpoint: "https://updates.push.services.mozilla.com/x" });
    state.pushError = (e) => (e === FCM ? Object.assign(new Error("gone"), { statusCode }) : null);
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(await res.json()).toEqual({ claimed: 1, sent: 1, removed: 1, failed: 0 });
    expect(db.tables.push_subscriptions.map((r) => r.endpoint)).toEqual(["https://updates.push.services.mozilla.com/x"]);
  });

  it("another failure increments failure_count and keeps the subscription", async () => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    claim(db, [{ user_id: USER, lang: "en" }]);
    const sub = db.addSub({ endpoint: FCM, failure_count: 1 });
    state.pushError = () => Object.assign(new Error("forbidden"), { statusCode: 403 });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(await res.json()).toEqual({ claimed: 1, sent: 0, removed: 0, failed: 1 });
    expect(sub.failure_count).toBe(2);
    expect(db.tables.push_subscriptions).toHaveLength(1);
  });

  it("the 5th consecutive failure deletes the subscription (PR-32)", async () => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    claim(db, [{ user_id: USER, lang: "en" }]);
    db.addSub({ endpoint: FCM, failure_count: 4 });
    state.pushError = () => new Error("network down");
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(await res.json()).toEqual({ claimed: 1, sent: 0, removed: 1, failed: 1 });
    expect(db.tables.push_subscriptions).toHaveLength(0);
  });

  it("never sends to a stored endpoint outside the allowlist", async () => {
    const { call, db, sent } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    claim(db, [{ user_id: USER, lang: "en" }]);
    db.addSub({ endpoint: "https://169.254.169.254/latest" });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(sent).toHaveLength(0);
    expect(((await res.json()) as CronSummary).failed).toBe(1);
  });

  it("sends at most 20 pushes at a time", async () => {
    let active = 0;
    let peak = 0;
    const { call, db } = setup({
      sendNotification: async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
        return { statusCode: 201 };
      },
    });
    const users = Array.from({ length: 60 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    claim(db, users.map((user_id) => ({ user_id, lang: "en" })));
    users.forEach((user_id, i) => db.addSub({ user_id, endpoint: `https://fcm.googleapis.com/fcm/send/${i}` }));
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(((await res.json()) as CronSummary).sent).toBe(60);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(20);
  });

  it("500 when claiming fails, so nothing is sent", async () => {
    const { call, db, sent } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.rpcs.claim_due_reminders = () => ({ data: null, error: { code: "XX000", message: "db down" } });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(res.status).toBe(500);
    expect(sent).toHaveLength(0);
  });

  it("413 for a body over 1 KB", async () => {
    const { call } = setup();
    const res = await call("POST", "/api/cron/reminders", { headers: bearer, body: { pad: "x".repeat(1100) } });
    expect(res.status).toBe(413);
  });
  describe("capacity (appsec F11.6, Codex #2)", () => {
    const many = (n: number, devicesEach: number, db: ReturnType<typeof setup>["db"]) => {
      const rows = Array.from({ length: n }, (_, i) => ({ user_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, lang: "en" }));
      claim(db, rows);
      for (const r of rows) for (let d = 0; d < devicesEach; d++) db.addSub({ user_id: r.user_id, endpoint: `https://fcm.googleapis.com/fcm/send/${r.user_id}-${d}` });
      return rows;
    };

    it("500 claimed users with 3 devices each: every device gets its push although one query would stop at 1000 rows", async () => {
      const { call, db, sent } = setup();
      many(500, 3, db);
      const res = await call("POST", "/api/cron/reminders", { headers: bearer });
      expect(await res.json()).toEqual({ claimed: 500, sent: 1500, removed: 0, failed: 0 });
      expect(new Set(sent.map((x) => x.endpoint)).size).toBe(1500);
    });

    it("looks subscriptions up in batches of at most 100 users", async () => {
      const { call, db } = setup();
      many(500, 1, db);
      await call("POST", "/api/cron/reminders", { headers: bearer });
      const lookups = db.selects.filter((q) => q.table === "push_subscriptions");
      expect(lookups).toHaveLength(Math.ceil(500 / CRON_LOOKUP_BATCH));
      for (const q of lookups) expect(q.inValues!.length).toBeLessThanOrEqual(100);
    });

    it("asks the database for at most CRON_CLAIM_LIMIT claims per run, sized to fit maxDuration", async () => {
      const { call, db } = setup();
      claim(db, []);
      await call("POST", "/api/cron/reminders", { headers: bearer });
      expect(db.rpcCalls[0].args.p_limit).toBe(CRON_CLAIM_LIMIT);
      expect(CRON_CLAIM_LIMIT).toBeLessThanOrEqual(300);
      expect(CRON_SEND_BUDGET_MS).toBeLessThan(60_000);
    });

    it("stops starting sends once the send budget is spent, so a slow push service cannot overrun maxDuration", async () => {
      const { call, db, state, sent } = setup();
      many(300, 1, db);
      const startedAt: number[] = [];
      state.pushError = () => {
        startedAt.push(state.clock.getTime());
        state.clock = new Date(state.clock.getTime() + 1000); // every send takes one second
        return null;
      };
      const t0 = state.clock.getTime();
      const body = (await (await call("POST", "/api/cron/reminders", { headers: bearer })).json()) as CronSummary;
      expect(body.claimed).toBe(300);
      expect(body.sent).toBe(sent.length);
      expect(body.sent + body.failed).toBe(300);
      expect(body.failed).toBeGreaterThan(0);
      expect(Math.max(...startedAt) - t0).toBeLessThanOrEqual(CRON_SEND_BUDGET_MS + 1000);
    });

    it("500 server_misconfigured when CRON_SECRET is shorter than 32 characters", async () => {
      const short = "short-secret";
      const { call } = setup({ env: { ...ENV, CRON_SECRET: short } });
      const res = await call("POST", "/api/cron/reminders", { headers: { Authorization: `Bearer ${short}` } });
      expect(res.status).toBe(500);
      expect(await code(res)).toBe("server_misconfigured");
    });
  });
});

describe("push payload (PR-15)", () => {
  const BODIES = ["Luangkan sepuluh detik untuk check-in.", "Check-in singkat membantumu melihat pola nanti.", "Berhenti sejenak. Bagaimana suasana hatimu sekarang?"];

  it.each(["en", "id"] as const)("reminders for a stored %s account carry only title, body, url, tag, with an Indonesian body from the fixed set", async (lang) => {
    for (const r of [0, 0.34, 0.99]) {
      const { call, db, sent } = setup({ random: () => r });
      db.rpcs.claim_due_reminders = () => ({ data: [{ user_id: USER, lang, local_date: "2026-12-02", slot: "08:00" }], error: null });
      db.addSub({ endpoint: FCM });
      await call("POST", "/api/cron/reminders", { headers: { Authorization: `Bearer ${ENV.CRON_SECRET}` } });
      const payload = JSON.parse(sent[0].payload) as PushPayload;
      expect(Object.keys(payload).sort()).toEqual(["body", "tag", "title", "url"]);
      expect(BODIES).toContain(payload.body);
      expect(payload.title).toBe("Lagi merasa apa?");
      expect(payload.tag).toBe("checkin");
      expect(payload.url).toBe("/?checkin=1");
    }
  });

  it("is Indonesian for an unknown language too", async () => {
    const { call, db, sent } = setup();
    db.rpcs.claim_due_reminders = () => ({ data: [{ user_id: USER, lang: "xx", local_date: "2026-12-02", slot: "08:00" }], error: null });
    db.addSub({ endpoint: FCM });
    await call("POST", "/api/cron/reminders", { headers: { Authorization: `Bearer ${ENV.CRON_SECRET}` } });
    expect(JSON.parse(sent[0].payload).title).toBe("Lagi merasa apa?");
  });

  it("the test push has the same shape with tag test", async () => {
    const { call, db, sent } = setup();
    db.signIn("t");
    db.consent();
    db.addSub({ endpoint: FCM });
    await call("POST", "/api/push/test", { token: "t", body: { endpoint: FCM } });
    const payload = JSON.parse(sent[0].payload) as PushPayload;
    expect(Object.keys(payload).sort()).toEqual(["body", "tag", "title", "url"]);
    expect(payload.tag).toBe("test");
  });
});

describe("logs carry no personal data (PR-16)", () => {
  it("never writes bodies, tokens, endpoints or error messages to the console", async () => {
    const MARK = "UNIQUE-MARKER-7f3a9";
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const { call, db, state } = setup();
    const endpoint = `https://fcm.googleapis.com/fcm/send/${MARK}`;
    db.signIn(`token-${MARK}`);
    db.consent();
    db.rpcs.claim_due_reminders = () => ({ data: [{ user_id: USER, lang: "en", local_date: "2026-12-02", slot: "08:00" }], error: null });
    db.rpcs.delete_account = () => ({ data: null, error: { code: "XX000", message: `leak ${MARK}` } });
    db.addSub({ endpoint });
    state.pushError = () => Object.assign(new Error(`failed for ${endpoint} ${MARK}`), { statusCode: 500, body: MARK, headers: { x: MARK } });

    const bearer = { Authorization: `Bearer ${ENV.CRON_SECRET}` };
    await call("POST", "/api/push/subscribe", { token: `token-${MARK}`, body: goodSub(`https://evil.example/${MARK}`) });
    await call("POST", "/api/push/subscribe", { token: `token-${MARK}`, body: goodSub(endpoint) });
    await call("POST", "/api/push/test", { token: `token-${MARK}`, body: { endpoint } });
    await call("POST", "/api/cron/reminders", { headers: bearer });
    await call("POST", "/api/account/delete", { token: `token-${MARK}`, body: { confirm: "DELETE", note: MARK } });
    await call("POST", "/api/push/subscribe", { token: `token-${MARK}`, body: `{"${MARK}":` });

    const logged = spies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args, (_k, v) => (v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v))).join("\n");
    expect(logged).not.toContain(MARK);
    expect(logged).not.toContain(USER);
  });
});
