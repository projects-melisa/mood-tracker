import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STRINGS } from "../../../src/i18n";
import { stampServiceWorker } from "../../../vite.config";

const SOURCE = readFileSync(join(import.meta.dirname, "../../../public/sw.js"), "utf8");
const ORIGIN = "https://rasa.example";

type Handler = (event: Record<string, unknown>) => void;
type Boot = { version?: string; precache?: string[]; badge?: boolean; maxActions?: number | null; chromium?: boolean; userAgent?: string; mobile?: boolean };
type Win = {
  url: string; postMessage: (m: unknown, ports?: MessagePort[]) => void; focus: () => Promise<unknown>;
  focused?: boolean; visibilityState?: "visible" | "hidden";
};
type Shown = { title: string; options: Record<string, unknown>; close: ReturnType<typeof vi.fn>; closed: boolean };

/** Runs sw.js the way a browser would: its own global, an in-memory Cache API, a scripted fetch. */
function boot({ version = "t1", precache = [], badge = true, maxActions = 2, chromium = false, userAgent, mobile = false }: Boot = {}) {
  const handlers = new Map<string, Handler>();
  const stores = new Map<string, Map<string, Response>>();
  const keyOf = (r: Request | string) => new URL(typeof r === "string" ? r : r.url, ORIGIN).pathname + new URL(typeof r === "string" ? r : r.url, ORIGIN).search;
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const s = stores.get(name)!;
    return {
      put: async (req: Request | string, res: Response) => { s.set(keyOf(req), res); },
      addAll: async (reqs: (Request | string)[]) => {
        const got = await Promise.all(reqs.map(async (r) => [r, await net(r)] as const));
        for (const [r, res] of got) if (!res.ok) throw new TypeError(`addAll ${keyOf(r)} ${res.status}`);
        for (const [r, res] of got) s.set(keyOf(r), res);
      },
    };
  };
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
    match: async (req: Request | string) => { for (const s of stores.values()) { const hit = s.get(keyOf(req)); if (hit) return hit.clone(); } return undefined; },
  };
  const net = vi.fn(async (_req: Request | string): Promise<Response> => new Response("net", { status: 200 }));
  const shown: Shown[] = [];
  const posted: unknown[] = [];
  const opened: string[] = [];
  const focus = vi.fn(async () => undefined);
  const windows: Win[] = [];
  const nav = { setAppBadge: vi.fn(async () => undefined), clearAppBadge: vi.fn(async () => undefined) };
  // Chromium's WorkerNavigator has userAgentData; WebKit's and Firefox's do not.
  const workerNav: Record<string, unknown> = badge ? nav : {};
  if (chromium) workerNav.userAgentData = { brands: [{ brand: "Chromium", version: "158" }], mobile, platform: mobile ? "Android" : "macOS" };
  if (userAgent) workerNav.userAgent = userAgent;
  const self: Record<string, unknown> = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    skipWaiting: vi.fn(async () => undefined),
    clients: {
      claim: vi.fn(async () => undefined),
      matchAll: async () => windows,
      openWindow: async (url: string) => { opened.push(url); },
    },
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => {
        // A notification with the same tag replaces the one before it, as in a browser.
        for (const n of shown) if (n.options.tag === options.tag) n.closed = true;
        const n: Shown = { title, options, closed: false, close: vi.fn(() => { n.closed = true; }) };
        shown.push(n);
      },
      getNotifications: async ({ tag }: { tag?: string } = {}) => shown.filter((n) => !n.closed && (tag === undefined || n.options.tag === tag)),
    },
    navigator: workerNav,
  };
  if (maxActions !== null) self.Notification = { maxActions };
  const source = stampServiceWorker(SOURCE, precache, version);
  // A worker resolves relative URLs against its own location, and a same-origin network answer has type "basic".
  class WorkerRequest extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) { super(typeof input === "string" ? new URL(input, ORIGIN).href : input, init); }
  }
  const fetchFromNetwork = async (req: Request | string) => {
    const res = await net(req);
    return Object.defineProperty(res, "type", { value: "basic" });
  };
  // Timers and Date go through the test's globals at call time, so fake timers reach the worker too.
  runInNewContext(source, {
    self, caches, fetch: fetchFromNetwork, Request: WorkerRequest, Response, URL, Promise, JSON, console, MessageChannel, Date,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  });

  const lifetimes = async (event: { waits: Promise<unknown>[] }) => { await Promise.all(event.waits); };
  const dispatch = async (type: string, extra: Record<string, unknown> = {}) => {
    const event: Record<string, unknown> & { waits: Promise<unknown>[] } = {
      waits: [], ...extra,
      waitUntil(p: Promise<unknown>) { event.waits.push(Promise.resolve(p)); },
    };
    handlers.get(type)!(event);
    await lifetimes(event);
    return event;
  };
  async function fetchEvent(url: string, init: { method?: string; mode?: string } = {}) {
    const request = Object.assign(new Request(url, { method: init.method ?? "GET" }), {});
    Object.defineProperty(request, "mode", { value: init.mode ?? "cors" });
    let response: Promise<Response> | undefined;
    const event: Record<string, unknown> & { waits: Promise<unknown>[] } = {
      request, waits: [],
      respondWith(p: Promise<Response>) { response = Promise.resolve(p); },
      waitUntil(p: Promise<unknown>) { event.waits.push(Promise.resolve(p)); },
    };
    handlers.get("fetch")!(event);
    const res = response ? await response : undefined;
    await Promise.all(event.waits);
    return res;
  }
  const push = (payload: unknown, raw?: string) =>
    dispatch("push", { data: payload === undefined ? null : { json: () => (raw !== undefined ? JSON.parse(raw) : payload), text: () => raw ?? JSON.stringify(payload) } });
  const click = (data: unknown, action = "") => {
    const closed = vi.fn();
    return dispatch("notificationclick", { action, notification: { close: closed, data } }).then(() => closed);
  };
  return { handlers, stores, caches, net, shown, posted, opened, focus, windows, nav, self, dispatch, fetchEvent, push, click };
}

