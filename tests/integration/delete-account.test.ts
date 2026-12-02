import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addPushSub, admin, anonClient, assertOnlyTestUsers, cleanup, entry, fcm, footprint, giveConsent, newUser, uuid } from "./setup.ts";

describe.skipIf(!process.env.RASA_IT)("delete_account (PR-27; t04 verification note 1)", () => {
  beforeAll(assertOnlyTestUsers);
  afterAll(cleanup);

  it("erases every public table and every auth table for the user in one call", async () => {
    const u = await newUser();
    await giveConsent(u, { tz: "UTC", reminder_times: ["08:00"] });
    await u.client.rpc("sync_entries", { p_rows: [entry(), entry({ deleted_at: new Date().toISOString() })] });
    await addPushSub(u.id, fcm());
    await admin.from("reminder_log").insert({ user_id: u.id, local_date: "2026-12-02", slot: "08:00", status: "claimed" });

    const before = await footprint(u.id);
    expect(before).toMatchObject({ entries: 2, user_settings: 1, consents: 1, push_subscriptions: 1, reminder_log: 1, auth_users: 1, auth_sessions: 1 });
    expect(before.auth_identities).toBeGreaterThanOrEqual(1);

    const { error } = await admin.rpc("delete_account", { p_user: u.id, p_session: u.sessionId });
    expect(error).toBeNull();

    const after = await footprint(u.id, u.email);
    expect(after).toEqual({
      entries: 0, user_settings: 0, consents: 0, push_subscriptions: 0, reminder_log: 0,
      entry_quota: 0, sync_rate: 0, push_test_state: 0,
      auth_users: 0, auth_sessions: 0, auth_identities: 0, auth_refresh_tokens: 0, auth_audit_log: 0,
    });
    expect((await admin.auth.admin.getUserById(u.id)).data.user).toBeNull();
  });

  it("is idempotent: deleting an already deleted user succeeds", async () => {
    const u = await newUser();
    await admin.rpc("delete_account", { p_user: u.id, p_session: u.sessionId });
    const again = await admin.rpc("delete_account", { p_user: u.id, p_session: u.sessionId });
    expect(again.error).toBeNull();
  });

  it("refuses a session that does not belong to the user, deleting nothing", async () => {
    const u = await newUser();
    const stranger = await newUser();
    for (const p_session of [uuid(), stranger.sessionId]) {
      const { error } = await admin.rpc("delete_account", { p_user: u.id, p_session });
      expect(error?.code).toBe("42501");
    }
    expect((await footprint(u.id)).auth_users).toBe(1);
  });

  it("refuses the session of a user who has logged out", async () => {
    const u = await newUser();
    const { error: outError } = await u.client.auth.signOut({ scope: "local" });
    expect(outError).toBeNull();
    const { error } = await admin.rpc("delete_account", { p_user: u.id, p_session: u.sessionId });
    expect(error?.code).toBe("42501");
    expect((await footprint(u.id)).auth_users).toBe(1);
  });

  it("does not touch other users", async () => {
    const a = await newUser();
    const b = await newUser();
    await giveConsent(b);
    await b.client.rpc("sync_entries", { p_rows: [entry()] });
    await admin.rpc("delete_account", { p_user: a.id, p_session: a.sessionId });
    expect(await footprint(b.id)).toMatchObject({ entries: 1, consents: 1, auth_users: 1 });
  });

  it("is not callable by signed-in users or anon", async () => {
    const a = await newUser();
    expect((await a.client.rpc("delete_account", { p_user: a.id, p_session: a.sessionId })).error?.code).toBe("42501");
    expect((await anonClient().rpc("delete_account", { p_user: a.id, p_session: a.sessionId })).error?.code).toBe("42501");
    expect((await footprint(a.id)).auth_users).toBe(1);
  });
});
