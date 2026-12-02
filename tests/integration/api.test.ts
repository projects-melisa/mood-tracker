import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, type ApiDeps } from "../../api/index.ts";
import type { ApiError, CronSummary, SubscribeResponse } from "../../shared/api-contract.ts";
import { addPushSub, admin, assertOnlyTestUsers, cleanup, entry, fcm, footprint, giveConsent, newUser, url, type TestUser } from "./setup.ts";

// The real Hono app against the real project: JWT verification (getClaims), the push_subscriptions constraints and
// trigger, claim_due_reminders, and delete_account. Only the push service call is replaced.
const ENV = { VAPID_PUBLIC_KEY: "BPublic", VAPID_PRIVATE_KEY: "private", VAPID_SUBJECT: "mailto:privacy@example.invalid", CRON_SECRET: "integration-cron-secret-0123456789" };
const P256DH = "A".repeat(87);
const AUTH = "A".repeat(22);

describe.skipIf(!process.env.RASA_IT)("API against the real project", () => {
  const sent: string[] = [];
  const payloads: string[] = [];
  let failWith: ((endpoint: string) => unknown) | null = null;
  const deps: ApiDeps = {
    supabase: admin,
    sendNotification: async (sub, payload) => {
      sent.push(sub.endpoint);
      payloads.push(payload);
      const f = failWith?.(sub.endpoint);
      if (f) throw f;
      return { statusCode: 201 };
    },
    now: () => new Date(),
    random: Math.random,
    fetchJwks: async () => (await fetch(`${url}/auth/v1/.well-known/jwks.json`)).json() as Promise<{ keys: never[] }>,
    env: ENV,
  };
  const app = createApp(deps);
  const call = (method: string, path: string, token?: string, body?: unknown) =>
    app.request(path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  let u: TestUser;

  beforeAll(async () => {
    await assertOnlyTestUsers();
    u = await newUser();
  });
  afterAll(cleanup);

  it("getClaims accepts a real user token and rejects a forged one", async () => {
    await giveConsent(u);
    expect((await call("POST", "/api/push/unsubscribe", u.accessToken, { endpoint: fcm() })).status).toBe(200);
    expect((await call("POST", "/api/push/unsubscribe", u.accessToken.slice(0, -4) + "AAAA", { endpoint: fcm() })).status).toBe(401);
    expect((await call("POST", "/api/push/unsubscribe", undefined, { endpoint: fcm() })).status).toBe(401);
  });

  it("subscribe stores the device for the token's user and unsubscribe removes it", async () => {
    const endpoint = fcm();
    const res = await call("POST", "/api/push/subscribe", u.accessToken, { subscription: { endpoint, keys: { p256dh: P256DH, auth: AUTH } } });
    expect(res.status).toBe(200);
    const { id } = (await res.json()) as SubscribeResponse;
    const { data } = await admin.from("push_subscriptions").select("user_id, endpoint").eq("id", id).single();
    expect(data).toEqual({ user_id: u.id, endpoint });
    expect((await call("POST", "/api/push/unsubscribe", u.accessToken, { endpoint })).status).toBe(200);
    expect((await admin.from("push_subscriptions").select("id").eq("id", id)).data).toEqual([]);
  });

  it("subscribe refuses a user without consent, and the 11th device", async () => {
    const stranger = await newUser();
    const body = { subscription: { endpoint: fcm(), keys: { p256dh: P256DH, auth: AUTH } } };
    const denied = await call("POST", "/api/push/subscribe", stranger.accessToken, body);
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as ApiError).error.code).toBe("consent_required");

    for (let i = 0; i < 10; i++) await addPushSub(u.id, fcm());
    const over = await call("POST", "/api/push/subscribe", u.accessToken, { subscription: { endpoint: fcm(), keys: { p256dh: P256DH, auth: AUTH } } });
    expect(over.status).toBe(409);
    await admin.from("push_subscriptions").delete().eq("user_id", u.id);
  });

  it("test push: sends to the caller's device, then rate-limits", async () => {
    const endpoint = fcm();
    await addPushSub(u.id, endpoint);
    sent.length = 0;
    expect((await call("POST", "/api/push/test", u.accessToken, { endpoint })).status).toBe(200);
    expect(sent).toEqual([endpoint]);
    expect((await call("POST", "/api/push/test", u.accessToken, { endpoint })).status).toBe(429);
    const other = await newUser();
    await giveConsent(other);
    expect((await call("POST", "/api/push/test", other.accessToken, { endpoint })).status).toBe(404);
  });

  it("test push: unsubscribing and registering again does not reset the 60 s limit (Codex #3)", async () => {
    const w = await newUser();
    await giveConsent(w);
    const endpoint = fcm();
    const body = { subscription: { endpoint, keys: { p256dh: P256DH, auth: AUTH } } };
    expect((await call("POST", "/api/push/subscribe", w.accessToken, body)).status).toBe(200);
    expect((await call("POST", "/api/push/test", w.accessToken, { endpoint })).status).toBe(200);
    expect((await call("POST", "/api/push/unsubscribe", w.accessToken, { endpoint })).status).toBe(200);
    expect((await call("POST", "/api/push/subscribe", w.accessToken, body)).status).toBe(200);
    expect((await call("POST", "/api/push/test", w.accessToken, { endpoint })).status).toBe(429);
  });

  it("test push: written in the language of the user's settings, and refused without consent", async () => {
    const w = await newUser();
    await giveConsent(w, { lang: "id" });
    const endpoint = fcm();
    await call("POST", "/api/push/subscribe", w.accessToken, { subscription: { endpoint, keys: { p256dh: P256DH, auth: AUTH } } });
    payloads.length = 0;
    expect((await call("POST", "/api/push/test", w.accessToken, { endpoint })).status).toBe(200);
    expect(JSON.parse(payloads[0]).title).toBe("Lagi merasa apa?");
    const stranger = await newUser();
    expect((await call("POST", "/api/push/test", stranger.accessToken, { endpoint })).status).toBe(403);
  });

  it("subscribe: an endpoint held by another user moves only with identical keys, else 422 endpoint_not_allowed (appsec F5)", async () => {
    const owner = await newUser();
    const taker = await newUser();
    await giveConsent(owner);
    await giveConsent(taker);
    const endpoint = fcm();
    expect((await call("POST", "/api/push/subscribe", owner.accessToken, { subscription: { endpoint, keys: { p256dh: P256DH, auth: AUTH } } })).status).toBe(200);
    const refused = await call("POST", "/api/push/subscribe", taker.accessToken, { subscription: { endpoint, keys: { p256dh: "B".repeat(87), auth: "B".repeat(22) } } });
    expect(refused.status).toBe(422);
    expect(((await refused.json()) as ApiError).error.code).toBe("endpoint_not_allowed");
    expect((await admin.from("push_subscriptions").select("user_id").eq("endpoint", endpoint).single()).data?.user_id).toBe(owner.id);
    expect((await call("POST", "/api/push/subscribe", taker.accessToken, { subscription: { endpoint, keys: { p256dh: P256DH, auth: AUTH } } })).status).toBe(200);
    expect((await admin.from("push_subscriptions").select("user_id").eq("endpoint", endpoint).single()).data?.user_id).toBe(taker.id);
  });

  it("subscribe racing forget_my_data never leaves a device behind (Codex #1)", async () => {
    const w = await newUser();
    for (let i = 0; i < 6; i++) {
      await giveConsent(w);
      const [sub] = await Promise.all([
        call("POST", "/api/push/subscribe", w.accessToken, { subscription: { endpoint: fcm(), keys: { p256dh: P256DH, auth: AUTH } } }),
        w.client.rpc("forget_my_data"),
      ]);
      expect([200, 403]).toContain(sub.status);
      expect((await footprint(w.id)).push_subscriptions).toBe(0);
    }
  }, 120_000);

  it("a token with an unsupported algorithm or garbage in place of a JWT is a plain 401", async () => {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    for (const token of [`${b64({ alg: "none", kid: "x" })}.${b64({ sub: u.id })}.`, "garbage", "a.b.c", `${b64({ alg: "ES256", kid: "no-such-key" })}.${b64({ sub: u.id })}.AAAA`]) {
      const res = await call("POST", "/api/push/unsubscribe", token, { endpoint: fcm() });
      expect(res.status, token.slice(0, 20)).toBe(401);
    }
  });

  const cron = () => app.request("/api/cron/reminders", { method: "POST", headers: { Authorization: `Bearer ${ENV.CRON_SECRET}` } });

  it("cron: claims a real due reminder, sends it once, and a second run sends nothing", async () => {
    const w = await newUser();
    const hhmm = new Date().toISOString().slice(11, 16);
    await giveConsent(w, { tz: "UTC", reminder_times: [hhmm], lang: "id" });
    const endpoint = fcm();
    await addPushSub(w.id, endpoint);
    sent.length = 0;
    const first = await cron();
    expect(first.status).toBe(200);
    expect(((await first.json()) as CronSummary).claimed).toBeGreaterThanOrEqual(1);
    expect(sent.filter((e) => e === endpoint)).toHaveLength(1);
    await cron();
    expect(sent.filter((e) => e === endpoint)).toHaveLength(1);
  });

  it("cron: a 410 from the push service removes the device", async () => {
    const w = await newUser();
    const hhmm = new Date().toISOString().slice(11, 16);
    await giveConsent(w, { tz: "UTC", reminder_times: [hhmm] });
    const endpoint = fcm();
    await addPushSub(w.id, endpoint);
    failWith = (e) => (e === endpoint ? Object.assign(new Error("gone"), { statusCode: 410 }) : null);
    const res = await cron();
    failWith = null;
    expect(((await res.json()) as CronSummary).removed).toBeGreaterThanOrEqual(1);
    expect((await admin.from("push_subscriptions").select("id").eq("endpoint", endpoint)).data).toEqual([]);
  });

  it("cron: refuses a wrong secret", async () => {
    const res = await app.request("/api/cron/reminders", { method: "POST", headers: { Authorization: "Bearer nope" } });
    expect(res.status).toBe(401);
  });

  it("account delete: needs the DELETE confirmation, then erases everything including auth rows", async () => {
    const w = await newUser();
    await giveConsent(w);
    await w.client.rpc("sync_entries", { p_rows: [entry()] });
    await addPushSub(w.id, fcm());
    expect((await call("POST", "/api/account/delete", w.accessToken, { confirm: "yes" })).status).toBe(400);
    expect((await footprint(w.id)).auth_users).toBe(1);

    const res = await call("POST", "/api/account/delete", w.accessToken, { confirm: "DELETE" });
    expect(res.status).toBe(200);
    expect(Object.values(await footprint(w.id, w.email)).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("account delete: a token whose session was logged out is refused", async () => {
    const w = await newUser();
    await w.client.auth.signOut({ scope: "local" });
    const res = await call("POST", "/api/account/delete", w.accessToken, { confirm: "DELETE" });
    expect(res.status).toBe(401);
    expect((await footprint(w.id)).auth_users).toBe(1);
  });
});
