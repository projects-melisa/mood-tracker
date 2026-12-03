// Web Push: subscribe this device to the reminders the Rasa server sends (ARCHITECTURE.md §4, §7.8).
// No account needed (D26): the device registers its own subscription with its reminder times, time zone and "skip if
// logged", and keeps them current. iOS/iPadOS 16.4+ only allows push in a web app opened from the Home Screen, and the
// permission prompt must come from a tap.
import type { ApiError, PushKeyResponse, SubscribeRequest, TestPushRequest, UnsubscribeRequest } from "../../shared/api-contract";
import { listEntries } from "./db";
import { EVENTS } from "./internal";
import { getPrefs } from "./prefs";

export type PushState = "unsupported" | "ios-needs-install" | "denied" | "off" | "on";
export type PushErrorCode = "denied" | "endpoint_not_allowed" | "subscription_limit" | "rate_limited" | "offline" | "server";
export class PushError extends Error {
  constructor(public code: PushErrorCode) { super(code); }
}

export const isIos = (): boolean => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = (): boolean =>
  (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches)
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export async function registerSW(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Without a registered worker there is no subscription to find, and `ready` would wait for one forever. */
async function currentSub(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager?.getSubscription()) ?? null;
}

const READY_TIMEOUT_MS = 15_000;

/** The registration to subscribe with: registered if needed, and active (a first visit may still be installing). */
async function readyRegistration(): Promise<ServiceWorkerRegistration> {
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await registerSW());
  if (!reg) throw new PushError("server");
  if (reg.active) return reg;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new PushError("server")), READY_TIMEOUT_MS); });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? "ios-needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return (await currentSub()) && Notification.permission === "granted" ? "on" : "off";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const byServerCode: Record<string, PushErrorCode> = {
  endpoint_not_allowed: "endpoint_not_allowed",
  subscription_limit: "subscription_limit",
  rate_limited: "rate_limited",
};

/** POST to the API. Failures become PushError; `push_failed` keeps its own code so enablePush can start over. */
async function post(path: string, body: unknown): Promise<void> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new PushError("offline");
  }
  if (res.ok) return;
  const code = ((await res.json().catch(() => null)) as ApiError | null)?.error?.code;
  if (code === "push_failed") throw new RejectedSubscription();
  throw new PushError((code && byServerCode[code]) || "server");
}

/** The push service refused this subscription (expired, or made with another server key). */
class RejectedSubscription extends PushError {
  constructor() { super("server"); }
}

async function serverKey(): Promise<Uint8Array<ArrayBuffer>> {
  let res: Response;
  try {
    res = await fetch("/api/push/key");
  } catch {
    throw new PushError("offline");
  }
  const publicKey = res.ok ? ((await res.json().catch(() => null)) as PushKeyResponse | null)?.publicKey : undefined;
  if (typeof publicKey !== "string") throw new PushError("server");
  return keyBytes(publicKey);
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const localDate = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

function timeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

/** What the server needs to send this device its reminders. The last check-in date only while "skip if logged" is on. */
async function deviceState(sub: PushSubscription): Promise<SubscribeRequest> {
  const json = sub.toJSON();
  const prefs = getPrefs();
  let lastCheckin: string | null = null;
  if (prefs.skipIfLogged) {
    const newest = (await listEntries().catch(() => [])).reduce((m, e) => Math.max(m, e.ts), 0);
    lastCheckin = newest > 0 ? localDate(newest) : null;
  }
  return {
    subscription: { endpoint: sub.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } },
    tz: timeZone(),
    times: prefs.reminderTimes,
    skipIfLogged: prefs.skipIfLogged,
    lastCheckin,
  };
}

const SENT_KEY = "rasa.push.sent";
const sentState = () => { try { return localStorage.getItem(SENT_KEY); } catch { return null; } };
const rememberSent = (v: string | null) => {
  try { if (v === null) localStorage.removeItem(SENT_KEY); else localStorage.setItem(SENT_KEY, v); } catch { /* resent next time */ }
};

async function register(sub: PushSubscription): Promise<void> {
  const body = await deviceState(sub);
  const key = JSON.stringify(body);
  await post("/api/push/subscribe", body);
  rememberSent(key);
}

/** Must be called from a click handler (iOS). Reminder times and "skip if logged" come from this device's prefs. */
export async function enablePush(): Promise<void> {
  if (!supported()) throw new PushError("server");
  if (navigator.onLine === false) throw new PushError("offline");
  // The prompt comes first, still inside the tap's activation window.
  const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") throw new PushError("denied");

  const key = await serverKey();
  const reg = await readyRegistration();
  const existing = await reg.pushManager.getSubscription();
  const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  try {
    await register(sub);
  } catch (e) {
    rememberSent(null);
    // An older subscription the push service refuses (made with another server key, or expired) is replaced once.
    if (e instanceof RejectedSubscription && existing) {
      await existing.unsubscribe().catch(() => undefined);
      const fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      try {
        await register(fresh);
        return;
      } catch (again) {
        await fresh.unsubscribe().catch(() => undefined);
        throw again;
      }
    }
    // A new subscription the server did not take would show "on" while no reminder ever arrives.
    if (!existing) await sub.unsubscribe().catch(() => undefined);
    throw e;
  }
}

export async function disablePush(): Promise<void> {
  const sub = await currentSub();
  rememberSent(null);
  if (!sub) return;
  const auth = sub.toJSON().keys?.auth ?? "";
  await post("/api/push/unsubscribe", { endpoint: sub.endpoint, auth } satisfies UnsubscribeRequest).catch(() => undefined);
  await sub.unsubscribe();
}

export async function testPush(): Promise<void> {
  const sub = await currentSub();
  if (!sub) throw new PushError("server");
  await post("/api/push/test", { endpoint: sub.endpoint, auth: sub.toJSON().keys?.auth ?? "" } satisfies TestPushRequest);
}

/**
 * Sends this device's reminder settings again when they change: times or "skip if logged" (prefs), the newest check-in
 * (entries), the time zone (checked when the app opens or comes back), or the subscription itself. Only a change is sent.
 * Returns a function that stops listening.
 */
export function startPushDeviceSync(): () => void {
  if (!supported()) return () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  // The first run after the app opens always sends, so a registration the server dropped (expired, or 90 days without
  // delivery) comes back. After that, only a change is sent.
  let confirmed = false;

  const run = async () => {
    if (running) { again = true; return; }
    running = true;
    try {
      if (Notification.permission !== "granted" || navigator.onLine === false) return;
      const sub = await currentSub();
      if (!sub) { rememberSent(null); return; }
      const body = await deviceState(sub);
      const key = JSON.stringify(body);
      if (confirmed && key === sentState()) return;
      await post("/api/push/subscribe", body);
      rememberSent(key);
      confirmed = true;
    } catch {
      // Tried again on the next change, when the app opens, or when the device is back online.
    } finally {
      running = false;
      if (again) { again = false; schedule(); }
    }
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void run(), 1500); };
  const onVisible = () => { if (document.visibilityState === "visible") schedule(); };

  addEventListener(EVENTS.prefsChanged, schedule);
  addEventListener(EVENTS.entriesChanged, schedule);
  addEventListener("online", schedule);
  document.addEventListener("visibilitychange", onVisible);
  schedule();
  return () => {
    clearTimeout(timer);
    removeEventListener(EVENTS.prefsChanged, schedule);
    removeEventListener(EVENTS.entriesChanged, schedule);
    removeEventListener("online", schedule);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
