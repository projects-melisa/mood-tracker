// Rasa service worker: offline app shell, push reminders, notification clicks.
// The build (vite.config.ts, rasa-precache) rewrites the next two lines with the hashed asset list and a content-driven version.
const VERSION = "dev";
const PRECACHE = [];

const CACHE = `rasa-${VERSION}`;
const SHELL = "/index.html";
const ORIGIN = self.location.origin;
const DEFAULT_CLICK_URL = "/?checkin=1";

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("rasa-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const cacheable = (res) => res.ok && res.type === "basic";
const remember = (key, res) => caches.open(CACHE).then((c) => c.put(key, res)).catch(() => undefined);

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== ORIGIN || url.pathname.startsWith("/api/")) return;

  // Pages: network first so updates land. Only a good answer replaces the cached shell; offline falls back to it.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => { if (cacheable(res)) e.waitUntil(remember(SHELL, res.clone())); return res; })
        .catch(() => caches.match(SHELL).then((hit) => hit || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } }))),
    );
    return;
  }
  // Hashed build assets, fonts, icons, manifest: cache first, fill from the network.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest") {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (cacheable(res)) e.waitUntil(remember(req, res.clone()));
        return res;
      })),
    );
  }
});

// Payload (ARCHITECTURE.md §4.4): { title, body, url, tag }. Safari revokes the subscription if a push shows nothing,
// so every push shows a notification, even one that arrives empty or malformed.
function readPayload(e) {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = {}; }
  if (typeof data !== "object" || data === null) data = {};
  return {
    title: typeof data.title === "string" && data.title ? data.title.slice(0, 120) : "Lagi merasa apa?",
    body: typeof data.body === "string" && data.body ? data.body.slice(0, 300) : "Luangkan sepuluh detik untuk check-in.",
    tag: data.tag === "test" ? "test" : "checkin",
    url: sameOriginPath(data.url),
  };
}

function sameOriginPath(raw) {
  if (typeof raw !== "string") return DEFAULT_CLICK_URL;
  try {
    const u = new URL(raw, ORIGIN);
    return u.origin === ORIGIN ? u.pathname + u.search + u.hash : DEFAULT_CLICK_URL;
  } catch {
    return DEFAULT_CLICK_URL;
  }
}

const badge = (fn) => (typeof self.navigator?.[fn] === "function" ? Promise.resolve(fn === "setAppBadge" ? self.navigator.setAppBadge(1) : self.navigator.clearAppBadge()).catch(() => undefined) : Promise.resolve());

self.addEventListener("push", (e) => {
  const p = readPayload(e);
  e.waitUntil(Promise.all([
    self.registration.showNotification(p.title, {
      body: p.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: p.tag,
      renotify: true,
      data: { url: p.url },
    }),
    p.tag === "checkin" ? badge("setAppBadge") : Promise.resolve(),
  ]));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(sameOriginPath(e.notification.data && e.notification.data.url), ORIGIN).href;
  e.waitUntil(Promise.all([
    badge("clearAppBadge"),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (new URL(c.url).origin === ORIGIN) {
          c.postMessage({ type: "open", url: target });
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  ]));
});
