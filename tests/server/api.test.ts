import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountDeleteRequest, ApiError, CronSummary, OkResponse, PushKeyResponse, PushPayload, SubscribeResponse } from "../../shared/api-contract.ts";
import { CRON_CLAIM_LIMIT, CRON_SEND_BUDGET_MS, WELCOME } from "../../api/index.ts";
import { AUTH, ENV, FCM, OTHER, P256DH, SESSION, USER, goodDevice, goodSub, setup } from "./helpers.ts";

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
    db.failures.set("delete:push_devices", { message: "boom secret-detail" });
    const res = await call("POST", "/api/push/unsubscribe", { body: { endpoint: FCM, auth: AUTH } });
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
  // Push needs no account (D26); account deletion is the one route that checks a user's token.
  const authed = [["POST", "/api/account/delete"]] as const;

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
    const res = await call("POST", "/api/account/delete", { token: "anon", body: { confirm: "DELETE" } });
    expect(res.status).toBe(401);
  });

  it("rejects an authenticated JWT with no subject", async () => {
    const { call, db } = setup();
    db.signIn("nosub", { sub: undefined });
    const res = await call("POST", "/api/account/delete", { token: "nosub", body: { confirm: "DELETE" } });
    expect(res.status).toBe(401);
  });

  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jwt = (header: Record<string, unknown>) => `${b64(header)}.${b64({ sub: USER })}.c2ln`;

  it("401, not 500, when verification throws (appsec F8)", async () => {
    const { call, db } = setup();
    db.auth.getClaims = async () => { throw new Error("importKey failed"); };
    const res = await call("POST", "/api/account/delete", { token: jwt({ alg: "ES256", kid: "real" }), body: { confirm: "DELETE" } });
    expect(res.status).toBe(401);
    expect(await code(res)).toBe("unauthorized");
  });

  it("401 for an unsupported algorithm, without asking Supabase to verify it", async () => {
    const { call, db } = setup();
    let verified = 0;
    db.auth.getClaims = async () => { verified++; return { data: null, error: { message: "x" } }; };
    for (const alg of ["none", "HS256", "RS512", 5, undefined]) {
      const res = await call("POST", "/api/account/delete", { token: jwt({ alg, kid: "k" }), body: { confirm: "DELETE" } });
      expect(res.status, String(alg)).toBe(401);
    }
    expect(verified).toBe(0);
  });

  describe("JWKS cache instead of a request budget (t08 F1, appsec N1)", () => {
    const post = (call: ReturnType<typeof setup>["call"], token: string) => call("POST", "/api/account/delete", { token, body: { confirm: "DELETE" } });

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
    const res = await call("POST", "/api/account/delete", { token: "x", body: { confirm: "DELETE" } });
    expect(res.status).toBe(500);
    expect(await code(res)).toBe("server_misconfigured");
  });
});

