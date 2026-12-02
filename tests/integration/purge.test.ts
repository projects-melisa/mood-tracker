import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addPushSub, admin, assertOnlyTestUsers, cleanup, createUser, entry, fcm, footprint, giveConsent, newUser, purgeAt, uuid } from "./setup.ts";

// purge_old(p_now) looks at "now" through its argument, so the tests move the clock forward instead of editing
// dates. That deletes every aged row in the project, so purgeAt() re-runs assertOnlyTestUsers() right before every
// call: a real user who appeared after the first check stops the run instead of being purged (Codex #11).
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const purge = async (pNow: string) => {
  const { error } = await purgeAt(pNow);
  expect(error).toBeNull();
};
const count = async (table: string, userId: string) =>
  (await admin.from(table).select("*", { count: "exact", head: true }).eq("user_id", userId)).count;

describe.skipIf(!process.env.RASA_IT)("purge_old retention (PR-30..34, D15)", () => {
  beforeAll(assertOnlyTestUsers);
  afterAll(cleanup);

  // D22 / appsec N3: the guard lives in the database, in the same transaction as the purge.
  describe("a clock in the future is refused while a real account exists", () => {
    const FUTURE = () => days(400);
    let realId: string | null = null;

    it("refuses a future p_now, accepts now and the past, and the parameterless call still works", async () => {
      const real = await admin.auth.admin.createUser({ email: `real-${uuid()}@example.invalid`, email_confirm: true });
      expect(real.error).toBeNull();
      realId = real.data.user!.id;
      try {
        const refused = await admin.rpc("purge_old", { p_now: FUTURE() });
        expect(refused.error?.code).toBe("P0001");
        expect(refused.error?.message).toBe("purge_future_refused");
        expect((await admin.auth.admin.getUserById(realId)).data.user).not.toBeNull();

        expect((await admin.rpc("purge_old", { p_now: new Date(Date.now() + 30_000).toISOString() })).error).toBeNull();
        expect((await admin.rpc("purge_old", { p_now: new Date(Date.now() - 86_400_000).toISOString() })).error).toBeNull();
        expect((await admin.rpc("purge_old")).error).toBeNull();
        expect((await admin.auth.admin.getUserById(realId)).data.user).not.toBeNull();
      } finally {
        await admin.auth.admin.deleteUser(realId);
      }
    });

    it("with only test accounts present, a future p_now is accepted (what the retention tests rely on)", async () => {
      expect((await purgeAt(days(400))).error).toBeNull();
    });
  });

  it("the parameterless purge_old() that cron runs works and takes no clock", async () => {
    const u = await newUser();
    await giveConsent(u);
    await u.client.rpc("sync_entries", { p_rows: [entry()] });
    const { error } = await admin.rpc("purge_old");
    expect(error).toBeNull();
    expect(await count("entries", u.id)).toBe(1);
  });

  it("removes tombstones after 30 days and keeps live entries (PR-31)", async () => {
    const u = await newUser();
    await giveConsent(u);
    const live = entry();
    const dead = entry();
    await u.client.rpc("sync_entries", { p_rows: [live, dead] });
    await u.client.rpc("sync_entries", { p_rows: [{ ...dead, deleted_at: new Date().toISOString(), client_updated_at: new Date().toISOString() }] });
    await purge(days(29));
    expect(await count("entries", u.id)).toBe(2);
    await purge(days(31));
    const { data } = await admin.from("entries").select("id").eq("user_id", u.id);
    expect(data).toEqual([{ id: live.id }]);
  });

  it("removes reminder_log rows after 7 days", async () => {
    const u = await newUser();
    await admin.from("reminder_log").insert({ user_id: u.id, local_date: "2026-12-02", slot: "08:00", status: "claimed" });
    await purge(days(6));
    expect(await count("reminder_log", u.id)).toBe(1);
    await purge(days(8));
    expect(await count("reminder_log", u.id)).toBe(0);
  });

  it("removes subscriptions with no successful send for 90 days, but not recently successful ones (PR-32)", async () => {
    const u = await newUser();
    await addPushSub(u.id, fcm());
    const healthy = fcm();
    await addPushSub(u.id, healthy, { last_success_at: days(5) });
    await purge(days(89));
    expect(await count("push_subscriptions", u.id)).toBe(2);
    await purge(days(91));
    const { data } = await admin.from("push_subscriptions").select("endpoint").eq("user_id", u.id);
    expect(data).toEqual([{ endpoint: healthy }]);
  });

  it("removes sign-ups never confirmed within 7 days, with their data (PR-33)", async () => {
    const stale = await createUser({ confirmed: false });
    const confirmed = await createUser({ confirmed: true });
    await purge(days(6));
    expect((await admin.auth.admin.getUserById(stale.id)).data.user).not.toBeNull();
    await purge(days(8));
    expect((await admin.auth.admin.getUserById(stale.id)).data.user).toBeNull();
    expect((await admin.auth.admin.getUserById(confirmed.id)).data.user).not.toBeNull();
  });

  it("removes accounts inactive for 24 months, completely (PR-30)", async () => {
    const u = await newUser();
    await giveConsent(u, { tz: "UTC", reminder_times: ["08:00"] });
    await u.client.rpc("sync_entries", { p_rows: [entry()] });
    await addPushSub(u.id, fcm());
    await admin.from("reminder_log").insert({ user_id: u.id, local_date: "2026-12-02", slot: "08:00", status: "claimed" });

    await purge(days(23 * 30));
    expect((await footprint(u.id)).auth_users).toBe(1);

    await purge(days(25 * 31));
    const left = await footprint(u.id, u.email);
    expect(Object.values(left).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("leaves no auth audit-log row older than 30 days (PR-34)", async () => {
    const u = await newUser();
    await purge(days(31));
    expect((await footprint(u.id, u.email)).auth_audit_log).toBe(0);
  });
});
