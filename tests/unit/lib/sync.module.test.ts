import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDB } from "idb";
import { getMeta, listEntries, newId, putLocal, setMeta, wipeLocal, type EntryInput } from "../../../src/lib/db";
import { createFakeServer, createFakeSupabase, remote, type FakeServer, type FakeSupabase } from "./fakes";

const h = vi.hoisted(() => ({ allowed: true, sb: null as unknown }));
vi.mock("../../../src/lib/auth", () => ({ syncAllowed: () => h.allowed }));
vi.mock("../../../src/lib/supabase", () => ({ getSupabase: () => (h.sb as { client: unknown } | null)?.client ?? null, isServerConfigured: true }));

import { requestSync, setSyncPaused, startSync, syncNow, useSyncStatus } from "../../../src/lib/sync";

let server: FakeServer;
let sb: FakeSupabase;
const input = (over: Partial<EntryInput> = {}): EntryInput => ({ ts: Date.UTC(2026, 10, 20, 3), mood: 4, energy: 2, emotions: [], tags: [], note: "", ...over });
const online = (value: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(value);
/** Everything the real timers need for IndexedDB stays real; only the app's timers are faked. */
const fakeTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });

beforeEach(async () => {
  h.allowed = true;
  server = createFakeServer();
  server.seedSettings({ lang: "en", tz: "UTC", reminder_times: ["20:00"], skip_if_logged: true, tags: [], client_updated_at: "2026-01-01T00:00:00.000Z" });
  sb = createFakeSupabase(server);
  h.sb = sb;
  await wipeLocal();
  await setMeta("ownerId", "user-1");
  await setMeta("paused", false);
});
const stops: (() => void)[] = [];
const started = (stop: () => void) => { stops.push(stop); return stop; };
afterEach(async () => {
  // The service keeps module-level state (in-flight run, timers, backoff): leave it idle for the next test.
  stops.splice(0).forEach((stop) => stop());
  h.allowed = false;
  await setSyncPaused(false);
  await syncNow();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "locks");
});
/** The current published status. */
const status = () => renderHook(() => useSyncStatus()).result.current;
const rpcCount = () => sb.calls.rpc.filter((c) => c.fn === "sync_entries").length;

describe("syncNow gating", () => {
  it("makes no request at all and reports disabled while sync is not allowed, but still counts what is waiting", async () => {
    h.allowed = false;
    await putLocal(input()); await putLocal(input({ ts: Date.UTC(2026, 10, 21) }));
    const status = await syncNow();
    expect(status).toEqual({ state: "disabled", pending: 2, lastSyncedAt: null, errorCode: null, paused: false });
    expect(sb.calls.rest).toEqual([]);
  });

  it("is disabled in local-only mode (no client)", async () => {
    h.sb = null;
    expect((await syncNow()).state).toBe("disabled");
  });

  it("reports offline and sends nothing when the browser says it is offline", async () => {
    online(false);
    await putLocal(input());
    expect(await syncNow()).toMatchObject({ state: "offline", pending: 1, errorCode: null });
    expect(sb.calls.rest).toEqual([]);
  });

  it("syncs when allowed: pushes through the rpc, pulls, and reports idle", async () => {
    await putLocal(input({ note: "hi" }));
    const status = await syncNow();
    expect(status).toMatchObject({ state: "idle", pending: 0, errorCode: null });
    expect(status.lastSyncedAt).toBeGreaterThan(0);
    expect(sb.calls.rpc.map((c) => c.fn)).toEqual(["sync_entries"]);
    expect(server.live()).toHaveLength(1);
  });

  it("selects only the columns it needs", async () => {
    server.edit(newId(), { note: "x" }, Date.now());
    await syncNow();
    expect(sb.calls.rest).toContain("select:entries");
    expect(sb.calls.rest).toContain("select:user_settings");
  });
});

describe("pause is part of the status", () => {
  it("setSyncPaused(true) reports paused at once, and resuming clears it", async () => {
    await setSyncPaused(true);
    h.allowed = false;
    expect(await syncNow()).toMatchObject({ state: "disabled", paused: true });
    h.allowed = true;
    await setSyncPaused(false);
    expect(await syncNow()).toMatchObject({ state: "idle", paused: false });
  });

  it("startSync reads the stored choice, so a paused device reports paused from the first render", async () => {
    await setMeta("paused", true);
    h.allowed = false;
    const { result } = renderHook(() => useSyncStatus());
    started(startSync());
    await vi.waitFor(() => expect(result.current.paused).toBe(true));
    expect(result.current.state).toBe("disabled");
  });

  it("a disabled status that is not a pause says so", async () => {
    h.allowed = false;
    expect(await syncNow()).toMatchObject({ state: "disabled", paused: false });
  });
});