const html = (status = 200, body = "<html>shell</html>") => new Response(body, { status, headers: { "Content-Type": "text/html" } });

describe("install and activate", () => {
  it("precaches the listed assets under a cache named for the version, then takes over", async () => {
    const sw = boot({ version: "abc", precache: ["/index.html", "/assets/app-1.js"] });
    sw.net.mockImplementation(async (r) => new Response(`body of ${typeof r === "string" ? r : r.url}`));
    await sw.dispatch("install");
    expect([...sw.stores.keys()]).toEqual(["rasa-abc"]);
    expect([...sw.stores.get("rasa-abc")!.keys()].sort()).toEqual(["/assets/app-1.js", "/index.html"]);
    expect(sw.self.skipWaiting).toHaveBeenCalled();
  });

  it("fetches the precache with cache: reload, so a stale HTTP cache cannot poison it", async () => {
    const sw = boot({ precache: ["/assets/app-1.js"] });
    await sw.dispatch("install");
    const req = sw.net.mock.calls[0][0] as Request;
    expect(req.cache).toBe("reload");
  });

  it("a failed asset fails the install, so the old worker keeps serving", async () => {
    const sw = boot({ precache: ["/assets/gone.js"] });
    sw.net.mockImplementation(async () => new Response("no", { status: 404 }));
    await expect(sw.dispatch("install")).rejects.toThrow();
    expect(sw.self.skipWaiting).not.toHaveBeenCalled();
  });

  it("activate removes caches of other versions (including the old rasa-v1) and leaves foreign caches alone", async () => {
    const sw = boot({ version: "new" });
    for (const n of ["rasa-v1", "rasa-old", "rasa-new", "other-app"]) await sw.caches.open(n);
    await sw.dispatch("activate");
    expect([...sw.stores.keys()].sort()).toEqual(["other-app", "rasa-new"]);
    expect((sw.self.clients as { claim: () => void }).claim).toBeDefined();
  });
});

