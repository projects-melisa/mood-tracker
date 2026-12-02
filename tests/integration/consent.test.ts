import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addPushSub, admin, assertOnlyTestUsers, cleanup, entry, fcm, footprint, giveConsent, newUser, syncPatiently, uuid, type TestUser } from "./setup.ts";

const DENIED = "42501";
const consentArgs = (over: Record<string, unknown> = {}) => ({
  p_consent_version: 1, p_notice_version: "2026-12-02", p_locale: "en", p_age_confirmed: true, p_settings: {}, ...over,
});

describe.skipIf(!process.env.RASA_IT)("consent enforced in the database (PR-01, 02, 05, 07, 08)", () => {
  beforeAll(assertOnlyTestUsers);
  afterAll(cleanup);

  describe("without consent (PR-01)", () => {
    let u: TestUser;
    beforeAll(async () => { u = await newUser(); });

    it("inserting an entry is refused", async () => {
      const { error } = await u.client.from("entries").insert(entry());
      expect(error?.code).toBe(DENIED);
    });

    it("sync_entries is refused with consent_required", async () => {
      const { error } = await u.client.rpc("sync_entries", { p_rows: [entry()] });
      expect(error?.code).toBe(DENIED);
      expect(error?.message).toBe("consent_required");
    });

    it("updating user_settings is refused even if a settings row exists", async () => {
      await admin.from("user_settings").insert({ user_id: u.id });
      const { error } = await u.client.from("user_settings").update({ lang: "id" }).eq("user_id", u.id);
      expect(error?.code).toBe(DENIED);
      await admin.from("user_settings").delete().eq("user_id", u.id);
    });

    it("nothing was written", async () => {
      expect(await footprint(u.id)).toMatchObject({ entries: 0, user_settings: 0, consents: 0 });
    });
  });

  describe("give_consent (PR-02, PR-08)", () => {
    let u: TestUser;
    beforeAll(async () => { u = await newUser(); });

    it("rejects an unconfirmed age (PR-08)", async () => {
      const { error } = await u.client.rpc("give_consent", consentArgs({ p_age_confirmed: false }));
      expect(error?.code).toBe("22023");
      expect(error?.message).toBe("age_not_confirmed");
    });

    it("rejects a consent version below the minimum (PR-07)", async () => {
      const { error } = await u.client.rpc("give_consent", consentArgs({ p_consent_version: 0 }));
      expect(error?.code).toBe("22023");
    });

    it("rejects a consent version the server does not know yet (D19)", async () => {
      const { error } = await u.client.rpc("give_consent", consentArgs({ p_consent_version: 999 }));
      expect(error?.code).toBe("22023");
      expect(error?.message).toBe("consent_version_unknown");
    });

    it.each(["x", "2026-12-2", "2026-12-02T00:00", "", "2026-12-02 "])("rejects the notice version %j", async (notice) => {
      const { error } = await u.client.rpc("give_consent", consentArgs({ p_notice_version: notice }));
      expect(error?.code).toBe("22023");
      expect(error?.message).toBe("notice_version_invalid");
    });

    it("writes nothing when it refuses", async () => {
      expect(await footprint(u.id)).toMatchObject({ consents: 0, user_settings: 0 });
    });

    it("rejects settings that are not a JSON object", async () => {
      const { error } = await u.client.rpc("give_consent", consentArgs({ p_settings: [1] }));
      expect(error?.code).toBe("22023");
    });

    it("has no parameter for the grant time, so the client cannot choose it (PR-02)", async () => {
      const { error } = await u.client.rpc("give_consent", { ...consentArgs(), p_granted_at: "2000-01-01T00:00:00Z" });
      expect(error).not.toBeNull();
      const { data } = await u.client.from("consents").select("*");
      expect(data).toEqual([]);
    });

    it("records consent with a server timestamp and creates settings from the client's values", async () => {
      const before = Date.now();
      const { error } = await u.client.rpc("give_consent", consentArgs({
        p_locale: "id",
        p_settings: { lang: "id", tz: "Asia/Jakarta", reminder_times: ["08:00", "20:30"], skip_if_logged: false, tags: [{ id: "x", label: "X", icon: "x" }] },
      }));
      expect(error).toBeNull();
      const { data: consents } = await u.client.from("consents").select("*");
      expect(consents).toHaveLength(1);
      expect(consents![0]).toMatchObject({ user_id: u.id, consent_version: 1, notice_version: "2026-12-02", locale: "id", age_confirmed: true, withdrawn_at: null });
      const granted = new Date(consents![0].granted_at).getTime();
      expect(Math.abs(granted - before)).toBeLessThan(120_000);
      const { data: settings } = await u.client.from("user_settings").select("*").single();
      expect(settings).toMatchObject({ lang: "id", tz: "Asia/Jakarta", reminder_times: ["08:00", "20:30"], skip_if_logged: false });
      expect(settings!.tags).toEqual([{ id: "x", label: "X", icon: "x" }]);
    });

    it("uploads no entries", async () => {
      expect((await footprint(u.id)).entries).toBe(0);
    });

    it("allows writing entries afterwards", async () => {
      const { error } = await syncPatiently(u.client, [entry()]);
      expect(error).toBeNull();
    });

    it("re-consent closes the previous consent and leaves exactly one active (PR-07)", async () => {
      await giveConsent(u, { lang: "en" });
      const { data } = await u.client.from("consents").select("withdrawn_at, granted_at").order("granted_at");
      expect(data).toHaveLength(2);
      expect(data![0].withdrawn_at).not.toBeNull();
      expect(data![1].withdrawn_at).toBeNull();
    });

    it("re-consent does not overwrite newer settings with older ones", async () => {
      const newer = new Date(Date.now() - 1000).toISOString();
      await u.client.from("user_settings").update({ lang: "id", client_updated_at: newer }).eq("user_id", u.id);
      await giveConsent(u, { lang: "en", client_updated_at: new Date(Date.now() - 86_400_000).toISOString() });
      const { data } = await u.client.from("user_settings").select("lang").single();
      expect(data?.lang).toBe("id");
    });
  });

  describe("settings validation", () => {
    let u: TestUser;
    beforeAll(async () => { u = await newUser(); await giveConsent(u); });
    const update = (patch: Record<string, unknown>) => u.client.from("user_settings").update(patch).eq("user_id", u.id);

    it("rejects an unknown time zone", async () => {
      expect((await update({ tz: "Mars/Olympus" })).error?.code).toBe("22023");
    });
    it.each([["25:00"], ["8:00"], ["08:60"], ["ab:cd"]])("rejects reminder time %s", async (t) => {
      expect((await update({ reminder_times: [t] })).error?.code).toBe("23514");
    });
    it("rejects more than 6 reminder times", async () => {
      expect((await update({ reminder_times: ["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00"] })).error?.code).toBe("23514");
    });
    it("rejects an unsupported language and a non-array tag list", async () => {
      expect((await update({ lang: "fr" })).error?.code).toBe("23514");
      expect((await update({ tags: { a: 1 } })).error?.code).toBe("23514");
    });
    it("accepts a valid update, clamps a future client_updated_at, and keeps user_id immutable", async () => {
      const { error } = await update({ reminder_times: ["07:30"], client_updated_at: "2099-01-01T00:00:00Z" });
      expect(error).toBeNull();
      const { data } = await u.client.from("user_settings").select("client_updated_at").single();
      expect(new Date(data!.client_updated_at).getTime()).toBeLessThan(Date.now() + 6 * 60_000);
      expect((await update({ user_id: uuid() })).error).not.toBeNull();
    });
  });

  describe("withdrawing consent (PR-05)", () => {
    let u: TestUser;
    beforeAll(async () => {
      u = await newUser();
      await giveConsent(u, { tz: "UTC", reminder_times: ["08:00"] });
      const live = entry();
      const gone = entry();
      await u.client.rpc("sync_entries", { p_rows: [live, gone, { ...gone, deleted_at: new Date().toISOString(), client_updated_at: new Date().toISOString() }] });
      await addPushSub(u.id, fcm());
      await admin.from("reminder_log").insert({ user_id: u.id, local_date: "2026-12-02", slot: "08:00", status: "claimed" });
      expect(await footprint(u.id)).toMatchObject({ entries: 2, user_settings: 1, push_subscriptions: 1, reminder_log: 1 });
    });

    it("erases entries (tombstones too), settings, devices and reminder log, and keeps the account", async () => {
      const { error } = await u.client.rpc("forget_my_data");
      expect(error).toBeNull();
      expect(await footprint(u.id)).toMatchObject({ entries: 0, user_settings: 0, push_subscriptions: 0, reminder_log: 0, auth_users: 1 });
    });

    it("marks the consent as withdrawn but keeps the proof", async () => {
      const { data } = await u.client.from("consents").select("withdrawn_at");
      expect(data).toHaveLength(1);
      expect(data![0].withdrawn_at).not.toBeNull();
    });

    it("refuses further writes", async () => {
      expect((await u.client.from("entries").insert(entry())).error?.code).toBe(DENIED);
      expect((await syncPatiently(u.client, [entry()])).error?.message).toBe("consent_required");
    });

    it("can consent again afterwards", async () => {
      await giveConsent(u);
      expect((await syncPatiently(u.client, [entry()])).error).toBeNull();
    });
  });

  describe("consent rows are capped per user per day (appsec F2)", () => {
    it("accepts 20 grants in 24 hours and refuses the 21st with consent_rate_limited", async () => {
      const u = await newUser();
      for (let i = 0; i < 20; i++) {
        const { error } = await u.client.rpc("give_consent", consentArgs());
        expect(error).toBeNull();
      }
      const { error } = await u.client.rpc("give_consent", consentArgs());
      expect(error?.code).toBe("P0001");
      expect(error?.message).toBe("consent_rate_limited");
      const { count } = await admin.from("consents").select("*", { count: "exact", head: true }).eq("user_id", u.id);
      expect(count).toBe(20);
    }, 120_000);
  });

  // Codex #4: a batch that started before the withdrawal must not land after it. Two real concurrent requests,
  // repeated: with the per-user lock the outcome is always "no entries after forget_my_data returned".
  describe("withdrawal is atomic with sync_entries and push registration (D19)", () => {
    it("never leaves entries behind when sync_entries races forget_my_data", async () => {
      const u = await newUser();
      for (let i = 0; i < 10; i++) {
        await giveConsent(u);
        const [sync, forget] = await Promise.all([
          u.client.rpc("sync_entries", { p_rows: Array.from({ length: 50 }, () => entry()) }),
          u.client.rpc("forget_my_data"),
        ]);
        expect(forget.error).toBeNull();
        if (sync.error) expect(sync.error.message).toBe("consent_required");
        const fp = await footprint(u.id);
        expect(fp).toMatchObject({ entries: 0, user_settings: 0 });
      }
    }, 120_000);

    it("never leaves a device behind when a registration races forget_my_data", async () => {
      const u = await newUser();
      for (let i = 0; i < 10; i++) {
        await giveConsent(u);
        const [reg, forget] = await Promise.all([
          admin.rpc("register_push_subscription", { p_user: u.id, p_endpoint: fcm(), p_p256dh: "A".repeat(87), p_auth: "A".repeat(22) }),
          u.client.rpc("forget_my_data"),
        ]);
        expect(forget.error).toBeNull();
        if (reg.error) expect(reg.error.message).toBe("consent_required");
        expect(await footprint(u.id)).toMatchObject({ push_subscriptions: 0 });
      }
    }, 120_000);

    it("forget_my_data also erases the per-user counters (quota, sync rate, test-push stamp)", async () => {
      const u = await newUser();
      await giveConsent(u);
      await syncPatiently(u.client, [entry()]);
      const endpoint = fcm();
      await admin.rpc("register_push_subscription", { p_user: u.id, p_endpoint: endpoint, p_p256dh: "A".repeat(87), p_auth: "A".repeat(22) });
      await admin.rpc("claim_push_test", { p_user: u.id, p_endpoint: endpoint, p_now: new Date().toISOString() });
      expect(await footprint(u.id)).toMatchObject({ entry_quota: 1, sync_rate: 1, push_test_state: 1 });
      expect((await u.client.rpc("forget_my_data")).error).toBeNull();
      expect(await footprint(u.id)).toMatchObject({ entries: 0, entry_quota: 0, sync_rate: 0, push_test_state: 0 });
    });

    it("keeps consent_active in step with the consents table", async () => {
      const u = await newUser();
      expect((await admin.rpc("consent_active", { p_user: u.id })).data).toBe(false);
      await giveConsent(u);
      expect((await admin.rpc("consent_active", { p_user: u.id })).data).toBe(true);
      await u.client.rpc("forget_my_data");
      expect((await admin.rpc("consent_active", { p_user: u.id })).data).toBe(false);
    });
  });
});
