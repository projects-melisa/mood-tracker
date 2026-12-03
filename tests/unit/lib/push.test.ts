import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disablePush, enablePush, isIos, isStandalone, pushState, PushError, registerSW, startPushDeviceSync, testPush } from "../../../src/lib/push";

const h = vi.hoisted(() => ({
  prefs: { reminderTimes: ["20:00"], skipIfLogged: true } as { reminderTimes: string[]; skipIfLogged: boolean },
  entries: [] as { ts: number }[],
}));
vi.mock("../../../src/lib/prefs", () => ({ getPrefs: () => h.prefs }));
vi.mock("../../../src/lib/db", () => ({ listEntries: async () => h.entries }));

const KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSKzKYp-6IUTu1YVjMBOGrTSGcWLzCwlIg";
type Sub = { endpoint: string; toJSON: () => unknown; unsubscribe: ReturnType<typeof vi.fn> };
const mkSub = (endpoint = "https://fcm.googleapis.com/fcm/send/abc"): Sub => ({
  endpoint,
  toJSON: () => ({ endpoint, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }),
  unsubscribe: vi.fn(async () => true),
});

let current: Sub | null;
let subscribe: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;
let permission: NotificationPermission;
let requestPermission: ReturnType<typeof vi.fn>;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function installBrowser() {
  subscribe = vi.fn(async () => (current = mkSub()));
  const registration = { active: {}, pushManager: { getSubscription: vi.fn(async () => current), subscribe } };
  Object.defineProperty(navigator, "serviceWorker", { value: { ready: Promise.resolve(registration), register: vi.fn(async () => registration), getRegistration: vi.fn(async () => registration) }, configurable: true });
  Object.defineProperty(window, "PushManager", { value: class {}, configurable: true });
  requestPermission = vi.fn(async () => { permission = permission === "default" ? "granted" : permission; return permission; });
  const notification = function () {};
  Object.defineProperty(notification, "requestPermission", { value: requestPermission });
  Object.defineProperty(notification, "permission", { get: () => permission });
  Object.defineProperty(window, "Notification", { value: notification, configurable: true });
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
}

beforeEach(() => {
  current = null;
  permission = "default";
  h.prefs = { reminderTimes: ["20:00"], skipIfLogged: true };
  h.entries = [];
  localStorage.clear();
  installBrowser();
  fetchMock = vi.fn(async (url: string) => (url === "/api/push/key" ? json(200, { publicKey: KEY }) : json(200, { id: "dev-1", created: true, ok: true })));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ["serviceWorker", "PushManager", "Notification"]) Reflect.deleteProperty(k === "serviceWorker" ? navigator : window, k);
  Reflect.deleteProperty(navigator, "standalone");
});

const calls = (path: string) => fetchMock.mock.calls.filter(([u]) => u === path);
const bodyOf = (path: string, i = 0) => JSON.parse((calls(path)[i][1] as RequestInit).body as string);
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const uaIos = () => vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Safari/604.1");

describe("platform helpers", () => {
  it("isIos recognises iPhone and iPadOS in desktop mode", () => {
    expect(isIos()).toBe(false);
    uaIos();
    expect(isIos()).toBe(true);
    vi.restoreAllMocks();
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    Object.defineProperty(navigator, "maxTouchPoints", { value: 5, configurable: true });
    expect(isIos()).toBe(true);
    Reflect.deleteProperty(navigator, "maxTouchPoints");
  });

  it("isStandalone reads display-mode and the iOS flag, and survives a missing matchMedia", () => {
    expect(isStandalone()).toBe(false);
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    expect(isStandalone()).toBe(true);
    Reflect.deleteProperty(navigator, "standalone");
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("standalone") }));
    expect(isStandalone()).toBe(true);
  });
});