describe("fetch", () => {
  it("ignores non-GET, API calls and other origins", async () => {
    const sw = boot();
    expect(await sw.fetchEvent(`${ORIGIN}/assets/a.js`, { method: "POST" })).toBeUndefined();
    expect(await sw.fetchEvent(`${ORIGIN}/api/push/key`)).toBeUndefined();
    expect(await sw.fetchEvent("https://fonts.gstatic.com/s/inter.woff2")).toBeUndefined();
    expect(await sw.fetchEvent("https://fonts.googleapis.com/css2?family=Inter")).toBeUndefined();
    expect(sw.net).not.toHaveBeenCalled();
  });

  it("navigation: network first, and a good page becomes the offline shell", async () => {
    const sw = boot({ version: "n" });
    sw.net.mockResolvedValue(html());
    const res = await sw.fetchEvent(`${ORIGIN}/?source=pwa`, { mode: "navigate" });
    expect(await res!.text()).toBe("<html>shell</html>");
    expect((await (await sw.caches.match("/index.html"))!.text())).toBe("<html>shell</html>");
  });

  it("navigation: a 404 or 500 is returned to the page but never replaces the cached shell", async () => {
    const sw = boot({ version: "n" });
    await (await sw.caches.open("rasa-n")).put("/index.html", html(200, "<html>good</html>"));
    for (const status of [404, 500, 503]) {
      sw.net.mockResolvedValue(html(status, `<html>${status}</html>`));
      const res = await sw.fetchEvent(`${ORIGIN}/`, { mode: "navigate" });
      expect(res!.status).toBe(status);
    }
    expect(await (await sw.caches.match("/index.html"))!.text()).toBe("<html>good</html>");
  });

  it("navigation: offline serves the cached shell, and a clear 503 when there is none", async () => {
    const sw = boot({ version: "n" });
    sw.net.mockRejectedValue(new TypeError("offline"));
    expect((await sw.fetchEvent(`${ORIGIN}/`, { mode: "navigate" }))!.status).toBe(503);
    await (await sw.caches.open("rasa-n")).put("/index.html", html(200, "<html>cached</html>"));
    const res = await sw.fetchEvent(`${ORIGIN}/anything`, { mode: "navigate" });
    expect(await res!.text()).toBe("<html>cached</html>");
  });

  it("assets: served from the cache without touching the network", async () => {
    const sw = boot({ version: "a" });
    await (await sw.caches.open("rasa-a")).put("/assets/app-1.js", new Response("js"));
    const res = await sw.fetchEvent(`${ORIGIN}/assets/app-1.js`);
    expect(await res!.text()).toBe("js");
    expect(sw.net).not.toHaveBeenCalled();
  });

  it("assets: a miss goes to the network and a good answer is kept; a failed one is not", async () => {
    const sw = boot({ version: "a" });
    sw.net.mockResolvedValueOnce(new Response("font", { status: 200 }));
    await sw.fetchEvent(`${ORIGIN}/assets/inter-latin-1.woff2`);
    expect(await sw.caches.match("/assets/inter-latin-1.woff2")).toBeDefined();
    sw.net.mockResolvedValueOnce(new Response("missing", { status: 404 }));
    const res = await sw.fetchEvent(`${ORIGIN}/assets/nope.js`);
    expect(res!.status).toBe(404);
    expect(await sw.caches.match("/assets/nope.js")).toBeUndefined();
  });

  it("icons and the manifest are cache first as well", async () => {
    const sw = boot({ version: "a" });
    await (await sw.caches.open("rasa-a")).put("/manifest.webmanifest", new Response("{}"));
    expect(await (await sw.fetchEvent(`${ORIGIN}/manifest.webmanifest`))!.text()).toBe("{}");
    expect(sw.net).not.toHaveBeenCalled();
  });

  it("other same-origin requests are left to the browser", async () => {
    const sw = boot();
    expect(await sw.fetchEvent(`${ORIGIN}/some/data.json`)).toBeUndefined();
  });
});