describe("POST /api/push/subscribe (no account, D26)", () => {
  it("registers a new device without any token, sends one welcome notification, and returns its id", async () => {
    const { call, db, sent, state } = setup();
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice() });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SubscribeResponse;
    expect(body).toEqual({ id: expect.any(String), created: true });
    expect(db.tables.push_devices).toHaveLength(1);
    expect(db.tables.push_devices[0]).toMatchObject({ endpoint: FCM, tz: "Asia/Jakarta", reminder_times: ["08:00", "20:00"], skip_if_logged: true, last_success_at: state.clock.toISOString() });
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].payload)).toEqual({ ...WELCOME, sentAt: state.clock.getTime() });
  });

  it("updates the settings of a known device with the same keys, without another welcome", async () => {
    const { call, db, sent } = setup();
    await call("POST", "/api/push/subscribe", { body: goodDevice() });
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice(FCM, { times: ["07:30"], lastCheckin: "2026-12-02" }) });
    expect(await res.json()).toEqual({ id: db.tables.push_devices[0].id, created: false });
    expect(db.tables.push_devices).toHaveLength(1);
    expect(db.tables.push_devices[0]).toMatchObject({ reminder_times: ["07:30"], last_checkin: "2026-12-02" });
    expect(sent).toHaveLength(1);
  });

  it("passes the settings to one database operation, times sorted and without duplicates", async () => {
    const { call, db } = setup();
    await call("POST", "/api/push/subscribe", { body: goodDevice(FCM, { times: ["20:00", "08:00", "20:00"], lastCheckin: "2026-12-02" }) });
    const rpc = db.rpcCalls.find((c) => c.fn === "register_push_device")!;
    expect(rpc.args).toEqual({ p_endpoint: FCM, p_p256dh: P256DH, p_auth: AUTH, p_tz: "Asia/Jakarta", p_times: ["08:00", "20:00"], p_skip: true, p_last_checkin: "2026-12-02" });
  });

  it("never stores the last check-in date while 'skip if logged' is off", async () => {
    const { call, db } = setup();
    await call("POST", "/api/push/subscribe", { body: goodDevice(FCM, { skipIfLogged: false, lastCheckin: "2026-12-02" }) });
    expect(db.rpcCalls.find((c) => c.fn === "register_push_device")!.args.p_last_checkin).toBeNull();
    expect(db.tables.push_devices[0].last_checkin).toBeNull();
  });

  it("403 forbidden when the endpoint is registered with other browser keys: nobody can change another device", async () => {
    const { call, db } = setup();
    db.addDevice({ endpoint: FCM, auth: "B".repeat(22), reminder_times: ["09:00"] });
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice() });
    expect(res.status).toBe(403);
    expect(await code(res)).toBe("forbidden");
    expect(db.tables.push_devices[0]).toMatchObject({ auth: "B".repeat(22), reminder_times: ["09:00"] });
  });

  it("409 subscription_limit when the project holds as many devices as it allows", async () => {
    const { call, db } = setup();
    db.deviceCap = 1;
    db.addDevice({ endpoint: "https://updates.push.services.mozilla.com/x" });
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice() });
    expect(res.status).toBe(409);
    expect(await code(res)).toBe("subscription_limit");
  });

  it.each([400, 401, 403, 404, 410])("502 push_failed and nothing kept when the push service refuses the welcome with %i", async (statusCode) => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.pushError = () => Object.assign(new Error("refused"), { statusCode });
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice() });
    expect(res.status).toBe(502);
    expect(await code(res)).toBe("push_failed");
    expect(db.tables.push_devices).toHaveLength(0);
  });

  it.each([429, 500, 503, null])("keeps the device when the welcome fails for a passing reason (%s)", async (statusCode) => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.pushError = () => Object.assign(new Error("later"), statusCode === null ? {} : { statusCode });
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice() });
    expect(res.status).toBe(200);
    expect(db.tables.push_devices).toHaveLength(1);
    expect(db.tables.push_devices[0].last_success_at).toBeNull();
  });

  it("413 payload_too_large for a body over 4 KB, before any other check", async () => {
    const { call } = setup();
    const big = JSON.stringify({ ...goodDevice(), pad: "x".repeat(5000) });
    const res = await call("POST", "/api/push/subscribe", { body: big });
    expect(res.status).toBe(413);
    expect(await code(res)).toBe("payload_too_large");
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["a JSON array", []],
    ["no subscription", {}],
    ["a numeric endpoint", { ...goodDevice(), subscription: { endpoint: 5, keys: goodSub().subscription.keys } }],
    ["no keys", { ...goodDevice(), subscription: { endpoint: FCM } }],
    ["short p256dh", { ...goodDevice(), subscription: { endpoint: FCM, keys: { p256dh: "AAAA", auth: AUTH } } }],
    ["p256dh with illegal characters", { ...goodDevice(), subscription: { endpoint: FCM, keys: { p256dh: "!".repeat(87), auth: AUTH } } }],
    ["a p256dh that is not a point on the curve", { ...goodDevice(), subscription: { endpoint: FCM, keys: { p256dh: "A".repeat(87), auth: AUTH } } }],
    ["an auth secret that is not 16 bytes", { ...goodDevice(), subscription: { endpoint: FCM, keys: { p256dh: P256DH, auth: "A".repeat(30) } } }],
    ["short auth", { ...goodDevice(), subscription: { endpoint: FCM, keys: { p256dh: P256DH, auth: "A" } } }],
    ["an over-long endpoint", goodDevice("https://fcm.googleapis.com/" + "a".repeat(1100))],
    ["no time zone", goodDevice(FCM, { tz: undefined })],
    ["a time zone with odd characters", goodDevice(FCM, { tz: "Asia/Jakarta; drop" })],
    ["a time zone the database does not know", goodDevice(FCM, { tz: "Mars/Olympus" })],
    ["times that are not a list", goodDevice(FCM, { times: "08:00" })],
    ["more than six times", goodDevice(FCM, { times: ["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00"] })],
    ["a time that is not HH:MM", goodDevice(FCM, { times: ["8:00"] })],
    ["24:00", goodDevice(FCM, { times: ["24:00"] })],
    ["skipIfLogged that is not a boolean", goodDevice(FCM, { skipIfLogged: "yes" })],
    ["a last check-in that is not a date", goodDevice(FCM, { lastCheckin: "yesterday" })],
  ])("400 bad_request for %s", async (_name, body) => {
    const { call, db } = setup();
    const res = await call("POST", "/api/push/subscribe", { body });
    expect(res.status).toBe(400);
    expect(await code(res)).toBe("bad_request");
    expect(db.tables.push_devices).toHaveLength(0);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://fcm.googleapis.com.evil.com/fcm/send/abc",
    "https://evil.com/fcm.googleapis.com",
    "https://user@fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://xn--fcm-googleapis-1ib.com/x",
  ])("422 endpoint_not_allowed for %s, and nothing is sent", async (endpoint) => {
    const { call, db, sent } = setup();
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice(endpoint) });
    expect(res.status).toBe(422);
    expect(await code(res)).toBe("endpoint_not_allowed");
    expect(db.tables.push_devices).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it.each(["https://web.push.apple.com/QAbc-_123", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-sg2p.notify.windows.com/w/?token=x"])("accepts %s", async (endpoint) => {
    const { call } = setup();
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice(endpoint) });
    expect(res.status).toBe(200);
  });

  it("ignores fields it does not know", async () => {
    const { call, db } = setup();
    const res = await call("POST", "/api/push/subscribe", { body: { ...goodDevice(), user_id: USER, failure_count: -5 } });
    expect(res.status).toBe(200);
    expect(db.tables.push_devices[0]).not.toHaveProperty("user_id");
    expect(db.tables.push_devices[0].failure_count).toBe(0);
  });

  it("500 server_misconfigured without Supabase", async () => {
    const { call } = setup({ supabase: null });
    const res = await call("POST", "/api/push/subscribe", { body: goodDevice() });
    expect(res.status).toBe(500);
    expect(await code(res)).toBe("server_misconfigured");
  });
});

