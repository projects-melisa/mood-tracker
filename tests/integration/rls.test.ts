import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addPushSub, admin, anonClient, assertOnlyTestUsers, cleanup, entry, fcm, giveConsent, newUser, syncPatiently, uuid, type TestUser } from "./setup.ts";

const DENIED = "42501";

describe.skipIf(!process.env.RASA_IT)("RLS: user isolation and anon (ARCHITECTURE §1.5)", () => {
  let a: TestUser;
  let b: TestUser;
  let aEntry: string;
  let bEntry: string;
  let bSubEndpoint: string;

  beforeAll(async () => {
    await assertOnlyTestUsers();
    a = await newUser();
    b = await newUser();
    await giveConsent(a, { lang: "en" });
    await giveConsent(b, { lang: "id" });
    aEntry = uuid();
    bEntry = uuid();
    const ra = await syncPatiently(a.client, [entry({ id: aEntry, note: "a-secret" })]);
    const rb = await syncPatiently(b.client, [entry({ id: bEntry, note: "b-secret" })]);
    expect(ra.error).toBeNull();
    expect(rb.error).toBeNull();
    bSubEndpoint = fcm();
    await addPushSub(b.id, bSubEndpoint);
    await addPushSub(a.id, fcm());
  });
  afterAll(cleanup);

  describe("entries", () => {
    it("a user sees only their own rows", async () => {
      const { data, error } = await a.client.from("entries").select("id, note");
      expect(error).toBeNull();
      expect(data).toEqual([{ id: aEntry, note: "a-secret" }]);
    });

    it("cannot read another user's row even by id", async () => {
      const { data, error } = await a.client.from("entries").select("*").eq("id", bEntry);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });

    it("cannot update another user's row", async () => {
      const { data, error } = await a.client.from("entries").update({ note: "hacked" }).eq("id", bEntry).select();
      expect(error?.code).toBe(DENIED);
      expect(data).toBeNull();
      const { data: row } = await admin.from("entries").select("note").eq("user_id", b.id).eq("id", bEntry).single();
      expect(row?.note).toBe("b-secret");
    });

    it("cannot delete another user's row", async () => {
      expect((await a.client.from("entries").delete().eq("id", bEntry)).error?.code).toBe(DENIED);
      const { count } = await admin.from("entries").select("*", { count: "exact", head: true }).eq("user_id", b.id).eq("id", bEntry);
      expect(count).toBe(1);
    });

    it("cannot insert a row for another user", async () => {
      const { error } = await a.client.from("entries").insert({ ...entry(), user_id: b.id });
      expect(error?.code).toBe(DENIED);
    });

    it("cannot hand its own row to another user", async () => {
      const { error } = await a.client.from("entries").update({ user_id: b.id }).eq("id", aEntry);
      expect(error).not.toBeNull();
      const { data } = await admin.from("entries").select("user_id").eq("id", aEntry).single();
      expect(data?.user_id).toBe(a.id);
    });

    // D19: entries change only through sync_entries (last-writer-wins, tombstones, quota, consent lock).
    it("has no direct INSERT, UPDATE or DELETE even on its own rows", async () => {
      expect((await a.client.from("entries").insert(entry())).error?.code).toBe(DENIED);
      expect((await a.client.from("entries").update({ note: "mine" }).eq("id", aEntry)).error?.code).toBe(DENIED);
      expect((await a.client.from("entries").delete().eq("id", aEntry)).error?.code).toBe(DENIED);
      const { data } = await admin.from("entries").select("note").eq("user_id", a.id).eq("id", aEntry).single();
      expect(data?.note).toBe("a-secret");
    });

    it("keeps no INSERT, UPDATE or DELETE policy and grant for the client role", async () => {
      const { data, error } = await admin.rpc("schema_audit");
      expect(error).toBeNull();
      const audit = data as { entries_client_privileges: string[]; entries_policies: string[] };
      expect(audit.entries_client_privileges).toEqual(["SELECT"]);
      expect(audit.entries_policies).toEqual(["SELECT"]);
    });
  });

  describe("function privileges (appsec N2)", () => {
    it("no function in public is executable by anon, and signed-in users run exactly three", async () => {
      const { data, error } = await admin.rpc("schema_audit");
      expect(error).toBeNull();
      const audit = data as { public_functions_executable_by_anon: string[]; public_functions_executable_by_authenticated: string[] };
      expect(audit.public_functions_executable_by_anon).toEqual([]);
      expect(audit.public_functions_executable_by_authenticated).toEqual(["forget_my_data", "give_consent", "sync_entries"]);
    });

    it("functions created later are not executable by PUBLIC unless a migration says so", async () => {
      const { data } = await admin.rpc("schema_audit");
      expect((data as { new_functions_public_execute_by_default: boolean }).new_functions_public_execute_by_default).toBe(false);
    });
  });

  describe("user_settings", () => {
    it("a user sees only their own settings", async () => {
      const { data } = await a.client.from("user_settings").select("user_id, lang");
      expect(data).toEqual([{ user_id: a.id, lang: "en" }]);
    });

    it("cannot update or delete another user's settings", async () => {
      await a.client.from("user_settings").update({ lang: "en" }).eq("user_id", b.id);
      await a.client.from("user_settings").delete().eq("user_id", b.id);
      const { data } = await admin.from("user_settings").select("lang").eq("user_id", b.id).single();
      expect(data?.lang).toBe("id");
    });

    it("cannot insert settings directly (only give_consent creates the row)", async () => {
      const c = await newUser();
      const { error } = await c.client.from("user_settings").insert({ user_id: c.id });
      expect(error?.code).toBe(DENIED);
    });
  });

  describe("consents", () => {
    it("a user reads only their own consent rows", async () => {
      const { data } = await a.client.from("consents").select("user_id");
      expect(data).toEqual([{ user_id: a.id }]);
    });

    it("cannot insert, update or delete consent rows", async () => {
      const ins = await a.client.from("consents").insert({ user_id: a.id, consent_version: 1, notice_version: "x", locale: "en", age_confirmed: true });
      const upd = await a.client.from("consents").update({ withdrawn_at: null }).eq("user_id", a.id);
      const del = await a.client.from("consents").delete().eq("user_id", a.id);
      for (const r of [ins, upd, del]) expect(r.error?.code).toBe(DENIED);
    });
  });

  describe("push_subscriptions", () => {
    it("a user sees only their own device rows, and only id, created_at, last_success_at", async () => {
      const { data, error } = await a.client.from("push_subscriptions").select("id, created_at, last_success_at");
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      expect(Object.keys(data![0]).sort()).toEqual(["created_at", "id", "last_success_at"]);
    });

    it.each(["endpoint", "p256dh", "auth", "user_id", "*"])("cannot read column %s (PR-25)", async (col) => {
      const { error } = await a.client.from("push_subscriptions").select(col);
      expect(error?.code).toBe(DENIED);
    });

    it("cannot insert, update or delete subscriptions", async () => {
      const ins = await a.client.from("push_subscriptions").insert({ user_id: a.id, endpoint: fcm(), p256dh: "A".repeat(87), auth: "A".repeat(22) });
      const upd = await a.client.from("push_subscriptions").update({ failure_count: 0 }).eq("endpoint", bSubEndpoint);
      const del = await a.client.from("push_subscriptions").delete().eq("endpoint", bSubEndpoint);
      for (const r of [ins, upd, del]) expect(r.error?.code).toBe(DENIED);
    });
  });

  it("reminder_log is invisible and unwritable for users", async () => {
    const sel = await a.client.from("reminder_log").select("*");
    const ins = await a.client.from("reminder_log").insert({ user_id: a.id, local_date: "2026-12-02", slot: "08:00", status: "claimed" });
    expect(sel.error?.code).toBe(DENIED);
    expect(ins.error?.code).toBe(DENIED);
  });

  describe("anon", () => {
    it.each(["entries", "user_settings", "consents", "push_subscriptions", "reminder_log"])("cannot read %s", async (table) => {
      const { data, error } = await anonClient().from(table).select("*");
      expect(error?.code).toBe(DENIED);
      expect(data).toBeNull();
    });

    it("cannot write entries", async () => {
      const { error } = await anonClient().from("entries").insert({ ...entry(), user_id: a.id });
      expect(error?.code).toBe(DENIED);
    });

    it.each([
      ["sync_entries", { p_rows: [] }],
      ["give_consent", { p_consent_version: 1, p_notice_version: "x", p_locale: "en", p_age_confirmed: true, p_settings: {} }],
      ["forget_my_data", {}],
      ["claim_due_reminders", {}],
      ["delete_account", { p_user: uuid(), p_session: uuid() }],
      ["purge_old", {}],
      ["purge_old", { p_now: "2030-01-01T00:00:00Z" }],
      ["account_footprint", { p_user: uuid() }],
      ["schema_audit", {}],
      ["consent_active", { p_user: uuid() }],
      ["register_push_subscription", { p_user: uuid(), p_endpoint: "https://fcm.googleapis.com/x", p_p256dh: "A".repeat(87), p_auth: "A".repeat(22) }],
      ["claim_push_test", { p_user: uuid(), p_endpoint: "https://fcm.googleapis.com/x", p_now: "2030-01-01T00:00:00Z" }],
    ])("cannot call rpc %s", async (fn, args) => {
      const { error } = await anonClient().rpc(fn, args);
      expect(error?.code).toBe(DENIED);
    });
  });

  describe("signed-in users cannot call service-only functions", () => {
    it.each([
      ["claim_due_reminders", {}],
      ["delete_account", () => ({ p_user: b.id, p_session: uuid() })],
      ["purge_old", {}],
      ["purge_old", { p_now: "2030-01-01T00:00:00Z" }],
      ["account_footprint", () => ({ p_user: b.id })],
      ["schema_audit", {}],
      ["consent_active", () => ({ p_user: b.id })],
      ["register_push_subscription", () => ({ p_user: b.id, p_endpoint: "https://fcm.googleapis.com/x", p_p256dh: "A".repeat(87), p_auth: "A".repeat(22) })],
      ["claim_push_test", () => ({ p_user: b.id, p_endpoint: "https://fcm.googleapis.com/x", p_now: "2030-01-01T00:00:00Z" })],
    ] as const)("%s", async (fn, args) => {
      const { error } = await a.client.rpc(fn, typeof args === "function" ? args() : args);
      expect(error?.code).toBe(DENIED);
    });
  });
});