describe("push: a notification is always shown", () => {
  const payload = { title: "Waktunya check-in", body: "Sepuluh detik saja.", url: "/?checkin=1", tag: "checkin" };

  it("shows the server's text with the app's options: Indonesian, icon, badge mask, the send time, alert again", async () => {
    const sw = boot();
    const sentAt = Date.now() - 30_000;
    await sw.push({ ...payload, sentAt });
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0].title).toBe("Waktunya check-in");
    expect(sw.shown[0].options).toMatchObject({
      body: "Sepuluh detik saja.", tag: "checkin", renotify: true, lang: "id", timestamp: sentAt,
      icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", data: { url: "/?checkin=1" },
    });
    // Nothing a phone ignores or that nags: no vibration pattern (no effect on Android 8+), no sticky notification, no image.
    for (const k of ["silent", "vibrate", "requireInteraction", "image"]) expect(sw.shown[0].options, k).not.toHaveProperty(k);
    expect(sw.shown[0].closed).toBe(false);
  });

  it("test pushes keep their own tag", async () => {
    const sw = boot();
    await sw.push({ ...payload, tag: "test" });
    expect(sw.shown[0].options).toMatchObject({ tag: "test" });
  });

  it.each([
    ["no data at all", undefined, undefined],
    ["data that is not JSON", {}, "not json {"],
    ["JSON that is not an object", {}, "42"],
    ["JSON null", {}, "null"],
    ["an empty object", {}, "{}"],
    ["wrong field types", { title: 5, body: [], url: {}, tag: 9 }, undefined],
  ])("still shows a default notification for %s", async (_name, data, raw) => {
    const sw = boot();
    await sw.push(data, raw);
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0].title).toBeTruthy();
    expect(sw.shown[0].options).toMatchObject({ tag: "checkin", data: { url: "/?checkin=1" } });
    expect(typeof sw.shown[0].options.body).toBe("string");
  });

  it("limits text length, and takes only a same-origin path as the click target", async () => {
    const sw = boot();
    await sw.push({ title: "t".repeat(500), body: "b".repeat(2000), url: "https://evil.example/phish", tag: "checkin" });
    expect((sw.shown[0].title as string).length).toBe(120);
    expect((sw.shown[0].options.body as string).length).toBe(300);
    expect(sw.shown[0].options.data).toEqual({ url: "/?checkin=1" });
    await sw.push({ ...payload, url: `${ORIGIN}/?tab=insights` });
    expect(sw.shown[1].options.data).toEqual({ url: "/?tab=insights" });
    await sw.push({ ...payload, url: "//evil.example/x" });
    expect(sw.shown[2].options.data).toEqual({ url: "/?checkin=1" });
  });

  it("sets the app badge for a reminder when the browser supports it, not for a test push", async () => {
    const sw = boot();
    await sw.push(payload);
    expect(sw.nav.setAppBadge).toHaveBeenCalledWith(1);
    await sw.push({ ...payload, tag: "test" });
    expect(sw.nav.setAppBadge).toHaveBeenCalledTimes(1);
  });

  it("works where there is no Badging API, and when the badge call fails", async () => {
    const plain = boot({ badge: false });
    await plain.push(payload);
    expect(plain.shown).toHaveLength(1);
    const flaky = boot();
    flaky.nav.setAppBadge.mockRejectedValue(new Error("nope"));
    await flaky.push(payload);
    expect(flaky.shown).toHaveLength(1);
  });
});

