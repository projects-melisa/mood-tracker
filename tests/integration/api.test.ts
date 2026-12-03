import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, type ApiDeps } from "../../api/index.ts";
import type { ApiError, CronSummary, SubscribeResponse } from "../../shared/api-contract.ts";
import { admin, assertOnlyTestUsers, cleanup, entry, fcm, footprint, giveConsent, newUser, url, type TestUser } from "./setup.ts";

// The real Hono app against the real project: JWT verification (getClaims) and delete_account for accounts; for push
// (no account, D26) register_push_device, claim_push_device_test and claim_due_device_reminders. Only the push service
// call is replaced.
const ENV = { VAPID_PUBLIC_KEY: "BPublic", VAPID_PRIVATE_KEY: "private", VAPID_SUBJECT: "mailto:privacy@example.invalid", CRON_SECRET: "integration-cron-secret-0123456789" };
const P256DH = "BMDRneCIu1LBJOTmeQozOzRaK8EOktyxK0x6UKgBNLQM-9KJCc1SHEqUtLqtwQLFuW5DmQLHaCaSSdOyCMQEM6Q";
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

  const device = (endpoint: string, extra: Record<string, unknown> = {}) =>
    ({ subscription: { endpoint, keys: { p256dh: P256DH, auth: AUTH } }, tz: "Asia/Jakarta", times: ["08:00"], skipIfLogged: true, lastCheckin: null, ...extra });

  it("getClaims accepts a real user token and rejects a forged or missing one", async () => {
    expect((await call("POST", "/api/account/delete", u.accessToken, { confirm: "yes" })).status).toBe(400);
    expect((await call("POST", "/api/account/delete", u.accessToken.slice(0, -4) + "AAAA", { confirm: "yes" })).status).toBe(401);
    expect((await call("POST", "/api/account/delete", undefined, { confirm: "yes" })).status).toBe(401);
  });

  it("subscribe registers a device without any account, sends the welcome, and unsubscribe needs its auth secret", async () => {
    const endpoint = fcm();
    sent.length = 0;
    const res = await call("POST", "/api/push/subscribe", undefined, device(endpoint, { times: ["21:00", "07:00"] }));
    expect(res.status).toBe(200);
    const { id, created } = (await res.json()) as SubscribeResponse;
    expect(created).toBe(true);
    expect(sent).toEqual([endpoint]);
    const { data } = await admin.from("push_devices").select("endpoint, tz, reminder_times, skip_if_logged").eq("id", id).single();
    expect(data).toEqual({ endpoint, tz: "Asia/Jakarta", reminder_times: ["07:00", "21:00"], skip_if_logged: true });

    expect((await call("POST", "/api/push/unsubscribe", undefined, { endpoint, auth: "B".repeat(22) })).status).toBe(200);
    expect((await admin.from("push_devices").select("id").eq("id", id)).data).toHaveLength(1);
    expect((await call("POST", "/api/push/unsubscribe", undefined, { endpoint, auth: AUTH })).status).toBe(200);
    expect((await admin.from("push_devices").select("id").eq("id", id)).data).toEqual([]);
  });

  it("subscribe: other keys cannot change a device (403), and an unknown time zone is a bad request", async () => {
    const endpoint = fcm();
    expect((await call("POST", "/api/push/subscribe", undefined, device(endpoint))).status).toBe(200);
    const taken = await call("POST", "/api/push/subscribe", undefined, { ...device(endpoint), subscription: { endpoint, keys: { p256dh: "BHM4rr4MgjRV3jREfyKtrJeruT_oxO4LllmYGLeNnUeWScFc8uWspliKgFV98ID7oZ4PnuhSCH0oMjKTPBpkGC8", auth: "B".repeat(22) } } });
    expect(taken.status).toBe(403);
    expect(((await taken.json()) as ApiError).error.code).toBe("forbidden");
    expect((await call("POST", "/api/push/subscribe", undefined, device(fcm(), { tz: "Mars/Olympus" }))).status).toBe(400);
  });

  it("subscribe: a refused welcome (410) keeps nothing", async () => {
    const endpoint = fcm();
    failWith = (e) => (e === endpoint ? Object.assign(new Error("gone"), { statusCode: 410 }) : null);
    const res = await call("POST", "/api/push/subscribe", undefined, device(endpoint));
    failWith = null;
    expect(res.status).toBe(502);
    expect((await admin.from("push_devices").select("id").eq("endpoint", endpoint)).data).toEqual([]);
  });

  it("test push: sends to the device that holds the auth secret, then rate-limits", async () => {
    const endpoint = fcm();
    await call("POST", "/api/push/subscribe", undefined, device(endpoint));
    sent.length = 0;
    payloads.length = 0;
    expect((await call("POST", "/api/push/test", undefined, { endpoint, auth: AUTH })).status).toBe(200);
    expect(sent).toEqual([endpoint]);
    expect(JSON.parse(payloads[0]).title).toBe("Lagi merasa apa?");
    expect((await call("POST", "/api/push/test", undefined, { endpoint, auth: AUTH })).status).toBe(429);
    expect((await call("POST", "/api/push/test", undefined, { endpoint, auth: "B".repeat(22) })).status).toBe(404);
  });

  const cron = () => app.request("/api/cron/reminders", { method: "POST", headers: { Authorization: `Bearer ${ENV.CRON_SECRET}` } });

  it("cron: claims a real due reminder, sends it once, and a second run sends nothing", async () => {
    const hhmm = new Date().toISOString().slice(11, 16);
    const endpoint = fcm();
    await call("POST", "/api/push/subscribe", undefined, device(endpoint, { tz: "UTC", times: [hhmm], skipIfLogged: false }));
    sent.length = 0;
    const first = await cron();
    expect(first.status).toBe(200);
    expect(((await first.json()) as CronSummary).claimed).toBeGreaterThanOrEqual(1);
    expect(sent.filter((e) => e === endpoint)).toHaveLength(1);
    await cron();
    expect(sent.filter((e) => e === endpoint)).toHaveLength(1);
  });

  it("cron: skips a slot from 12:00 when the device reported a check-in that day", async () => {
    const now = new Date();
    const hhmm = now.toISOString().slice(11, 16);
    if (hhmm < "12:00") return; // the skip rule only covers slots from 12:00 (UTC here)
    const endpoint = fcm();
    await call("POST", "/api/push/subscribe", undefined, device(endpoint, { tz: "UTC", times: [hhmm], skipIfLogged: true, lastCheckin: now.toISOString().slice(0, 10) }));
    sent.length = 0;
    await cron();
    expect(sent.filter((e) => e === endpoint)).toHaveLength(0);
  });

  it("cron: a 410 from the push service removes the device", async () => {
    const hhmm = new Date().toISOString().slice(11, 16);
    const endpoint = fcm();
    await call("POST", "/api/push/subscribe", undefined, device(endpoint, { tz: "UTC", times: [hhmm], skipIfLogged: false }));
    failWith = (e) => (e === endpoint ? Object.assign(new Error("gone"), { statusCode: 410 }) : null);
    const res = await cron();
    failWith = null;
    expect(((await res.json()) as CronSummary).removed).toBeGreaterThanOrEqual(1);
    expect((await admin.from("push_devices").select("id").eq("endpoint", endpoint)).data).toEqual([]);
  });

  it("cron: refuses a wrong secret", async () => {
    const res = await app.request("/api/cron/reminders", { method: "POST", headers: { Authorization: "Bearer nope" } });
    expect(res.status).toBe(401);
  });

  it("account delete: needs the DELETE confirmation, then erases everything including auth rows", async () => {
    const w = await newUser();
    await giveConsent(w);
    await w.client.rpc("sync_entries", { p_rows: [entry()] });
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
