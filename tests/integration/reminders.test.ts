import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addPushSub, admin, anonClient, assertOnlyTestUsers, cleanup, entry, fcm, giveConsent, newUser, seedReminderUser, type TestUser } from "./setup.ts";

type Claim = { user_id: string; lang: string; local_date: string; slot: string };

describe.skipIf(!process.env.RASA_IT)("claim_due_reminders (ARCHITECTURE §5.2), fixed p_now", () => {
  let u: TestUser;
  const settings = (patch: Record<string, unknown>) => admin.from("user_settings").update(patch).eq("user_id", u.id);
  const claim = async (pNow: string, extra: Record<string, unknown> = {}) => {
    const { data, error } = await admin.rpc("claim_due_reminders", { p_now: pNow, ...extra });
    expect(error).toBeNull();
    return (data as Claim[]).filter((r) => r.user_id === u.id);
  };
  const logRows = async () => (await admin.from("reminder_log").select("local_date, slot, status").eq("user_id", u.id)).data ?? [];

  beforeAll(async () => {
    await assertOnlyTestUsers();
    u = await newUser();
    await giveConsent(u, { lang: "id", tz: "Asia/Jakarta", reminder_times: ["08:00"], skip_if_logged: true });
    await addPushSub(u.id, fcm());
  });
  beforeEach(async () => {
    await admin.from("reminder_log").delete().eq("user_id", u.id);
    await admin.from("entries").delete().eq("user_id", u.id);
    await settings({ tz: "Asia/Jakarta", reminder_times: ["08:00"], lang: "id", skip_if_logged: true });
  });
  afterAll(cleanup);

  describe("idempotency", () => {
    it("claims a slot once: the same p_now twice returns it only the first time", async () => {
      const now = "2026-12-02T01:00:00Z"; // 08:00 in Jakarta
      expect(await claim(now)).toEqual([{ user_id: u.id, lang: "id", local_date: "2026-12-02", slot: "08:00" }]);
      expect(await claim(now)).toEqual([]);
    });

    it("does not return the slot again later within the window", async () => {
      expect(await claim("2026-12-02T01:00:00Z")).toHaveLength(1);
      expect(await claim("2026-12-02T01:03:00Z")).toEqual([]);
      expect(await claim("2026-12-02T01:09:00Z")).toEqual([]);
    });

    it("two overlapping calls at once claim it exactly once", async () => {
      const calls = await Promise.all([1, 2, 3, 4].map(() => admin.rpc("claim_due_reminders", { p_now: "2026-12-02T01:00:00Z" })));
      const mine = calls.flatMap((c) => (c.data as Claim[]).filter((r) => r.user_id === u.id));
      expect(mine).toHaveLength(1);
    });

    it("claims the next day's slot separately", async () => {
      expect(await claim("2026-12-02T01:00:00Z")).toHaveLength(1);
      expect(await claim("2026-12-03T01:00:00Z")).toHaveLength(1);
    });
  });

  describe("window", () => {
    it("sends when cron is up to 10 minutes late", async () => {
      expect(await claim("2026-12-02T01:09:00Z")).toHaveLength(1);
    });
    it("skips a slot more than 10 minutes old rather than send a stale reminder", async () => {
      expect(await claim("2026-12-02T01:11:00Z")).toEqual([]);
    });
    it("does not send before the slot", async () => {
      expect(await claim("2026-12-02T00:59:00Z")).toEqual([]);
    });
    it("honours a custom window", async () => {
      expect(await claim("2026-12-02T01:30:00Z", { p_window: "45 minutes" })).toHaveLength(1);
    });
    it("honours p_limit", async () => {
      expect(await claim("2026-12-02T01:00:00Z", { p_limit: 0 })).toEqual([]);
    });
  });

  // Codex #7: the limit used to be applied before slots already claimed were excluded, so a few already-claimed
  // rows could starve every candidate behind them. Candidates here are five users of their own in Tokyo.
  describe("small repeated limits drain every candidate exactly once", () => {
    const NOW = "2026-12-02T00:31:00Z"; // 09:31 in Tokyo
    let ids: string[];
    const mine = (rows: Claim[] | null) => (rows ?? []).filter((r) => ids.includes(r.user_id));
    const logged = async () => (await admin.from("reminder_log").select("user_id").in("user_id", ids)).data?.length ?? 0;

    beforeAll(async () => {
      ids = [];
      for (const slot of ["09:10", "09:12", "09:14", "09:16", "09:18"]) ids.push(await seedReminderUser({ tz: "Asia/Tokyo", reminder_times: [slot] }));
    });

    it("p_limit 2, called repeatedly, returns all five once each and never the same twice", async () => {
      const seen: string[] = [];
      for (let i = 0; i < 6 && (await logged()) < 5; i++) {
        const { data, error } = await admin.rpc("claim_due_reminders", { p_now: NOW, p_window: "30 minutes", p_limit: 2 });
        expect(error).toBeNull();
        expect(mine(data).length).toBeLessThanOrEqual(2);
        seen.push(...mine(data).map((r) => r.user_id));
      }
      expect([...seen].sort()).toEqual([...ids].sort());
      expect(await logged()).toBe(5);
      const again = await admin.rpc("claim_due_reminders", { p_now: NOW, p_window: "30 minutes", p_limit: 2 });
      expect(mine(again.data)).toEqual([]);
    });

    it("serves the oldest slot first", async () => {
      await admin.from("reminder_log").delete().in("user_id", ids);
      const order: string[] = [];
      for (let i = 0; i < 5; i++) {
        const { data } = await admin.rpc("claim_due_reminders", { p_now: NOW, p_window: "30 minutes", p_limit: 1 });
        order.push(...mine(data).map((r) => r.slot));
      }
      expect(order).toEqual(["09:10", "09:12", "09:14", "09:16", "09:18"]);
    });
  });

  describe("time zones", () => {
    it.each([
      ["Asia/Jakarta (+7)", "Asia/Jakarta", "2026-12-02T01:00:00Z", "2026-12-02"],
      ["Asia/Makassar (+8)", "Asia/Makassar", "2026-12-02T00:00:00Z", "2026-12-02"],
      ["America/New_York, winter (-5)", "America/New_York", "2026-12-02T13:00:00Z", "2026-12-02"],
      ["America/New_York, summer (-4, DST)", "America/New_York", "2026-07-15T12:00:00Z", "2026-07-15"],
      ["Pacific/Chatham, winter (+12:45)", "Pacific/Chatham", "2026-06-14T19:15:00Z", "2026-06-15"],
      ["UTC", "UTC", "2026-12-02T08:00:00Z", "2026-12-02"],
    ])("%s", async (_n, tz, now, date) => {
      await settings({ tz });
      expect(await claim(now)).toEqual([{ user_id: u.id, lang: "id", local_date: date, slot: "08:00" }]);
    });

    it("does not claim at the UTC hour when the local hour differs", async () => {
      await settings({ tz: "Asia/Jakarta" });
      expect(await claim("2026-12-02T08:00:00Z")).toEqual([]);
    });

    it("crossing midnight: slot 23:58 seen at 00:03 local belongs to the previous local date", async () => {
      await settings({ reminder_times: ["23:58"] });
      expect(await claim("2026-12-02T17:03:00Z")).toEqual([{ user_id: u.id, lang: "id", local_date: "2026-12-02", slot: "23:58" }]);
    });

    it("a slot inside the hour skipped by spring-forward is not sent (documented)", async () => {
      await settings({ tz: "America/New_York", reminder_times: ["02:30"] });
      expect(await claim("2026-03-08T07:30:00Z")).toEqual([]);
      expect(await claim("2026-03-08T07:40:00Z")).toEqual([]);
    });

    // Codex #8: 02:55 does not exist in New York on 8 March 2026 (02:00 jumps to 03:00). At 03:04 EDT it was
    // inside the 10-minute window and used to be claimed.
    it("a slot that does not exist (New York 02:55 on 8 March) is never claimed, and nothing is logged for it", async () => {
      await settings({ tz: "America/New_York", reminder_times: ["02:55"] });
      expect(await claim("2026-03-08T07:04:00Z")).toEqual([]); // 03:04 EDT
      expect(await logRows()).toEqual([]);
    });

    it("the same slot on the day before and the day after the change is claimed normally", async () => {
      await settings({ tz: "America/New_York", reminder_times: ["02:55"] });
      expect(await claim("2026-03-07T07:56:00Z")).toHaveLength(1); // 02:56 EST
      expect(await claim("2026-03-09T06:56:00Z")).toHaveLength(1); // 02:56 EDT
    });

    // t08 F4: the window is measured in instants. 01:55 EST on 8 March 2026 is 06:55Z; a run at 07:03Z (03:03 EDT) is 8
    // minutes late, but the wall clock has moved an hour, which used to make the slot look 68 minutes old.
    it("a run a few minutes late on the night clocks go forward still finds the slot before the change", async () => {
      await settings({ tz: "America/New_York", reminder_times: ["01:55"] });
      expect(await claim("2026-03-08T07:03:00Z")).toHaveLength(1);
    });

    it("but a slot more than the window old in real time is still skipped across the change", async () => {
      await settings({ tz: "America/New_York", reminder_times: ["01:55"] });
      expect(await claim("2026-03-08T07:06:00Z")).toEqual([]); // 11 minutes after 06:55Z
    });

    it("a slot after the DST change on the same day is sent at the right instant", async () => {
      await settings({ tz: "America/New_York" });
      expect(await claim("2026-03-08T12:00:00Z")).toHaveLength(1); // 08:00 EDT
    });

    it("the repeated hour in autumn is sent once", async () => {
      await settings({ tz: "America/New_York", reminder_times: ["01:30"] });
      const first = await claim("2026-11-01T05:30:00Z"); // 01:30 EDT
      const second = await claim("2026-11-01T06:30:00Z"); // 01:30 EST
      expect(first.length + second.length).toBe(1);
    });
  });

  describe("skip when already logged (slots from 12:00)", () => {
    const logToday = (ts: string, over: Record<string, unknown> = {}) => admin.from("entries").insert({ user_id: u.id, ...entry({ ts, ...over }) });

    it("skips an afternoon slot when a live entry exists on that local date and records it as skipped", async () => {
      await settings({ reminder_times: ["18:00"] });
      await logToday("2026-12-02T03:00:00Z"); // 10:00 Jakarta
      expect(await claim("2026-12-02T11:00:00Z")).toEqual([]); // 18:00 Jakarta
      expect(await logRows()).toEqual([{ local_date: "2026-12-02", slot: "18:00", status: "skipped" }]);
    });

    it("still sends a morning slot when an entry exists", async () => {
      await logToday("2026-12-02T00:30:00Z");
      expect(await claim("2026-12-02T01:00:00Z")).toHaveLength(1);
    });

    it("sends an afternoon slot when the only entry is from yesterday", async () => {
      await settings({ reminder_times: ["18:00"] });
      await logToday("2026-12-01T03:00:00Z");
      expect(await claim("2026-12-02T11:00:00Z")).toHaveLength(1);
    });

    it("a deleted entry does not count", async () => {
      await settings({ reminder_times: ["18:00"] });
      await logToday("2026-12-02T03:00:00Z", { deleted_at: "2026-12-02T04:00:00Z" });
      expect(await claim("2026-12-02T11:00:00Z")).toHaveLength(1);
    });

    it("the local day boundary follows the user's zone, not UTC", async () => {
      await settings({ reminder_times: ["18:00"] });
      await logToday("2026-12-01T20:00:00Z"); // 03:00 on 2 Dec in Jakarta: counts for 2 Dec
      expect(await claim("2026-12-02T11:00:00Z")).toEqual([]);
    });

    it("skip_if_logged = false sends regardless", async () => {
      await settings({ reminder_times: ["18:00"], skip_if_logged: false });
      await logToday("2026-12-02T03:00:00Z");
      expect(await claim("2026-12-02T11:00:00Z")).toHaveLength(1);
    });
  });

  describe("eligibility", () => {
    it("does nothing for a user with no push subscription, and leaves no log row", async () => {
      await admin.from("push_subscriptions").delete().eq("user_id", u.id);
      expect(await claim("2026-12-02T01:00:00Z")).toEqual([]);
      expect(await logRows()).toEqual([]);
      await addPushSub(u.id, fcm());
    });

    it("does nothing for a user with no reminder times", async () => {
      await settings({ reminder_times: [] });
      expect(await claim("2026-12-02T01:00:00Z")).toEqual([]);
    });

    it("does nothing once consent is withdrawn", async () => {
      await admin.from("consents").update({ withdrawn_at: new Date().toISOString() }).eq("user_id", u.id);
      expect(await claim("2026-12-02T01:00:00Z")).toEqual([]);
      await admin.from("consents").update({ withdrawn_at: null }).eq("user_id", u.id);
    });

    it("claims several slots of one user in the same call", async () => {
      await settings({ reminder_times: ["08:00", "08:05"] });
      expect((await claim("2026-12-02T01:06:00Z")).map((r) => r.slot).sort()).toEqual(["08:00", "08:05"]);
    });
  });

  it("is callable by the service role only", async () => {
    expect((await anonClient().rpc("claim_due_reminders", {})).error?.code).toBe("42501");
    expect((await u.client.rpc("claim_due_reminders", {})).error?.code).toBe("42501");
  });
});