describe("notificationclick", () => {
  it("closes the notification, clears the badge, and focuses an open tab with the target", async () => {
    const sw = boot();
    const postMessage = vi.fn(), focus = vi.fn(async () => undefined);
    sw.windows.push({ url: `${ORIGIN}/`, postMessage, focus });
    const closed = await sw.click({ url: "/?checkin=1" });
    expect(closed).toHaveBeenCalled();
    expect(postMessage).toHaveBeenCalledWith({ type: "open", url: `${ORIGIN}/?checkin=1&via=notification` });
    expect(focus).toHaveBeenCalled();
    expect(sw.nav.clearAppBadge).toHaveBeenCalled();
    expect(sw.opened).toEqual([]);
  });

  it("opens a window when the app is not open", async () => {
    const sw = boot();
    await sw.click({ url: "/?checkin=1" });
    expect(sw.opened).toEqual([`${ORIGIN}/?checkin=1&via=notification`]);
  });

  it("ignores a window of another origin, and a foreign or missing target", async () => {
    const sw = boot();
    sw.windows.push({ url: "https://other.example/", postMessage: vi.fn(), focus: vi.fn(async () => undefined) });
    await sw.click({ url: "https://evil.example/" });
    expect(sw.opened).toEqual([`${ORIGIN}/?checkin=1&via=notification`]);
    await sw.click(undefined);
    expect(sw.opened[1]).toBe(`${ORIGIN}/?checkin=1&via=notification`);
  });

  it("marks only a check-in address as tapped from a notification (D34); any other address opens as it is", async () => {
    const sw = boot();
    await sw.click({ url: "/?tab=history" });
    await sw.click({ url: "/" });
    expect(sw.opened).toEqual([`${ORIGIN}/?tab=history`, `${ORIGIN}/`]);
  });
});

describe("push: the send time and the action buttons", () => {
  const payload = { title: "Lagi merasa apa?", body: "Luangkan sepuluh detik untuk check-in.", url: "/?checkin=1", tag: "checkin" };
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-07T08:00:00Z")); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ["missing", undefined],
    ["not a number", "08:00"],
    ["not finite", Number.POSITIVE_INFINITY],
    ["more than two hours old", Date.parse("2026-12-07T05:59:00Z")],
    ["more than five minutes ahead", Date.parse("2026-12-07T08:05:01Z")],
  ])("uses the time it arrived when sentAt is %s", async (_name, sentAt) => {
    const sw = boot();
    await sw.push({ ...payload, sentAt });
    expect(sw.shown[0].options.timestamp).toBe(Date.parse("2026-12-07T08:00:00Z"));
  });

  it("keeps the server's time inside the window (a delayed push still says when it was sent)", async () => {
    const sw = boot();
    await sw.push({ ...payload, sentAt: Date.parse("2026-12-07T06:00:01Z") });
    expect(sw.shown.at(-1)!.options.timestamp).toBe(Date.parse("2026-12-07T06:00:01Z"));
  });

  it("never shows a time after it arrived: a send time up to five minutes ahead (this clock is behind) becomes now", async () => {
    const sw = boot();
    for (const at of ["2026-12-07T08:02:00Z", "2026-12-07T08:04:59Z"]) {
      await sw.push({ ...payload, sentAt: Date.parse(at) });
      expect(sw.shown.at(-1)!.options.timestamp).toBe(Date.parse("2026-12-07T08:00:00Z"));
    }
  });

  it("offers 'Check-in sekarang' and 'Nanti saja' where the browser shows two actions, in the words of the app", async () => {
    const sw = boot({ maxActions: 2 });
    await sw.push(payload);
    expect(sw.shown[0].options.actions).toEqual([{ action: "checkin", title: "Check-in sekarang" }, { action: "later", title: "Nanti saja" }]);
    expect(STRINGS.pushActionCheckin).toBe("Check-in sekarang");
    expect(STRINGS.pushActionLater).toBe("Nanti saja");
  });

  it("test pushes carry the same buttons, so a test looks like a real reminder", async () => {
    const sw = boot({ maxActions: 3 });
    await sw.push({ ...payload, tag: "test" });
    expect((sw.shown[0].options.actions as unknown[]).length).toBe(2);
  });

  it.each([1, 0])("offers no buttons where the browser shows %i (both or neither)", async (maxActions) => {
    const sw = boot({ maxActions });
    await sw.push(payload);
    expect(sw.shown[0].options.actions).toEqual([]);
  });

  it("offers no buttons where there is no Notification object in the worker", async () => {
    const sw = boot({ maxActions: null });
    await sw.push(payload);
    expect(sw.shown[0].options.actions).toEqual([]);
  });
});

