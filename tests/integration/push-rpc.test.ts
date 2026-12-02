import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, assertOnlyTestUsers, AUTH, cleanup, fcm, footprint, giveConsent, newUser, P256DH, uuid, type TestUser } from "./setup.ts";

// register_push_subscription and claim_push_test: the single locked DB operations behind /push/subscribe and /push/test
// (D19). They are service-role only; the API passes the user id from a verified JWT.
const register = (userId: string, endpoint: string, over: Record<string, string> = {}) =>
  admin.rpc("register_push_subscription", { p_user: userId, p_endpoint: endpoint, p_p256dh: P256DH, p_auth: AUTH, ...over });
const test = (userId: string, endpoint: string, now: string) => admin.rpc("claim_push_test", { p_user: userId, p_endpoint: endpoint, p_now: now });

describe.skipIf(!process.env.RASA_IT)("push registration and test claim (D19)", () => {
  let u: TestUser;
  let v: TestUser;
  let noConsent: TestUser;

  beforeAll(async () => {
    await assertOnlyTestUsers();
    u = await newUser();
    v = await newUser();
    noConsent = await newUser();
    await giveConsent(u, { lang: "id" });
    await giveConsent(v);
  });
  afterAll(cleanup);

  describe("register_push_subscription", () => {
    it("stores the endpoint for a user with consent and returns the row id", async () => {
      const endpoint = fcm();
      const { data, error } = await register(u.id, endpoint);
      expect(error).toBeNull();
      const row = await admin.from("push_subscriptions").select("id, user_id").eq("endpoint", endpoint).single();
      expect(row.data).toEqual({ id: data, user_id: u.id });
    });

    it("refuses without active consent and writes nothing", async () => {
      const endpoint = fcm();
      const { error } = await register(noConsent.id, endpoint);
      expect(error?.code).toBe("42501");
      expect(error?.message).toBe("consent_required");
      expect(await footprint(noConsent.id)).toMatchObject({ push_subscriptions: 0 });
    });

    it("refuses once consent is withdrawn", async () => {
      const w = await newUser();
      await giveConsent(w);
      await w.client.rpc("forget_my_data");
      expect((await register(w.id, fcm())).error?.message).toBe("consent_required");
      expect(await footprint(w.id)).toMatchObject({ push_subscriptions: 0 });
    });

    it("refuses an endpoint outside the allowlist", async () => {
      const { error } = await register(u.id, "https://attacker.example/push");
      expect(error?.code).toBe("22023");
      expect(error?.message).toBe("endpoint_not_allowed");
    });

    it("re-registering the same endpoint by the same user keeps one row", async () => {
      const endpoint = fcm();
      const a = await register(u.id, endpoint);
      const b = await register(u.id, endpoint);
      expect(b.data).toBe(a.data);
      expect((await admin.from("push_subscriptions").select("id").eq("endpoint", endpoint)).data).toHaveLength(1);
    });

    it("moves an endpoint to another user only when p256dh and auth are identical (same browser)", async () => {
      const endpoint = fcm();
      await register(u.id, endpoint);
      const moved = await register(v.id, endpoint);
      expect(moved.error).toBeNull();
      expect((await admin.from("push_subscriptions").select("user_id").eq("endpoint", endpoint).single()).data?.user_id).toBe(v.id);
    });

    it("refuses to take an endpoint with different keys, and leaves the owner's row alone", async () => {
      const endpoint = fcm();
      await register(u.id, endpoint);
      const { error } = await register(v.id, endpoint, { p_p256dh: "B".repeat(87), p_auth: "B".repeat(22) });
      expect(error?.code).toBe("22023");
      expect(error?.message).toBe("endpoint_not_allowed");
      const row = await admin.from("push_subscriptions").select("user_id, p256dh").eq("endpoint", endpoint).single();
      expect(row.data).toEqual({ user_id: u.id, p256dh: P256DH });
    });

    it("keeps the 10 device limit", async () => {
      const w = await newUser();
      await giveConsent(w);
      for (let i = 0; i < 10; i++) expect((await register(w.id, fcm())).error).toBeNull();
      expect((await register(w.id, fcm())).error?.message).toBe("subscription_limit");
    });
  });

  describe("claim_push_test", () => {
    const T = "2026-12-02T10:00:00Z";
    const plus = (s: number) => new Date(Date.parse(T) + s * 1000).toISOString();

    it("returns the target and the user's language, then limits to one test per 60 seconds", async () => {
      const endpoint = fcm();
      await register(u.id, endpoint);
      const first = await test(u.id, endpoint, T);
      expect(first.data).toMatchObject({ result: "ok", endpoint, p256dh: P256DH, auth: AUTH, lang: "id" });
      expect((await test(u.id, endpoint, plus(30))).data).toEqual({ result: "rate_limited" });
      expect((await test(u.id, endpoint, plus(61))).data).toMatchObject({ result: "ok" });
    });

    it("the limit belongs to the user: unsubscribing and registering again does not reset it (Codex #3)", async () => {
      const w = await newUser();
      await giveConsent(w);
      const endpoint = fcm();
      await register(w.id, endpoint);
      expect((await test(w.id, endpoint, T)).data).toMatchObject({ result: "ok" });
      await admin.from("push_subscriptions").delete().eq("endpoint", endpoint);
      await register(w.id, endpoint);
      expect((await test(w.id, endpoint, plus(5))).data).toEqual({ result: "rate_limited" });
      // A different device of the same user shares the limit too.
      const other = fcm();
      await register(w.id, other);
      expect((await test(w.id, other, plus(10))).data).toEqual({ result: "rate_limited" });
    });

    it("answers not_found for an endpoint that belongs to someone else, without using up the limit", async () => {
      const endpoint = fcm();
      await register(u.id, endpoint);
      expect((await test(v.id, endpoint, plus(500))).data).toEqual({ result: "not_found" });
      expect((await test(v.id, fcm(), plus(500))).data).toEqual({ result: "not_found" });
    });

    it("answers consent_required without consent", async () => {
      expect((await test(noConsent.id, fcm(), T)).data).toEqual({ result: "consent_required" });
    });

    it("defaults the language to en", async () => {
      const w = await newUser();
      await giveConsent(w);
      const endpoint = fcm();
      await register(w.id, endpoint);
      expect((await test(w.id, endpoint, T)).data).toMatchObject({ lang: "en" });
    });
  });

  it("an unknown user id is refused, not created", async () => {
    const { error } = await register(uuid(), fcm());
    expect(error?.message).toBe("consent_required");
  });
});