describe("registerSW", () => {
  it("registers /sw.js at the root scope", async () => {
    const reg = await registerSW();
    expect(reg).not.toBeNull();
    expect(navigator.serviceWorker.register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
  });
  it("returns null without service worker support, and when registering fails", async () => {
    vi.spyOn(navigator.serviceWorker, "register").mockRejectedValueOnce(new Error("blocked"));
    expect(await registerSW()).toBeNull();
    Reflect.deleteProperty(navigator, "serviceWorker");
    expect(await registerSW()).toBeNull();
  });
});

describe("pushState", () => {
  it("unsupported without the APIs; ios-needs-install on iOS outside the Home Screen app", async () => {
    Reflect.deleteProperty(window, "PushManager");
    expect(await pushState()).toBe("unsupported");
    uaIos();
    expect(await pushState()).toBe("ios-needs-install");
  });
  it("needs no account: a signed-out device can turn reminders on", async () => {
    permission = "default";
    expect(await pushState()).toBe("off");
  });
  it("denied, off, on", async () => {
    permission = "denied";
    expect(await pushState()).toBe("denied");
    permission = "granted";
    expect(await pushState()).toBe("off");
    current = mkSub();
    expect(await pushState()).toBe("on");
    permission = "default"; // a subscription without permission (reset in the browser) shows nothing
    expect(await pushState()).toBe("off");
  });
});

describe("enablePush", () => {
  it("asks permission first, subscribes with the server key, and registers this device without any account", async () => {
    await enablePush();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    const opts = subscribe.mock.calls[0][0] as { userVisibleOnly: boolean; applicationServerKey: Uint8Array };
    expect(opts.userVisibleOnly).toBe(true);
    expect(opts.applicationServerKey).toBeInstanceOf(Uint8Array);
    expect(opts.applicationServerKey.length).toBe(65);
    const [, init] = calls("/api/push/subscribe")[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(await pushState()).toBe("on");
  });

  it("sends the subscription with this device's times, time zone and skip setting", async () => {
    h.prefs = { reminderTimes: ["08:00", "20:30"], skipIfLogged: false };
    await enablePush();
    const sub = current!.toJSON() as { endpoint: string; keys: unknown };
    expect(bodyOf("/api/push/subscribe")).toEqual({
      subscription: { endpoint: sub.endpoint, keys: sub.keys }, tz: zone, times: ["08:00", "20:30"], skipIfLogged: false, lastCheckin: null,
    });
  });

  it("sends the local date of the newest check-in only while 'skip if logged' is on", async () => {
    h.entries = [{ ts: new Date(2026, 11, 1, 9).getTime() }, { ts: new Date(2026, 11, 3, 7, 30).getTime() }];
    await enablePush();
    expect(bodyOf("/api/push/subscribe").lastCheckin).toBe("2026-12-03");
  });

  it("reuses an existing browser subscription", async () => {
    current = mkSub("https://web.push.apple.com/x");
    permission = "granted";
    await enablePush();
    expect(subscribe).not.toHaveBeenCalled();
    expect(bodyOf("/api/push/subscribe").subscription.endpoint).toBe("https://web.push.apple.com/x");
  });

  it("denied: the user refuses the prompt, or already blocked it", async () => {
    permission = "denied";
    await expect(enablePush()).rejects.toMatchObject({ code: "denied" });
    expect(fetchMock).not.toHaveBeenCalled();
    permission = "default";
    requestPermission.mockImplementationOnce(async () => (permission = "denied"));
    await expect(enablePush()).rejects.toBeInstanceOf(PushError);
  });

  it("offline: before any request", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    await expect(enablePush()).rejects.toMatchObject({ code: "offline" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a network failure is offline", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(enablePush()).rejects.toMatchObject({ code: "offline" });
  });

  it.each([
    [422, "endpoint_not_allowed", "endpoint_not_allowed"],
    [409, "subscription_limit", "subscription_limit"],
    [429, "rate_limited", "rate_limited"],
    [403, "forbidden", "server"],
    [502, "push_failed", "server"],
    [500, "internal", "server"],
    [400, "bad_request", "server"],
  ])("server answer %i %s maps to %s, and the new browser subscription is rolled back", async (status, code, expected) => {
    fetchMock.mockImplementation(async (url: string) => (url === "/api/push/key" ? json(200, { publicKey: KEY }) : json(status, { error: { code } })));
    await expect(enablePush()).rejects.toMatchObject({ code: expected });
    expect(current).not.toBeNull();
    expect(current!.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("a refused registration keeps a subscription that existed before", async () => {
    current = mkSub();
    permission = "granted";
    fetchMock.mockImplementation(async (url: string) => (url === "/api/push/key" ? json(200, { publicKey: KEY }) : json(409, { error: { code: "subscription_limit" } })));
    await expect(enablePush()).rejects.toMatchObject({ code: "subscription_limit" });
    expect(current.unsubscribe).not.toHaveBeenCalled();
  });

  it("replaces an old subscription the push service refuses (another server key), once", async () => {
    const old = (current = mkSub("https://fcm.googleapis.com/fcm/send/old"));
    permission = "granted";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/push/key") return json(200, { publicKey: KEY });
      const endpoint = JSON.parse(init!.body as string).subscription.endpoint as string;
      return endpoint.endsWith("/old") ? json(502, { error: { code: "push_failed" } }) : json(200, { id: "dev-2", created: true });
    });
    await enablePush();
    expect(old.unsubscribe).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(calls("/api/push/subscribe")).toHaveLength(2);
    expect(await pushState()).toBe("on");
  });

  it("a missing server key is a server error", async () => {
    fetchMock.mockImplementation(async () => json(500, { error: { code: "server_misconfigured" } }));
    await expect(enablePush()).rejects.toMatchObject({ code: "server" });
  });
});

describe("without a registered service worker", () => {
  const noWorker = () => {
    Object.defineProperty(navigator, "serviceWorker", {
      value: { register: vi.fn().mockRejectedValue(new Error("sw.js unavailable")), getRegistration: vi.fn(async () => undefined), ready: new Promise(() => {}) },
      configurable: true,
    });
  };

  it("pushState settles: off", async () => {
    noWorker();
    expect(await pushState()).toBe("off");
  });
  it("disablePush and testPush settle at once", async () => {
    noWorker();
    await expect(disablePush()).resolves.toBeUndefined();
    await expect(testPush()).rejects.toMatchObject({ code: "server" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("enablePush registers first, and reports server when that fails", async () => {
    noWorker();
    permission = "granted";
    await expect(enablePush()).rejects.toMatchObject({ code: "server" });
  });
  it("enablePush gives up on a worker that never becomes active", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const registration = { active: null, pushManager: { getSubscription: async () => null, subscribe } };
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => registration, register: vi.fn(), ready: new Promise(() => {}) }, configurable: true });
    permission = "granted";
    const result = enablePush().then(() => "done", (e: PushError) => e.code);
    await vi.advanceTimersByTimeAsync(15_001);
    expect(await result).toBe("server");
    vi.useRealTimers();
  });
});

describe("disablePush", () => {
  it("tells the server and drops the browser subscription", async () => {
    current = mkSub();
    const sub = current;
    await disablePush();
    expect(bodyOf("/api/push/unsubscribe")).toEqual({ endpoint: sub.endpoint, auth: "a".repeat(22) });
    expect(sub.unsubscribe).toHaveBeenCalledTimes(1);
  });
  it("still drops the browser subscription when the server cannot be reached", async () => {
    current = mkSub();
    const sub = current;
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await disablePush();
    expect(sub.unsubscribe).toHaveBeenCalledTimes(1);
  });
  it("does nothing without a subscription", async () => {
    await disablePush();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("testPush", () => {
  it("asks the server to send a test to this device", async () => {
    current = mkSub();
    await testPush();
    expect(bodyOf("/api/push/test")).toEqual({ endpoint: current.endpoint, auth: "a".repeat(22) });
  });
  it("rate_limited, offline and server errors", async () => {
    current = mkSub();
    fetchMock.mockImplementationOnce(async () => json(429, { error: { code: "rate_limited" } }));
    await expect(testPush()).rejects.toMatchObject({ code: "rate_limited" });
    fetchMock.mockImplementationOnce(async () => json(502, { error: { code: "push_failed" } }));
    await expect(testPush()).rejects.toMatchObject({ code: "server" });
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    await expect(testPush()).rejects.toMatchObject({ code: "offline" });
  });
  it("without a subscription it fails instead of silently succeeding", async () => {
    await expect(testPush()).rejects.toMatchObject({ code: "server" });
  });
});

describe("startPushDeviceSync", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  afterEach(() => { vi.useRealTimers(); });
  const settle = () => vi.advanceTimersByTimeAsync(2000);

  it("sends the device's settings once when the app opens, and again only when they change", async () => {
    current = mkSub();
    permission = "granted";
    const stop = startPushDeviceSync();
    await settle();
    expect(calls("/api/push/subscribe")).toHaveLength(1);

    dispatchEvent(new Event("rasa:prefs-changed")); // nothing changed
    await settle();
    expect(calls("/api/push/subscribe")).toHaveLength(1);

    h.prefs = { reminderTimes: ["07:15"], skipIfLogged: true };
    dispatchEvent(new Event("rasa:prefs-changed"));
    await settle();
    expect(calls("/api/push/subscribe")).toHaveLength(2);
    expect(bodyOf("/api/push/subscribe", 1).times).toEqual(["07:15"]);

    h.entries = [{ ts: Date.now() }];
    dispatchEvent(new Event("rasa:entries-changed"));
    await settle();
    expect(calls("/api/push/subscribe")).toHaveLength(3);
    expect(bodyOf("/api/push/subscribe", 2).lastCheckin).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    stop();
  });

  it("always confirms once when the app opens, even when nothing changed since the last visit", async () => {
    current = mkSub();
    permission = "granted";
    const first = startPushDeviceSync();
    await settle();
    first();
    const again = startPushDeviceSync(); // the app opened again later
    await settle();
    expect(calls("/api/push/subscribe")).toHaveLength(2);
    again();
  });

  it("sends nothing without a subscription or without permission", async () => {
    permission = "granted";
    const stop = startPushDeviceSync();
    await settle();
    current = mkSub();
    permission = "default";
    dispatchEvent(new Event("rasa:prefs-changed"));
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    stop();
  });

  it("tries again after a failure on the next change", async () => {
    current = mkSub();
    permission = "granted";
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    const stop = startPushDeviceSync();
    await settle();
    dispatchEvent(new Event("online"));
    await settle();
    expect(calls("/api/push/subscribe")).toHaveLength(2);
    stop();
  });
});