describe("push while Rasa is open and in front: the app shows its own banner", () => {
  const payload = { title: "Lagi merasa apa?", body: "Luangkan sepuluh detik untuk check-in.", url: "/?checkin=1", tag: "checkin", sentAt: 0 };
  const sent = () => ({ ...payload, sentAt: Date.now() - 1000 });
  /** A window that answers the offer on the port it was given (or not at all). */
  function win(sw: ReturnType<typeof boot>, opts: { reply?: unknown; focused?: boolean; visibilityState?: "visible" | "hidden"; url?: string; throws?: boolean } = {}) {
    const messages: unknown[] = [];
    const w: Win = {
      url: opts.url ?? `${ORIGIN}/?tab=settings`,
      focused: opts.focused ?? true,
      visibilityState: opts.visibilityState ?? "visible",
      focus: vi.fn(async () => undefined),
      postMessage: vi.fn((m: unknown, ports?: MessagePort[]) => {
        if (opts.throws) throw new Error("DataCloneError");
        messages.push(m);
        if (opts.reply !== undefined) ports?.[0]?.postMessage(opts.reply);
      }),
    };
    sw.windows.push(w);
    return { w, messages };
  }

  it("sends the v1 message to the focused, visible window with an absolute same-origin URL and a deadline to answer by", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-07T08:00:00Z"));
      const sw = boot();
      const { messages } = win(sw, { reply: { shown: true } });
      const p = sent();
      await sw.push(p);
      // 1 s of waiting, less 150 ms for the answer to travel back.
      const respondBy = Date.parse("2026-12-07T08:00:00Z") + 850;
      expect(messages).toEqual([{ type: "rasa:push", v: 1, title: p.title, body: p.body, url: `${ORIGIN}/?checkin=1`, tag: "checkin", sentAt: p.sentAt, respondBy }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("on {shown: true} also closes older reminders in the tray and clears the badge they set", async () => {
    const sw = boot();
    await sw.push(sent());
    expect(sw.nav.setAppBadge).toHaveBeenCalledWith(1);
    win(sw, { reply: { shown: true } });
    await sw.push(sent());
    expect(await (sw.self.registration as { getNotifications: (o: object) => Promise<unknown[]> }).getNotifications({ tag: "checkin" })).toEqual([]);
    expect(sw.nav.clearAppBadge).toHaveBeenCalled();
  });

  it("on {shown: true} for a test push leaves the badge alone", async () => {
    const sw = boot();
    win(sw, { reply: { shown: true } });
    await sw.push({ ...sent(), tag: "test" });
    expect(sw.nav.clearAppBadge).not.toHaveBeenCalled();
    expect(sw.nav.setAppBadge).not.toHaveBeenCalled();
  });

  it("on Chromium, {shown: true} shows no system notification at all (no toast or heads-up behind the banner)", async () => {
    const sw = boot({ chromium: true });
    win(sw, { reply: { shown: true } });
    await sw.push(sent());
    expect(sw.shown).toHaveLength(0);
    expect(sw.nav.setAppBadge).not.toHaveBeenCalled();
  });

  it("on Chromium, a window that went hidden before the push was handled gets the quiet notification after all", async () => {
    const sw = boot({ chromium: true });
    const { w } = win(sw, { reply: { shown: true } });
    // Chromium checks for a visible tab when the handler ends; this one went to the background while it answered.
    w.postMessage = vi.fn((_m: unknown, ports?: MessagePort[]) => { w.visibilityState = "hidden"; ports?.[0]?.postMessage({ shown: true }); });
    await sw.push(sent());
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0].options).toMatchObject({ silent: true });
    expect(sw.shown[0].close).toHaveBeenCalled();
  });

  it("on Chromium, every path without the banner still shows a normal notification", async () => {
    for (const opts of [{ reply: { shown: false } }, { throws: true }, { focused: false }]) {
      const sw = boot({ chromium: true });
      win(sw, opts);
      await sw.push(sent());
      expect(sw.shown, JSON.stringify(opts)).toHaveLength(1);
      expect(sw.shown[0].options, JSON.stringify(opts)).toMatchObject({ renotify: true });
    }
  });

  it("on {shown: true} (WebKit, Firefox) still shows the notification (WebKit's quota), silently, then closes it and sets no badge", async () => {
    const sw = boot();
    win(sw, { reply: { shown: true } });
    await sw.push(sent());
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0].options).toMatchObject({ silent: true, tag: "checkin" });
    expect(sw.shown[0].options).not.toHaveProperty("renotify");
    expect(sw.shown[0].close).toHaveBeenCalled();
    expect(await (sw.self.registration as { getNotifications: (o: object) => Promise<unknown[]> }).getNotifications({ tag: "checkin" })).toEqual([]);
    expect(sw.nav.setAppBadge).not.toHaveBeenCalled();
  });

  it.each([
    ["answers shown: false", { reply: { shown: false } }],
    ["answers something else", { reply: "yes" }],
    ["answers shown: 'true' as a string", { reply: { shown: "true" } }],
    ["cannot be messaged", { throws: true }],
  ])("falls back to a normal notification when the window %s", async (_name, opts) => {
    const sw = boot();
    win(sw, opts);
    await sw.push(sent());
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0].options).toMatchObject({ renotify: true });
    expect(sw.shown[0].options).not.toHaveProperty("silent");
    expect(sw.shown[0].close).not.toHaveBeenCalled();
    expect(sw.nav.setAppBadge).toHaveBeenCalledWith(1);
  });

  it("waits at most one second for a page that never answers (a page from before the update), then shows it normally", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const sw = boot();
      win(sw);
      const done = sw.push(sent());
      await vi.advanceTimersByTimeAsync(999);
      expect(sw.shown).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(sw.shown).toHaveLength(1);
      expect(sw.shown[0].options).toMatchObject({ renotify: true });
      expect(sw.shown[0].close).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["open but not focused", { focused: false }],
    ["focused but hidden", { visibilityState: "hidden" as const }],
    ["of another origin", { url: "https://other.example/" }],
  ])("does not ask a window that is %s", async (_name, opts) => {
    const sw = boot();
    const { w } = win(sw, { reply: { shown: true }, ...opts });
    await sw.push(sent());
    expect(w.postMessage).not.toHaveBeenCalled();
    expect(sw.shown[0].options).toMatchObject({ renotify: true });
  });

  it("on a phone, asks the visible window even when it does not report focus (Android's installed app can say focused: false)", async () => {
    for (const opts of [{ chromium: true, mobile: true }, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }]) {
      const sw = boot(opts);
      const { w } = win(sw, { focused: false, reply: { shown: true } });
      await sw.push(sent());
      expect(w.postMessage, JSON.stringify(opts)).toHaveBeenCalledTimes(1);
    }
  });

  it("on a phone, still never asks a hidden window", async () => {
    const sw = boot({ chromium: true, mobile: true });
    const { w } = win(sw, { focused: false, visibilityState: "hidden", reply: { shown: true } });
    await sw.push(sent());
    expect(w.postMessage).not.toHaveBeenCalled();
    expect(sw.shown[0].options).toMatchObject({ renotify: true });
  });

  it("asks only the focused window when several are open", async () => {
    const sw = boot();
    const back = win(sw, { focused: false, reply: { shown: true } });
    const front = win(sw, { reply: { shown: true } });
    await sw.push(sent());
    expect(back.w.postMessage).not.toHaveBeenCalled();
    expect(front.w.postMessage).toHaveBeenCalledTimes(1);
  });

  it("outside Chromium, shows exactly one notification on every path (WebKit removes a subscription after pushes that show nothing)", async () => {
    for (const opts of [{ reply: { shown: true } }, { reply: { shown: false } }, { throws: true }, { focused: false }]) {
      const sw = boot();
      win(sw, opts);
      await sw.push(sent());
      expect(sw.shown, JSON.stringify(opts)).toHaveLength(1);
    }
    const empty = boot();
    await empty.push(sent());
    expect(empty.shown).toHaveLength(1);
  });

  it("still shows a notification when listing the windows fails", async () => {
    const sw = boot();
    (sw.self.clients as { matchAll: () => Promise<unknown> }).matchAll = async () => { throw new Error("no clients"); };
    await sw.push(sent());
    expect(sw.shown).toHaveLength(1);
  });
});

