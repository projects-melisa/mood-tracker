import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALLOWED, REJECTED } from "../server/push-endpoint-matrix.ts";
import { addPushSub, admin, assertOnlyTestUsers, AUTH, cleanup, fcm, newUser, P256DH, type TestUser } from "./setup.ts";

describe.skipIf(!process.env.RASA_IT)("push_subscriptions constraints and triggers", () => {
  let u: TestUser;
  let v: TestUser;
  const insert = (userId: string, endpoint: string, over: Record<string, unknown> = {}) =>
    admin.from("push_subscriptions").insert({ user_id: userId, endpoint, p256dh: P256DH, auth: AUTH, ...over });

  beforeAll(async () => {
    await assertOnlyTestUsers();
    u = await newUser();
    v = await newUser();
  });
  afterAll(cleanup);

  describe("endpoint allowlist in SQL matches the TypeScript matrix (SSRF)", () => {
    it.each(ALLOWED)("accepts %s", async (endpoint) => {
      const { error } = await insert(u.id, endpoint);
      expect(error).toBeNull();
      await admin.from("push_subscriptions").delete().eq("endpoint", endpoint);
    });

    it.each(REJECTED.filter((e) => e !== ""))("rejects %s", async (endpoint) => {
      const { error } = await insert(u.id, endpoint);
      expect(error?.code).toBe("23514");
    });

    it("rejects an endpoint over 1024 characters", async () => {
      const { error } = await insert(u.id, "https://fcm.googleapis.com/" + "a".repeat(1100));
      expect(error?.code).toBe("23514");
    });
  });

  it.each([
    ["short p256dh", { p256dh: "AAAA" }],
    ["p256dh with illegal characters", { p256dh: "!".repeat(87) }],
    ["short auth", { auth: "A" }],
    ["auth with illegal characters", { auth: "!".repeat(22) }],
  ])("rejects %s", async (_n, over) => {
    expect((await insert(u.id, fcm(), over)).error?.code).toBe("23514");
  });

  it("endpoint is unique", async () => {
    const endpoint = fcm();
    expect((await insert(u.id, endpoint)).error).toBeNull();
    expect((await insert(v.id, endpoint)).error?.code).toBe("23505");
  });

  describe("at most 10 devices per user", () => {
    it("refuses the 11th with subscription_limit", async () => {
      const w = await newUser();
      for (let i = 0; i < 10; i++) expect((await insert(w.id, fcm())).error).toBeNull();
      const r = await insert(w.id, fcm());
      expect(r.error?.message).toBe("subscription_limit");
    });

    it("lets a user at the limit re-register an endpoint they already hold (upsert)", async () => {
      const w = await newUser();
      const mine = fcm();
      expect((await insert(w.id, mine)).error).toBeNull();
      for (let i = 0; i < 9; i++) await insert(w.id, fcm());
      const r = await admin.from("push_subscriptions").upsert({ user_id: w.id, endpoint: mine, p256dh: P256DH, auth: AUTH, failure_count: 0 }, { onConflict: "endpoint" });
      expect(r.error).toBeNull();
      const { count } = await admin.from("push_subscriptions").select("*", { count: "exact", head: true }).eq("user_id", w.id);
      expect(count).toBe(10);
    });

    it("refuses moving a foreign endpoint to a user who is already at the limit", async () => {
      const w = await newUser();
      for (let i = 0; i < 10; i++) await insert(w.id, fcm());
      const foreign = fcm();
      await insert(v.id, foreign);
      const r = await admin.from("push_subscriptions").upsert({ user_id: w.id, endpoint: foreign, p256dh: P256DH, auth: AUTH }, { onConflict: "endpoint" });
      expect(r.error?.message).toBe("subscription_limit");
    });

    it("holds under concurrency: 14 parallel inserts leave exactly 10 rows", async () => {
      const w = await newUser();
      await Promise.all(Array.from({ length: 14 }, () => insert(w.id, fcm())));
      const { count } = await admin.from("push_subscriptions").select("*", { count: "exact", head: true }).eq("user_id", w.id);
      expect(count).toBe(10);
    });
  });

  it("moving an endpoint to another user via upsert keeps one row", async () => {
    const endpoint = fcm();
    await addPushSub(u.id, endpoint);
    const r = await admin.from("push_subscriptions").upsert({ user_id: v.id, endpoint, p256dh: P256DH, auth: AUTH }, { onConflict: "endpoint" }).select("user_id");
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ user_id: v.id }]);
  });

  it("deleting the account removes its subscriptions (cascade)", async () => {
    const w = await newUser();
    await addPushSub(w.id, fcm());
    await admin.auth.admin.deleteUser(w.id);
    const { count } = await admin.from("push_subscriptions").select("*", { count: "exact", head: true }).eq("user_id", w.id);
    expect(count).toBe(0);
  });
});
