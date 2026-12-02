import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "../../fixtures/export-v1.json";

// The real modules, with VITE_SUPABASE_* empty: the app must work as a local-only tracker and never touch the network.
type Lib = {
  data: typeof import("../../../src/lib/data");
  db: typeof import("../../../src/lib/db");
  auth: typeof import("../../../src/lib/auth");
  sync: typeof import("../../../src/lib/sync");
  push: typeof import("../../../src/lib/push");
  supabase: typeof import("../../../src/lib/supabase");
};
let lib: Lib;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"] });
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
  fetchMock = vi.fn(async () => { throw new Error("network must not be used in local mode"); });
  vi.stubGlobal("fetch", fetchMock);
  lib = {
    data: await import("../../../src/lib/data"),
    db: await import("../../../src/lib/db"),
    auth: await import("../../../src/lib/auth"),
    sync: await import("../../../src/lib/sync"),
    push: await import("../../../src/lib/push"),
    supabase: await import("../../../src/lib/supabase"),
  };
  await lib.db.wipeLocal();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const input = { ts: Date.UTC(2026, 10, 20, 3), mood: 4 as const, energy: 2 as const, emotions: ["calm"], tags: ["work"], note: "local" };

describe("local-only mode (VITE_SUPABASE_* empty)", () => {
  it("is recognised: no client, auth unconfigured, sync not allowed", () => {
    expect(lib.supabase.isServerConfigured).toBe(false);
    expect(lib.supabase.getSupabase()).toBeNull();
    expect(lib.auth.getAuthState()).toMatchObject({ status: "unconfigured", consent: "unknown", localDecision: "none" });
    expect(lib.auth.syncAllowed()).toBe(false);
  });

  it("check-ins can be saved, read, edited and deleted", async () => {
    const saved = await lib.data.saveEntry(input);
    expect(await lib.db.listEntries()).toEqual([saved]);
    const edited = await lib.data.saveEntry({ ...input, id: saved.id, note: "edited" });
    expect(edited.updatedAt).toBeGreaterThan(saved.updatedAt);
    expect((await lib.db.listEntries())[0].note).toBe("edited");
    await lib.data.deleteEntry(saved.id);
    expect(await lib.db.listEntries()).toEqual([]);
    expect(await lib.db.outboxSize()).toBe(0); // a device-only entry has nothing to send
  });

  it("import, export and wiping the device all work", async () => {
    const result = await lib.data.importFile(fixture);
    expect(result.imported).toBe(fixture.entries.length);
    const out = await lib.data.exportJson();
    expect(out).toMatchObject({ source: "device", version: 2, consents: [], pushDevices: [] });
    expect(out.entries).toHaveLength(fixture.entries.length);
    await lib.data.wipeDevice();
    expect(await lib.db.listEntries()).toEqual([]);
  });

  it("sync is disabled and never makes a request, even when asked repeatedly and with timers running", async () => {
    const stop = lib.sync.startSync();
    lib.sync.requestSync();
    const status = await lib.sync.syncNow();
    expect(status.state).toBe("disabled");
    await lib.data.saveEntry(input);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("push and account actions fail with a code instead of throwing from the platform", async () => {
    expect(await lib.push.pushState()).not.toBe("on");
    await expect(lib.push.enablePush()).rejects.toMatchObject({ code: expect.stringMatching(/needs-account|denied/) });
    await expect(lib.auth.requestCode("me@example.com")).rejects.toMatchObject({ code: "unconfigured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("completing a sign-in link without a server reports an error and still removes the token from the URL", async () => {
    history.replaceState(null, "", "/?auth=link&token_hash=abc&type=email");
    expect(await lib.auth.completeLinkSignIn()).toBe("error");
    expect(location.search).toBe("");
  });
});