describe("a tap that has to bring Rasa to the front", () => {
  it("a window that cannot be focused does not swallow the tap: a new window opens at the target", async () => {
    const sw = boot();
    const postMessage = vi.fn(), focus = vi.fn(async () => { throw new Error("InvalidAccessError"); });
    sw.windows.push({ url: `${ORIGIN}/`, postMessage, focus });
    await sw.click({ url: "/?checkin=1" }, "checkin");
    expect(focus).toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
    expect(sw.opened).toEqual([`${ORIGIN}/?checkin=1&via=notification`]);
  });

  it("tries the visible window first, then the others, and tells the one it focused where to go", async () => {
    const sw = boot();
    const hidden = { url: `${ORIGIN}/?tab=history`, visibilityState: "hidden" as const, postMessage: vi.fn(), focus: vi.fn(async () => { throw new Error("no"); }) };
    const seen = { url: `${ORIGIN}/`, visibilityState: "visible" as const, postMessage: vi.fn(), focus: vi.fn(async () => { throw new Error("no"); }) };
    const last = { url: `${ORIGIN}/?tab=settings`, visibilityState: "hidden" as const, postMessage: vi.fn(), focus: vi.fn(async () => undefined) };
    sw.windows.push(hidden, seen, last);
    await sw.click({ url: "/?checkin=1" });
    expect(seen.focus.mock.invocationCallOrder[0]).toBeLessThan(hidden.focus.mock.invocationCallOrder[0]);
    expect(last.postMessage).toHaveBeenCalledWith({ type: "open", url: `${ORIGIN}/?checkin=1&via=notification` });
    expect(sw.opened).toEqual([]);
  });
});

