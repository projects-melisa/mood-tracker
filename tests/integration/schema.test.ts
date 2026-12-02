import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, assertOnlyTestUsers, cleanup } from "./setup.ts";

// PR-12 (minimal schema) and PR-19 (RLS on every public table). Column lists mirror ARCHITECTURE.md §1.2.
const COLUMNS = {
  entries: ["user_id", "id", "ts", "mood", "energy", "emotions", "tags", "note", "client_updated_at", "deleted_at", "created_at", "updated_at"],
  user_settings: ["user_id", "lang", "tz", "reminder_times", "skip_if_logged", "tags", "client_updated_at", "updated_at"],
  consents: ["id", "user_id", "consent_version", "notice_version", "locale", "age_confirmed", "granted_at", "withdrawn_at"],
  push_subscriptions: ["id", "user_id", "endpoint", "p256dh", "auth", "created_at", "last_success_at", "failure_count", "last_test_at"],
  reminder_log: ["user_id", "local_date", "slot", "status", "claimed_at"],
};

describe.skipIf(!process.env.RASA_IT)("schema audit", () => {
  let audit: { tables_without_rls: string[]; columns: Record<string, string[]> };
  beforeAll(async () => {
    await assertOnlyTestUsers();
    const { data, error } = await admin.rpc("schema_audit");
    expect(error).toBeNull();
    audit = data;
  });
  afterAll(cleanup);

  it("every table in public has row level security enabled (PR-19)", () => {
    expect(audit.tables_without_rls).toEqual([]);
  });

  it("public holds exactly the documented tables and columns, with no IP, device, name or theme column (PR-12)", () => {
    expect(audit.columns).toEqual(COLUMNS);
    const all = Object.values(audit.columns).flat().join(" ");
    expect(all).not.toMatch(/\bip\b|ip_address|user_agent|device|name|theme|email/);
  });
});
