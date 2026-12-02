// Web Push: subscribe this device to reminders sent by the Rasa server.
// iOS/iPadOS 16.4+ only allows it in a web app opened from the Home Screen, and the permission
// prompt must come from a tap.

export type PushState = "unsupported" | "ios-needs-install" | "denied" | "off" | "on";

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export async function registerSW() {
  if (!("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

async function currentSub() {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager?.getSubscription() ?? null;
}

export async function pushState(): Promise<PushState> {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIos() && !isStandalone() ? "ios-needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return (await currentSub()) ? "on" : "off";
}

function urlBase64ToUint8Array(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function post(path: string, body: unknown) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json();
}

export type ReminderPrefs = { times: string[]; lang: string; skipIfLogged: boolean };

/** Must be called from a click handler. */
export async function enablePush(prefs: ReminderPrefs) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("denied");
  const { publicKey } = await (await fetch("/api/push/key")).json();
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
  await sendPrefs(sub, prefs);
}

async function sendPrefs(sub: PushSubscription, prefs: ReminderPrefs) {
  await post("/api/push/subscribe", { subscription: sub.toJSON(), ...prefs, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

export async function updatePush(prefs: ReminderPrefs) {
  const sub = await currentSub();
  if (sub) await sendPrefs(sub, prefs);
}

export async function disablePush() {
  const sub = await currentSub();
  if (!sub) return;
  await post("/api/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}

export async function testPush() {
  const sub = await currentSub();
  if (sub) await post("/api/push/test", { endpoint: sub.endpoint });
}

/** Tells the server you checked in today, so it can skip later reminders. Sends only the date. */
export async function markChecked(date: string) {
  const sub = await currentSub().catch(() => null);
  if (sub) await post("/api/push/checked", { endpoint: sub.endpoint, date }).catch(() => {});
}