describe("notification buttons and dismissal", () => {
  it("'Nanti saja' closes the notification and clears the badge, and opens or focuses nothing", async () => {
    const sw = boot();
    const postMessage = vi.fn(), focus = vi.fn(async () => undefined);
    sw.windows.push({ url: `${ORIGIN}/`, postMessage, focus });
    const closed = await sw.click({ url: "/?checkin=1" }, "later");
    expect(closed).toHaveBeenCalled();
    expect(sw.nav.clearAppBadge).toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
    expect(sw.opened).toEqual([]);
  });

  it("'Check-in sekarang' always opens the check-in, even from the welcome push that points at /", async () => {
    const sw = boot();
    await sw.click({ url: "/" }, "checkin");
    expect(sw.opened).toEqual([`${ORIGIN}/?checkin=1&via=notification`]);
    expect(sw.nav.clearAppBadge).toHaveBeenCalled();
  });

  it("a tap on the body keeps going to the notification's own address", async () => {
    const sw = boot();
    await sw.click({ url: "/" });
    expect(sw.opened).toEqual([`${ORIGIN}/`]);
  });

  it("swiping a reminder away clears the badge; a test notification leaves it alone", async () => {
    const sw = boot();
    await sw.dispatch("notificationclose", { notification: { tag: "checkin" } });
    expect(sw.nav.clearAppBadge).toHaveBeenCalledTimes(1);
    await sw.dispatch("notificationclose", { notification: { tag: "test" } });
    expect(sw.nav.clearAppBadge).toHaveBeenCalledTimes(1);
  });
});

describe("stamping at build time", () => {
  it("the shipped template keeps the two lines the build rewrites", () => {
    expect(() => stampServiceWorker(SOURCE, ["/a"], "v")).not.toThrow();
  });
});
