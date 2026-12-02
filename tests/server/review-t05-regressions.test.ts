import { describe, expect, it } from "vitest";
import { FCM, goodSub, setup } from "./helpers.ts";

describe("t05 reviewer offline regressions", () => {
  // Adapted from the reviewer's repro: the API no longer reads consent with a table query. It asks consent_active() and
  // then registers through register_push_subscription(), which re-checks consent under the user lock. The withdrawal
  // therefore lands right after the API's own consent check, and the registration must still not recreate the row.
  it("does not recreate a subscription when consent is withdrawn after the lookup", async () => {
    const { db, call } = setup();
    db.signIn("t");
    db.consent();
    const originalRpc = db.rpc.bind(db);
    db.rpc = (fn: string, args: Record<string, unknown> = {}) => {
      const result = originalRpc(fn, args);
      if (fn === "consent_active") {
        // Simulate forget_my_data committing between the consent check and the registration.
        db.tables.user_settings = [];
        db.tables.push_subscriptions = [];
      }
      return result;
    };
    const res = await call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    expect(res.status).toBe(403);
    expect(db.tables.push_subscriptions).toHaveLength(0);
  });

  it("preserves the 60-second push-test rate limit across unsubscribe/resubscribe", async () => {
    const { db, call, sent } = setup();
    db.signIn("t");
    db.consent();
    const endpoint = { endpoint: FCM };
    const subscribe = () => call("POST", "/api/push/subscribe", { token: "t", body: goodSub() });
    const test = () => call("POST", "/api/push/test", { token: "t", body: endpoint });
    expect((await subscribe()).status).toBe(200);
    expect((await test()).status).toBe(200);
    expect((await call("POST", "/api/push/unsubscribe", { token: "t", body: endpoint })).status).toBe(200);
    expect((await subscribe()).status).toBe(200);
    // deps.now stays fixed: no time has passed since the first notification.
    const second = await test();
    expect({ status: second.status, notifications: sent.length }).toEqual({ status: 429, notifications: 1 });
  });
});