describe("pause is shared between tabs (PR-28, review N1)", () => {
  const pauseInAnotherTab = async (value: boolean) => {
    const other = await openDB("rasa");
    await other.put("meta", value, "paused"); // what setSyncPaused does in the tab that pauses; this tab hears nothing
    other.close();
  };

  it("a pause written by another tab stops this tab from sending, with no event", async () => {
    await pauseInAnotherTab(true);
    await putLocal(input({ note: "written after the pause" }));
    const status = await syncNow();
    expect(status.state).toBe("disabled");
    expect(sb.calls.rpc.filter((c) => c.fn === "sync_entries")).toHaveLength(0);
    expect(sb.calls.rest).not.toContain("select:entries");
    expect(status.paused).toBe(true);
    expect(server.live()).toHaveLength(0);
  });

  it("a pause that appears while a run is in flight stops the run before its next request", async () => {
    await putLocal(input());
    server.state.afterPush = async () => { server.state.afterPush = null; await pauseInAnotherTab(true); };
    const status = await syncNow();
    expect(status.state).toBe("disabled");
    expect(sb.calls.rest).not.toContain("select:entries");
  });

  it("a resume written by another tab is picked up at the next run", async () => {
    await setSyncPaused(true);
    await pauseInAnotherTab(false);
    h.allowed = true;
    expect(await syncNow()).toMatchObject({ state: "idle", paused: false });
  });

  it("a resume written by another tab is learned when the tab comes back to the foreground (no BroadcastChannel needed)", async () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    started(startSync());
    await setSyncPaused(true);
    expect(status().paused).toBe(true);
    await pauseInAnotherTab(false);
    h.allowed = false; // while paused the account module blocks every run, so only a direct read of the stored choice can learn the resume
    const heard = vi.fn();
    const on = (e: Event) => heard((e as CustomEvent).detail);
    addEventListener("rasa:sync-paused", on);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith(false));
    await vi.waitFor(() => expect(status().paused).toBe(false));
    removeEventListener("rasa:sync-paused", on);
  });

  it("a stored pause that cannot be read counts as paused: nothing is sent (PR-28)", async () => {
    const real = IDBObjectStore.prototype.get;
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
      if (this.name === "meta" && key === "paused") throw new Error("storage unreadable");
      return real.call(this, key);
    });
    await putLocal(input({ note: "waiting" }));
    const result = await syncNow();
    expect(result.state).toBe("disabled");
    expect(sb.calls.rpc.filter((c) => c.fn === "sync_entries")).toHaveLength(0);
  });

  it("this tab's own pause is not undone by its slow write (no flicker back to running)", async () => {
    const run = setSyncPaused(true);
    h.allowed = false;
    expect(await syncNow()).toMatchObject({ paused: true });
    await run;
    expect(status().paused).toBe(true);
  });

  it("a pause message from another tab updates the status here, and tells the rest of the app", async () => {
    const { result } = renderHook(() => useSyncStatus());
    started(startSync());
    const heard = vi.fn();
    const on = (e: Event) => heard((e as CustomEvent).detail);
    addEventListener("rasa:sync-paused", on);
    const other = new BroadcastChannel("rasa");
    await setMeta("paused", true); // the other tab stores its choice first, then announces it
    other.postMessage({ type: "sync-paused", paused: true });
    await vi.waitFor(() => expect(result.current.paused).toBe(true));
    expect(heard).toHaveBeenCalledWith(true);
    await setMeta("paused", false);
    other.postMessage({ type: "sync-paused", paused: false });
    await vi.waitFor(() => expect(result.current.paused).toBe(false));
    removeEventListener("rasa:sync-paused", on);
    other.close();
  });

  it("this tab announces its own pause to the others", async () => {
    const other = new BroadcastChannel("rasa");
    const got: unknown[] = [];
    other.onmessage = (e) => got.push(e.data);
    await setSyncPaused(true);
    await vi.waitFor(() => expect(got).toContainEqual({ type: "sync-paused", paused: true }));
    other.close();
  });

  it("pause, resume, and a run that was already going: the new run starts and the status does not stick (review R1)", async () => {
    await putLocal(input({ note: "pending" }));
    let once = true;
    server.state.afterPush = async () => {
      if (!once) return;
      once = false;
      await setSyncPaused(true);
      await setSyncPaused(false);
    };
    expect((await syncNow()).state).toBe("disabled");
    await vi.waitFor(() => expect(status().state).toBe("idle"));
    expect(status().paused).toBe(false);
    expect(sb.calls.rest).toContain("select:entries");
  });
});

