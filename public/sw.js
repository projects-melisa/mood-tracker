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

// Payload (shared/api-contract.ts, PushPayload): { title, body, url, tag, sentAt? }. Safari revokes the subscription if a push
// shows nothing, so every push shows a notification, even one that arrives empty or malformed. The one exception is Chromium
// while the open app showed the push as its own banner (see deliver()).
const SENT_AT_PAST_MS = 2 * 3600_000;
const SENT_AT_FUTURE_MS = 5 * 60_000;

function readPayload(e) {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = {}; }
  if (typeof data !== "object" || data === null) data = {};
  return {
    title: typeof data.title === "string" && data.title ? data.title.slice(0, 120) : "Lagi merasa apa?",
    body: typeof data.body === "string" && data.body ? data.body.slice(0, 300) : "Luangkan sepuluh detik untuk check-in.",
    tag: data.tag === "test" ? "test" : "checkin",
    url: sameOriginPath(data.url),
    sentAt: sentAtOf(data.sentAt),
  };
}

/**
 * The server's send time, shown as the notification's time. Anything odd (missing, stale, a clock far ahead) becomes now, and so
 * does a time a few minutes ahead (this device's clock is behind the server's): a reminder that just arrived never shows a later time.
 */
function sentAtOf(raw) {
  const now = Date.now();
  return typeof raw === "number" && Number.isFinite(raw) && raw >= now - SENT_AT_PAST_MS && raw <= now + SENT_AT_FUTURE_MS ? Math.min(raw, now) : now;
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

// The same words as pushActionCheckin and pushActionLater in src/i18n.ts (a unit test keeps them equal).
const ACTIONS = [
  { action: "checkin", title: "Check-in sekarang" },
  { action: "later", title: "Nanti saja" },
];
// Both or neither: a lone "Check-in sekarang" would do what tapping the notification already does. Chrome and Edge allow two.
const actionsFor = () => {
  const N = self.Notification;
  const max = typeof N === "function" || (typeof N === "object" && N !== null) ? N.maxActions : 0;
  return typeof max === "number" && max >= 2 ? ACTIONS : [];
};

/** Notification options. In the app's own banner path the system copy is silent and closed at once; otherwise it alerts again. */
const options = (p, inApp) => ({
  body: p.body,
  icon: "/icons/icon-192.png",
  badge: "/icons/badge-96.png",
  lang: "id",
  tag: p.tag,
  timestamp: p.sentAt,
  data: { url: p.url },
  actions: actionsFor(),
  ...(inApp ? { silent: true } : { renotify: true }),
});

// How long the open app has to answer. Only a window that says it showed the banner keeps the system notification quiet.
const FOREGROUND_WAIT_MS = 1000;
// The page must have decided this long before the wait runs out, so its answer still reaches the worker in time. A page that
// is later than that (a busy main thread) shows nothing, because the worker is about to alert on its own (no double alert).
const REPLY_MARGIN_MS = 150;

// Chromium (Chrome, Edge, Android Chrome) does not require a notification while a tab of this origin is visible: it shows its
// own "updated in the background" notice only when none is. WebKit counts any push without a notification against the
// subscription, and Firefox's rules are not documented, so they still get one. userAgentData exists only in Chromium.
const isChromium = () => typeof self.navigator === "object" && self.navigator !== null && "userAgentData" in self.navigator;

async function anyVisibleWindow() {
  const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return list.some((c) => c.visibilityState === "visible" && new URL(c.url).origin === ORIGIN);
}

// On a phone only the app in front is visible, but WindowClient.focused is not reliable there (an installed app on Android can
// report false while in use), so a visible window counts. On a computer a visible window can sit behind another app, so it must
// also be focused: otherwise the reminder would go to a banner nobody is looking at.
const isMobile = () => {
  const nav = self.navigator;
  if (typeof nav !== "object" || nav === null) return false;
  if (nav.userAgentData && typeof nav.userAgentData.mobile === "boolean") return nav.userAgentData.mobile;
  return /android|iphone|ipad|ipod/i.test(typeof nav.userAgent === "string" ? nav.userAgent : "");
};

async function frontWindow() {
  const list = (await self.clients.matchAll({ type: "window", includeUncontrolled: true }))
    .filter((c) => c.visibilityState === "visible" && new URL(c.url).origin === ORIGIN);
  return list.find((c) => c.focused === true) ?? (isMobile() ? list[0] ?? null : null);
}

/** Offers the push to the open window (message v1, see InAppPushMessage in shared/api-contract.ts). True only if it said it showed it in time. */
function offerToWindow(client, p) {
  if (typeof MessageChannel !== "function") return Promise.resolve(false);
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    let timer;
    const done = (shown) => {
      clearTimeout(timer);
      ch.port1.onmessage = null;
      ch.port1.close();
      resolve(shown);
    };
    timer = setTimeout(() => done(false), FOREGROUND_WAIT_MS);
    ch.port1.onmessage = (m) => done(m.data !== null && typeof m.data === "object" && m.data.shown === true);
    try {
      client.postMessage({
        type: "rasa:push", v: 1, title: p.title, body: p.body, url: new URL(p.url, ORIGIN).href, tag: p.tag, sentAt: p.sentAt,
        respondBy: Date.now() + FOREGROUND_WAIT_MS - REPLY_MARGIN_MS,
      }, [ch.port2]);
    } catch {
      done(false);
    }
  });
}