describe("POST /api/push/unsubscribe", () => {
  it("deletes the device that presents its own auth secret", async () => {
    const { call, db } = setup();
    db.addDevice({ endpoint: FCM });
    db.addDevice({ endpoint: "https://updates.push.services.mozilla.com/x" });
    const res = await call("POST", "/api/push/unsubscribe", { body: { endpoint: FCM, auth: AUTH } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(db.tables.push_devices.map((r) => r.endpoint)).toEqual(["https://updates.push.services.mozilla.com/x"]);
  });

  it("does not delete a device with another auth secret, yet still answers ok", async () => {
    const { call, db } = setup();
    db.addDevice({ endpoint: FCM, auth: "B".repeat(22) });
    const res = await call("POST", "/api/push/unsubscribe", { body: { endpoint: FCM, auth: AUTH } });
    expect(res.status).toBe(200);
    expect(db.tables.push_devices).toHaveLength(1);
  });

  it("is idempotent for an unknown endpoint", async () => {
    const { call } = setup();
    expect((await call("POST", "/api/push/unsubscribe", { body: { endpoint: FCM, auth: AUTH } })).status).toBe(200);
  });

  it("400 when endpoint or auth is missing or malformed", async () => {
    const { call } = setup();
    for (const body of [{}, { endpoint: FCM }, { endpoint: 1, auth: AUTH }, { endpoint: FCM, auth: "x" }, { endpoint: FCM, auth: 5 }]) {
      expect((await call("POST", "/api/push/unsubscribe", { body })).status, JSON.stringify(body)).toBe(400);
    }
  });
});

describe("POST /api/push/test", () => {
  const test = (call: ReturnType<typeof setup>["call"], auth = AUTH) => call("POST", "/api/push/test", { body: { endpoint: FCM, auth } });

  it("sends a test push to the device that asks, and records the success", async () => {
    const { call, db, sent, state } = setup();
    const device = db.addDevice({ endpoint: FCM, failure_count: 2 });
    const res = await test(call);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].endpoint).toBe(FCM);
    expect(JSON.parse(sent[0].payload)).toMatchObject({ title: "Lagi merasa apa?", tag: "test", url: "/?checkin=1" });
    expect(device).toMatchObject({ failure_count: 0, last_success_at: state.clock.toISOString() });
  });

  it("404 not_found for a wrong auth secret, without sending", async () => {
    const { call, db, sent } = setup();
    db.addDevice({ endpoint: FCM });
    const res = await test(call, "B".repeat(22));
    expect(res.status).toBe(404);
    expect(await code(res)).toBe("not_found");
    expect(sent).toHaveLength(0);
  });

  it("429 rate_limited for a second test within 60 seconds, and allowed again after", async () => {
    const { call, db, state } = setup();
    db.addDevice({ endpoint: FCM });
    expect((await test(call)).status).toBe(200);
    const res = await test(call);
    expect(res.status).toBe(429);
    expect(await code(res)).toBe("rate_limited");
    state.clock = new Date(state.clock.getTime() + 61_000);
    expect((await test(call)).status).toBe(200);
  });

  it("502 push_failed when the push service rejects, and removes a gone device", async () => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.addDevice({ endpoint: FCM });
    state.pushError = () => Object.assign(new Error("gone"), { statusCode: 410 });
    const res = await test(call);
    expect(res.status).toBe(502);
    expect(await code(res)).toBe("push_failed");
    expect(db.tables.push_devices).toHaveLength(0);
  });

  it("502 push_failed keeps the device on other errors", async () => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.addDevice({ endpoint: FCM });
    state.pushError = () => Object.assign(new Error("server error"), { statusCode: 500 });
    expect((await test(call)).status).toBe(502);
    expect(db.tables.push_devices).toHaveLength(1);
  });

  it("never sends to a stored endpoint outside the allowlist", async () => {
    const { call, db, sent } = setup();
    db.addDevice({ endpoint: "https://169.254.169.254/latest" });
    const res = await call("POST", "/api/push/test", { body: { endpoint: "https://169.254.169.254/latest", auth: AUTH } });
    expect(res.status).toBe(404);
    expect(sent).toHaveLength(0);
  });

  it("uses a 10 s timeout, a 1 h TTL, and VAPID details from the environment", async () => {
    const { call, db, sent } = setup();
    db.addDevice({ endpoint: FCM });
    await test(call);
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
  type Db = ReturnType<typeof setup>["db"];
  const dueDevice = (db: Db, row: Record<string, unknown> = {}) => db.addDevice({ endpoint: FCM, due: true, ...row });

  it("401 without a secret, with a wrong secret, or with a prefix of the secret", async () => {
    const { call, db } = setup();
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
    db.addDevice({ endpoint: FCM });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ claimed: 0, sent: 0, removed: 0, failed: 0 } satisfies CronSummary);
    expect(sent).toHaveLength(0);
  });

  it("passes the clock to claim_due_device_reminders and sends to each claimed device", async () => {
    const { call, db, sent, state } = setup();
    dueDevice(db);
    dueDevice(db, { endpoint: "https://updates.push.services.mozilla.com/x" });
    db.addDevice({ endpoint: "https://web.push.apple.com/not-due" });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(await res.json()).toEqual({ claimed: 2, sent: 2, removed: 0, failed: 0 });
    expect(db.rpcCalls[0]).toEqual({ fn: "claim_due_device_reminders", args: { p_now: state.clock.toISOString(), p_limit: CRON_CLAIM_LIMIT } });
    expect(sent.map((s) => s.endpoint).sort()).toEqual([FCM, "https://updates.push.services.mozilla.com/x"].sort());
    expect(JSON.parse(sent[0].payload)).toMatchObject({ title: "Lagi merasa apa?", tag: "checkin" });
  });

  it("records success: last_success_at set, failure_count reset", async () => {
    const { call, db, state } = setup();
    const device = dueDevice(db, { failure_count: 3 });
    await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(device.failure_count).toBe(0);
    expect(device.last_success_at).toBe(state.clock.toISOString());
  });

  it.each([404, 410])("a %i from the push service deletes the device", async (statusCode) => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    dueDevice(db);
    dueDevice(db, { endpoint: "https://updates.push.services.mozilla.com/x" });
    state.pushError = (e) => (e === FCM ? Object.assign(new Error("gone"), { statusCode }) : null);
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(await res.json()).toEqual({ claimed: 2, sent: 1, removed: 1, failed: 0 });
    expect(db.tables.push_devices.map((r) => r.endpoint)).toEqual(["https://updates.push.services.mozilla.com/x"]);
  });

  it("another failure increments failure_count and keeps the device", async () => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const device = dueDevice(db, { failure_count: 1 });
    state.pushError = () => Object.assign(new Error("forbidden"), { statusCode: 403 });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(await res.json()).toEqual({ claimed: 1, sent: 0, removed: 0, failed: 1 });
    expect(device.failure_count).toBe(2);
    expect(db.tables.push_devices).toHaveLength(1);
  });

  it("the 5th consecutive failure deletes the device (PR-32)", async () => {
    const { call, db, state } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    dueDevice(db, { failure_count: 4 });
    state.pushError = () => new Error("network down");
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(await res.json()).toEqual({ claimed: 1, sent: 0, removed: 1, failed: 1 });
    expect(db.tables.push_devices).toHaveLength(0);
  });

  it("never sends to a stored endpoint outside the allowlist", async () => {
    const { call, db, sent } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    dueDevice(db, { endpoint: "https://169.254.169.254/latest" });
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
    for (let i = 0; i < 60; i++) dueDevice(db, { endpoint: `https://fcm.googleapis.com/fcm/send/${i}` });
    const res = await call("POST", "/api/cron/reminders", { headers: bearer });
    expect(((await res.json()) as CronSummary).sent).toBe(60);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(20);
  });

  it("500 when claiming fails, so nothing is sent", async () => {
    const { call, db, sent } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    dueDevice(db);
    db.rpcs.claim_due_device_reminders = () => ({ data: null, error: { code: "XX000", message: "db down" } });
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
    it("asks the database for at most CRON_CLAIM_LIMIT claims per run, sized to fit maxDuration", async () => {
      const { call, db } = setup();
      await call("POST", "/api/cron/reminders", { headers: bearer });
      expect(db.rpcCalls[0].args.p_limit).toBe(CRON_CLAIM_LIMIT);
      expect(CRON_CLAIM_LIMIT).toBeLessThanOrEqual(300);
      expect(CRON_SEND_BUDGET_MS).toBeLessThan(60_000);
    });

    it("stops starting sends once the send budget is spent, so a slow push service cannot overrun maxDuration", async () => {
      const { call, db, state, sent } = setup();
      for (let i = 0; i < 300; i++) dueDevice(db, { endpoint: `https://fcm.googleapis.com/fcm/send/${i}` });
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

  it("reminders carry only title, body, url, tag and the send time, with an Indonesian body from the fixed set", async () => {
    for (const r of [0, 0.34, 0.99]) {
      const { call, db, sent, state } = setup({ random: () => r });
      db.addDevice({ endpoint: FCM, due: true });
      await call("POST", "/api/cron/reminders", { headers: { Authorization: `Bearer ${ENV.CRON_SECRET}` } });
      const payload = JSON.parse(sent[0].payload) as PushPayload;
      expect(Object.keys(payload).sort()).toEqual(["body", "sentAt", "tag", "title", "url"]);
      expect(payload.sentAt).toBe(state.clock.getTime());
      expect(BODIES).toContain(payload.body);
      expect(payload.title).toBe("Lagi merasa apa?");
      expect(payload.tag).toBe("checkin");
      expect(payload.url).toBe("/?checkin=1");
    }
  });

  it("the test push and the welcome have the same shape with tag test and the send time, and carry no mood data", async () => {
    const { call, db, sent, state } = setup();
    db.addDevice({ endpoint: FCM });
    await call("POST", "/api/push/test", { body: { endpoint: FCM, auth: AUTH } });
    await call("POST", "/api/push/subscribe", { body: goodDevice("https://updates.push.services.mozilla.com/x") });
    for (const s of sent) {
      const payload = JSON.parse(s.payload) as PushPayload;
      expect(Object.keys(payload).sort()).toEqual(["body", "sentAt", "tag", "title", "url"]);
      expect(payload.tag).toBe("test");
      expect(payload.sentAt).toBe(state.clock.getTime());
    }
    expect(sent).toHaveLength(2);
  });
});

describe("logs carry no personal data (PR-16)", () => {
  it("never writes bodies, tokens, endpoints or error messages to the console", async () => {
    const MARK = "UNIQUE-MARKER-7f3a9";
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const { call, db, state } = setup();
    const endpoint = `https://fcm.googleapis.com/fcm/send/${MARK}`;
    db.signIn(`token-${MARK}`);
    db.rpcs.delete_account = () => ({ data: null, error: { code: "XX000", message: `leak ${MARK}` } });
    state.pushError = () => Object.assign(new Error(`failed for ${endpoint} ${MARK}`), { statusCode: 500, body: MARK, headers: { x: MARK } });

    const bearer = { Authorization: `Bearer ${ENV.CRON_SECRET}` };
    await call("POST", "/api/push/subscribe", { body: goodDevice(`https://evil.example/${MARK}`) });
    await call("POST", "/api/push/subscribe", { body: goodDevice(endpoint, { tz: `Asia/${MARK}` }) });
    await call("POST", "/api/push/subscribe", { body: goodDevice(endpoint) });
    db.tables.push_devices[0].due = true;
    await call("POST", "/api/push/test", { body: { endpoint, auth: AUTH } });
    await call("POST", "/api/cron/reminders", { headers: bearer });
    await call("POST", "/api/account/delete", { token: `token-${MARK}`, body: { confirm: "DELETE", note: MARK } });
    await call("POST", "/api/push/subscribe", { body: `{"${MARK}":` });

    const logged = spies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args, (_k, v) => (v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v))).join("\n");
    expect(logged).not.toContain(MARK);
    expect(logged).not.toContain(USER);
  });
});