describe("a run stops when it is no longer allowed", () => {
  it("pausing while the push is in flight sends nothing further and applies nothing", async () => {
    await putLocal(input({ note: "private" }));
    server.state.afterPush = async () => { await setSyncPaused(true); h.allowed = false; };
    const status = await syncNow();
    expect(status.state).toBe("disabled");
    expect(sb.calls.rest.filter((c) => c === "select:entries")).toEqual([]);
    expect(sb.calls.rest).not.toContain("select:user_settings");
  });

  it("an account change event cancels a running sync", async () => {
    await putLocal(input());
    server.state.afterPush = () => { dispatchEvent(new Event("rasa:auth-changed")); };
    const status = await syncNow();
    expect(status.state).toBe("disabled");
    expect(sb.calls.rest).not.toContain("select:entries");
  });

  it("the cancelled run does not schedule a retry", async () => {
    await putLocal(input());
    fakeTimers();
    server.state.afterPush = () => { dispatchEvent(new Event("rasa:auth-changed")); };
    await syncNow();
    const before = sb.calls.rest.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sb.calls.rest.length).toBe(before);
  });
});

describe("pause and resume while a run is in flight (review R1)", () => {
  it("resuming starts a fresh run instead of settling for the cancelled one", async () => {
    await putLocal(input({ note: "pending" }));
    let once = true;
    server.state.afterPush = async () => {
      if (!once) return;
      once = false;
      await setSyncPaused(true);
      h.allowed = false;
      h.allowed = true; // resumed before the old run noticed
      await setSyncPaused(false);
    };
    const first = await syncNow();
    expect(first.state).toBe("disabled"); // the old run was cancelled
    await vi.waitFor(() => expect(status().state).toBe("idle"));
    expect(sb.calls.rest).toContain("select:entries");
    expect(status().pending).toBe(0);
  });
});

describe("paging uses a quoted keyset filter (review R3)", () => {
  it("two rows with the same updated_at on a page boundary are both pulled through the real transport", async () => {
    const stamp = new Date(Date.UTC(2026, 11, 2)).toISOString();
    for (let i = 0; i < 499; i++) server.put(remote({ id: crypto.randomUUID() }), new Date(Date.UTC(2026, 11, 1) - i * 1000).toISOString());
    server.put(remote({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }), stamp);
    server.put(remote({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), stamp);
    await syncNow();
    expect((await listEntries()).map((e) => e.id)).toContain("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect((await listEntries()).length).toBe(501);
  });

  it("the or() filter quotes both timestamps and the id", async () => {
    const seen: string[] = [];
    const real = sb.client.from;
    vi.spyOn(sb.client, "from").mockImplementation(((table: string) => {
      const q = real(table) as unknown as { or: (e: string) => unknown };
      const or = q.or.bind(q);
      q.or = (e: string) => { seen.push(e); return or(e); };
      return q;
    }) as never);
    for (let i = 0; i < 501; i++) server.put(remote({ id: crypto.randomUUID() }), new Date(Date.UTC(2026, 11, 1) + i * 1000).toISOString());
    await syncNow();
    expect(seen.length).toBeGreaterThan(0);
    for (const expr of seen) expect(expr).toMatch(/^updated_at\.gt\."[^"]+",and\(updated_at\.eq\."[^"]+",id\.gt\."[^"]+"\)$/);
  });
});

describe("single flight", () => {
  it("callers that arrive while a sync runs share it", async () => {
    await putLocal(input());
    const [a, b] = await Promise.all([syncNow(), syncNow()]);
    expect(a).toBe(b);
    expect(sb.calls.rpc).toHaveLength(1);
  });

  it("runs inside the cross-tab lock when the browser has one", async () => {
    const request = vi.fn(async (_name: string, cb: () => Promise<unknown>) => cb());
    Object.defineProperty(navigator, "locks", { value: { request }, configurable: true });
    await syncNow();
    expect(request).toHaveBeenCalledWith("rasa-sync", expect.any(Function));
  });
});

describe("status hook", () => {
  it("re-renders with the new status after a sync", async () => {
    const { result } = renderHook(() => useSyncStatus());
    await putLocal(input());
    await act(async () => { await syncNow(); });
    expect(result.current).toMatchObject({ state: "idle", pending: 0 });
  });
});

describe("retry with backoff", () => {
  async function failingWith(status: number) {
    server.state.failure = { status };
    await putLocal(input());
    fakeTimers();
  }

  it("5 s, 30 s, 2 min, then 5 min while the server keeps failing; success resets it", async () => {
    server.state.failure = { status: 500 };
    await putLocal(input());
    fakeTimers();
    const pushes = rpcCount;
    await syncNow();
    expect(pushes()).toBe(1);
    for (const [wait, expected] of [[5_000, 2], [30_000, 3], [120_000, 4], [300_000, 5], [300_000, 6]] as const) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(pushes()).toBe(expected - 1);
      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => expect(pushes()).toBe(expected));
    }
    server.state.failure = null;
    await vi.advanceTimersByTimeAsync(300_000);
    await vi.waitFor(() => expect(rpcCount()).toBeGreaterThan(5));
    const before = pushes();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(pushes()).toBe(before); // idle again: no more retries
  });

  it.each([["401", 401, "auth_expired"], ["403", 403, "consent_required"]])("%s does not retry: it needs the user", async (_n, status, code) => {
    await failingWith(status);
    const result = await syncNow();
    expect(result.errorCode).toBe(code);
    const before = rpcCount();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(rpcCount()).toBe(before);
  });

  it("a 401 refreshes the session once and repeats the call before giving up", async () => {
    server.state.failure = { status: 401 };
    await putLocal(input());
    const result = await syncNow();
    expect(sb.client.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(rpcCount()).toBe(2);
    expect(result.errorCode).toBe("auth_expired");
  });
});

describe("requestSync", () => {
  it("waits 2 s and then runs once, however many writes asked for it", async () => {
    await putLocal(input());
    fakeTimers();
    requestSync(); requestSync();
    await vi.advanceTimersByTimeAsync(1000);
    requestSync();
    await vi.advanceTimersByTimeAsync(1999);
    expect(sb.calls.rpc).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(sb.calls.rpc).toHaveLength(1));
  });
});