async function deliver(p) {
  let inApp = false;
  try {
    const client = await frontWindow();
    inApp = client ? await offerToWindow(client, p) : false;
  } catch {
    inApp = false;
  }
  // The banner is the alert, as in a native app in front. On Chromium nothing else is shown, so no desktop toast or Android
  // heads-up flashes behind it; checked again here, because Chromium decides when this handler ends. Everywhere else a silent
  // notification is shown and closed at once: WebKit counts a push that shows nothing against the subscription.
  const quiet = inApp && isChromium() && await anyVisibleWindow().catch(() => false);
  if (!quiet) await self.registration.showNotification(p.title, options(p, inApp));
  if (inApp) {
    // Nothing stays in the tray, older reminders included, and so no badge is left with nothing behind it.
    const shown = typeof self.registration.getNotifications === "function" ? await self.registration.getNotifications({ tag: p.tag }).catch(() => []) : [];
    for (const n of shown) n.close();
    if (p.tag === "checkin") await badge("clearAppBadge");
  } else if (p.tag === "checkin") {
    await badge("setAppBadge");
  }
}

self.addEventListener("push", (e) => {
  e.waitUntil(deliver(readPayload(e)));
});

// A reminder that asks for a check-in is answered in the app's banner (D34): the system notification cannot hold the moods
// (iOS shows no buttons on a web app's notification, Chrome at most two), so a tap opens Rasa with the moods dropping in at once.
const VIA = "via";
function fromNotification(u) {
  if (u.searchParams.has("checkin")) u.searchParams.set(VIA, "notification");
  return u;
}

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // "Nanti saja": close and clear the badge. No snooze; the next reminder comes at its usual time.
  if (e.action === "later") {
    e.waitUntil(badge("clearAppBadge"));
    return;
  }
  const path = e.action === "checkin" ? DEFAULT_CLICK_URL : sameOriginPath(e.notification.data && e.notification.data.url);
  const target = fromNotification(new URL(path, ORIGIN)).href;
  e.waitUntil(Promise.all([badge("clearAppBadge"), openApp(target)]));
});

/**
 * Brings Rasa to the front at `target`: an open window if one can be focused (one the person can see first), told where to go
 * once it is in front; otherwise a new window. A window that cannot be focused (Android can refuse for an app in the background)
 * no longer swallows the tap: the next one is tried, then a new window opens.
 */
async function openApp(target) {
  let list = [];
  try { list = await self.clients.matchAll({ type: "window", includeUncontrolled: true }); } catch { list = []; }
  const mine = list.filter((c) => new URL(c.url).origin === ORIGIN)
    .sort((a, b) => Number(b.visibilityState === "visible") - Number(a.visibilityState === "visible"));
  for (const c of mine) {
    try {
      const front = (await c.focus()) || c;
      front.postMessage({ type: "open", url: target });
      return;
    } catch { /* not allowed to focus this one: try the next */ }
  }
  await self.clients.openWindow(target);
}

// The person swiped a reminder away: the badge goes with it.
self.addEventListener("notificationclose", (e) => {
  if (e.notification && e.notification.tag === "checkin") e.waitUntil(badge("clearAppBadge"));
});
