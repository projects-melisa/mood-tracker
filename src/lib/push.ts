// Web Push: subscribe this device to the reminders the Rasa server sends (ARCHITECTURE.md §4, §7.8). Signatures are frozen.
// iOS/iPadOS 16.4+ only allows it in a web app opened from the Home Screen, and the permission prompt must come from a tap.
import type { ApiError, PushKeyResponse, SubscribeRequest, TestPushRequest, UnsubscribeRequest } from "../../shared/api-contract";
import { getAuthState } from "./auth";
import { getSupabase } from "./supabase";

export type PushState = "unsupported" | "ios-needs-install" | "needs-account" | "denied" | "off" | "on";
export type PushErrorCode = "denied" | "needs-account" | "consent_required" | "endpoint_not_allowed"
  | "subscription_limit" | "rate_limited" | "offline" | "server";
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
  if (getAuthState().status !== "signed-in") return "needs-account";
  if (Notification.permission === "denied") return "denied";
  return (await currentSub()) ? "on" : "off";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const byServerCode: Record<string, PushErrorCode> = {
  unauthorized: "needs-account",
  consent_required: "consent_required",
  endpoint_not_allowed: "endpoint_not_allowed",
  subscription_limit: "subscription_limit",
  rate_limited: "rate_limited",
};

async function accessToken(refresh: boolean): Promise<string> {
  const client = getSupabase();
  if (!client) throw new PushError("needs-account");
  const { data } = refresh ? await client.auth.refreshSession() : await client.auth.getSession();
  if (!data.session) throw new PushError("needs-account");
  return data.session.access_token;
}

/** POST with the user's token; one session refresh on 401. Failures become PushError. */
async function post(path: string, body: unknown): Promise<void> {
  const send = async (refresh: boolean) => {
    const token = await accessToken(refresh);
    try {
      return await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    } catch {
      throw new PushError("offline");
    }
  };
  let res = await send(false);
  if (res.status === 401) res = await send(true);
  if (res.ok) return;
  const code = ((await res.json().catch(() => null)) as ApiError | null)?.error?.code;
  throw new PushError((code && byServerCode[code]) || "server");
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

/** Must be called from a click handler (iOS). Reminder times/zone/language come from user_settings, not arguments. */
export async function enablePush(): Promise<void> {
  if (getAuthState().status !== "signed-in") throw new PushError("needs-account");
  if (navigator.onLine === false) throw new PushError("offline");
  // The prompt comes first, still inside the tap's activation window.
  const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") throw new PushError("denied");

  await accessToken(false); // no point subscribing the browser if the server cannot be told
  const key = await serverKey();
  const reg = await readyRegistration();
  const existing = await reg.pushManager.getSubscription();
  const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  try {
    await post("/api/push/subscribe", { subscription: sub.toJSON() } as SubscribeRequest);
  } catch (e) {
    // A subscription the server refused would show "on" while no reminder ever arrives.
    if (!existing) await sub.unsubscribe().catch(() => undefined);
    throw e;
  }
}

export async function disablePush(): Promise<void> {
  const sub = await currentSub();
  if (!sub) return;
  await post("/api/push/unsubscribe", { endpoint: sub.endpoint } as UnsubscribeRequest).catch(() => undefined);
  await sub.unsubscribe();
}

export async function testPush(): Promise<void> {
  const sub = await currentSub();
  if (!sub) throw new PushError("server");
  await post("/api/push/test", { endpoint: sub.endpoint } as TestPushRequest);
}