describe("startSync", () => {
  const visible = (state: "visible" | "hidden") => vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  const rpcs = rpcCount;

  it("syncs at start, when the browser comes back online, when the tab becomes visible, and every 5 minutes while visible", async () => {
    fakeTimers();
    visible("visible");
    await putLocal(input());
    started(startSync());
    await vi.waitFor(() => expect(rpcs()).toBe(1)); // the start sync

    // Each trigger gets a fresh entry to send, and the previous run is allowed to finish first.
    const triggers: [string, () => void | Promise<unknown>][] = [
      ["online", () => { dispatchEvent(new Event("online")); }],
      ["visibilitychange", () => { document.dispatchEvent(new Event("visibilitychange")); }],
      ["the 5-minute interval", () => vi.advanceTimersByTimeAsync(5 * 60_000)],
    ];
    for (const [i, [name, trigger]] of triggers.entries()) {
      await syncNow();
      await putLocal(input({ ts: Date.UTC(2026, 10, 22 + i) }));
      const before = rpcs();
      await trigger();
      await vi.waitFor(() => expect(rpcs(), name).toBeGreaterThan(before));
    }
  });

  it("does not poll while the tab is hidden", async () => {
    fakeTimers();
    visible("hidden");
    const stop = started(startSync());
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(sb.calls.rest.length).toBeGreaterThan(0)); // the start sync
    await putLocal(input());
    const before = rpcs();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(rpcs()).toBe(before);
    stop();
  });

  it("stop() removes every listener and timer", async () => {
    fakeTimers();
    visible("visible");
    const stop = started(startSync());
    await vi.advanceTimersByTimeAsync(0);
    await syncNow();
    stop();
    sb.calls.rest.length = 0;
    await putLocal(input());
    dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sb.calls.rest).toEqual([]);
  });

  it("keeps the pending count current as entries change, even while sync is disabled", async () => {
    h.allowed = false;
    const { result } = renderHook(() => useSyncStatus());
    const stop = started(startSync());
    await act(async () => { await putLocal(input()); });
    await vi.waitFor(() => expect(result.current.pending).toBe(1));
    stop();
  });
});

describe("setSyncPaused (PR-28)", () => {
  it("stores the flag, announces it, and shows disabled while paused", async () => {
    const seen = vi.fn();
    addEventListener("rasa:sync-paused", seen);
    await setSyncPaused(true);
    removeEventListener("rasa:sync-paused", seen);
    expect(await getMeta("paused")).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
    expect((seen.mock.calls[0][0] as CustomEvent).detail).toBe(true);
    h.allowed = false; // what auth.syncAllowed() reports once the flag is set
    expect((await syncNow()).state).toBe("disabled");
  });

  it("resuming starts a sync", async () => {
    await putLocal(input());
    await setSyncPaused(false);
    await vi.waitFor(() => expect(sb.calls.rpc.map((c) => c.fn)).toContain("sync_entries"));
  });
});
