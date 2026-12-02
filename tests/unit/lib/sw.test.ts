import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stampServiceWorker } from "../../../vite.config";

const SOURCE = readFileSync(join(import.meta.dirname, "../../../public/sw.js"), "utf8");
const ORIGIN = "https://rasa.example";

type Handler = (event: Record<string, unknown>) => void;
type Boot = { version?: string; precache?: string[]; badge?: boolean };

/** Runs sw.js the way a browser would: its own global, an in-memory Cache API, a scripted fetch. */
function boot({ version = "t1", precache = [], badge = true }: Boot = {}) {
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
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const posted: unknown[] = [];
  const opened: string[] = [];
  const focus = vi.fn(async () => undefined);
  const windows: { url: string; postMessage: (m: unknown) => void; focus: () => Promise<unknown> }[] = [];
  const nav = { setAppBadge: vi.fn(async () => undefined), clearAppBadge: vi.fn(async () => undefined) };
  const self: Record<string, unknown> = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    skipWaiting: vi.fn(async () => undefined),
    clients: {
      claim: vi.fn(async () => undefined),
      matchAll: async () => windows,
      openWindow: async (url: string) => { opened.push(url); },
    },
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }); } },
    navigator: badge ? nav : {},
  };
  const source = stampServiceWorker(SOURCE, precache, version);
  // A worker resolves relative URLs against its own location, and a same-origin network answer has type "basic".
  class WorkerRequest extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) { super(typeof input === "string" ? new URL(input, ORIGIN).href : input, init); }
  }
  const fetchFromNetwork = async (req: Request | string) => {
    const res = await net(req);
    return Object.defineProperty(res, "type", { value: "basic" });
  };
  runInNewContext(source, { self, caches, fetch: fetchFromNetwork, Request: WorkerRequest, Response, URL, Promise, JSON, console });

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
  const click = (data: unknown) => {
    const closed = vi.fn();
    return dispatch("notificationclick", { notification: { close: closed, data } }).then(() => closed);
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

  it("shows the server's text with the §4.4 options", async () => {
    const sw = boot();
    await sw.push(payload);
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0].title).toBe("Waktunya check-in");
    expect(sw.shown[0].options).toMatchObject({ body: "Sepuluh detik saja.", tag: "checkin", renotify: true, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", data: { url: "/?checkin=1" } });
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
    expect(postMessage).toHaveBeenCalledWith({ type: "open", url: `${ORIGIN}/?checkin=1` });
    expect(focus).toHaveBeenCalled();
    expect(sw.nav.clearAppBadge).toHaveBeenCalled();
    expect(sw.opened).toEqual([]);
  });

  it("opens a window when the app is not open", async () => {
    const sw = boot();
    await sw.click({ url: "/?checkin=1" });
    expect(sw.opened).toEqual([`${ORIGIN}/?checkin=1`]);
  });

  it("ignores a window of another origin, and a foreign or missing target", async () => {
    const sw = boot();
    sw.windows.push({ url: "https://other.example/", postMessage: vi.fn(), focus: vi.fn(async () => undefined) });
    await sw.click({ url: "https://evil.example/" });
    expect(sw.opened).toEqual([`${ORIGIN}/?checkin=1`]);
    await sw.click(undefined);
    expect(sw.opened[1]).toBe(`${ORIGIN}/?checkin=1`);
  });
});

describe("stamping at build time", () => {
  it("the shipped template keeps the two lines the build rewrites", () => {
    expect(() => stampServiceWorker(SOURCE, ["/a"], "v")).not.toThrow();
  });
});
