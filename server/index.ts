// Push-reminder server for Rasa.
// It never sees mood data: it stores only push subscriptions, reminder times and time zones,
// plus the local date of the last check-in (so it can skip a reminder you no longer need).
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import * as webpush from "web-push";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA = process.env.DATA_DIR ?? join(ROOT, "data");
const PORT = Number(process.env.PORT ?? 8787);
const PROD = process.env.NODE_ENV === "production";
mkdirSync(DATA, { recursive: true });

type Sub = {
  subscription: webpush.PushSubscription;
  times: string[]; // "HH:MM" in the person's own time zone
  tz: string;
  lang: string;
  skipIfLogged: boolean;
  lastCheckin?: string; // local YYYY-MM-DD
  sent: Record<string, string>; // "HH:MM" -> local date it was last sent
  created: string;
};

function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(readFileSync(join(DATA, file), "utf8")) as T; } catch { return fallback; }
}
function writeJson(file: string, value: unknown) {
  const tmp = join(DATA, `${file}.tmp`);
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, join(DATA, file));
}

// VAPID keys: from the environment, else generated once and kept in data/vapid.json.
let vapid = { publicKey: process.env.VAPID_PUBLIC_KEY ?? "", privateKey: process.env.VAPID_PRIVATE_KEY ?? "" };
if (!vapid.publicKey || !vapid.privateKey) {
  vapid = existsSync(join(DATA, "vapid.json")) ? readJson("vapid.json", vapid) : webpush.generateVAPIDKeys();
  writeJson("vapid.json", vapid);
}
webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@example.com", vapid.publicKey, vapid.privateKey);

const subs = new Map<string, Sub>(Object.entries(readJson<Record<string, Sub>>("subscriptions.json", {})));
const save = () => writeJson("subscriptions.json", Object.fromEntries(subs));

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const validTz = (tz: string) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } };

function localNow(tz: string, d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const MESSAGES: Record<string, { title: string; bodies: string[] }> = {
  en: { title: "How are you feeling?", bodies: ["Take ten seconds to check in.", "A quick check-in helps you see patterns later.", "Pause for a moment. What's your mood right now?"] },
  id: { title: "Lagi merasa apa?", bodies: ["Luangkan sepuluh detik untuk check-in.", "Check-in singkat membantumu melihat pola nanti.", "Berhenti sejenak. Bagaimana suasana hatimu sekarang?"] },
};

async function push(id: string, sub: Sub, payload: object) {
  try {
    await webpush.sendNotification(sub.subscription, JSON.stringify(payload), { TTL: 60 * 60, urgency: "normal" });
    return true;
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    if (code === 404 || code === 410) { subs.delete(id); save(); } // subscription expired or revoked
    else console.error("push failed", code, (e as Error).message);
    return false;
  }
}

function reminderPayload(sub: Sub) {
  const m = MESSAGES[sub.lang] ?? MESSAGES.en;
  return { title: m.title, body: m.bodies[Math.floor(Math.random() * m.bodies.length)], url: "/?checkin=1", tag: "checkin" };
}

// Every 20 s, send any reminder whose local time has arrived (once per day per time).
setInterval(() => {
  let dirty = false;
  for (const [id, sub] of subs) {
    const now = localNow(sub.tz);
    for (const t of sub.times) {
      if (t !== now.time || sub.sent[t] === now.date) continue;
      sub.sent[t] = now.date;
      dirty = true;
      if (sub.skipIfLogged && sub.lastCheckin === now.date && t >= "12:00") continue; // already logged today
      void push(id, sub, reminderPayload(sub));
    }
  }
  if (dirty) save();
}, 20_000);

const app = new Hono();
const idOf = (endpoint: string) => Buffer.from(endpoint).toString("base64url").slice(-48);

app.get("/api/health", (c) => c.json({ ok: true, subscriptions: subs.size }));
app.get("/api/push/key", (c) => c.json({ publicKey: vapid.publicKey }));

app.post("/api/push/subscribe", async (c) => {
  const b = await c.req.json().catch(() => null);
  const s = b?.subscription;
  if (!s?.endpoint || !s?.keys?.p256dh || !s?.keys?.auth) return c.json({ error: "bad subscription" }, 400);
  if (!/^https:\/\//.test(s.endpoint)) return c.json({ error: "bad endpoint" }, 400);
  const times = Array.isArray(b.times) ? [...new Set<string>(b.times.filter((t: unknown) => typeof t === "string" && TIME.test(t)))].slice(0, 6) : [];
  const tz = typeof b.tz === "string" && validTz(b.tz) ? b.tz : "UTC";
  const id = idOf(s.endpoint);
  const prev = subs.get(id);
  subs.set(id, {
    subscription: { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } },
    times, tz,
    lang: b.lang === "id" ? "id" : "en",
    skipIfLogged: b.skipIfLogged !== false,
    lastCheckin: prev?.lastCheckin,
    sent: prev?.sent ?? {},
    created: prev?.created ?? new Date().toISOString(),
  });
  save();
  return c.json({ ok: true, times, tz });
});

app.post("/api/push/unsubscribe", async (c) => {
  const b = await c.req.json().catch(() => null);
  if (typeof b?.endpoint === "string") { subs.delete(idOf(b.endpoint)); save(); }
  return c.json({ ok: true });
});

app.post("/api/push/checked", async (c) => {
  const b = await c.req.json().catch(() => null);
  const sub = typeof b?.endpoint === "string" ? subs.get(idOf(b.endpoint)) : undefined;
  if (sub && typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date)) { sub.lastCheckin = b.date; save(); }
  return c.json({ ok: true });
});

app.post("/api/push/test", async (c) => {
  const b = await c.req.json().catch(() => null);
  const id = typeof b?.endpoint === "string" ? idOf(b.endpoint) : "";
  const sub = subs.get(id);
  if (!sub) return c.json({ error: "not subscribed" }, 404);
  const ok = await push(id, sub, { ...reminderPayload(sub), tag: "test" });
  return c.json({ ok }, ok ? 200 : 502);
});

if (PROD) {
  // Serve the built app. The service worker must never be cached by the browser's HTTP cache.
  app.use("/sw.js", async (c, next) => { await next(); c.header("Cache-Control", "no-cache"); });
  app.use("/assets/*", async (c, next) => { await next(); c.header("Cache-Control", "public, max-age=31536000, immutable"); });
  app.use("/*", serveStatic({ root: join(ROOT, "dist") }));
  app.get("*", serveStatic({ path: join(ROOT, "dist/index.html") }));
}

serve({ fetch: app.fetch, port: PORT }, () => console.log(`rasa server on http://localhost:${PORT}${PROD ? "" : " (api only; app on vite)"}`));
