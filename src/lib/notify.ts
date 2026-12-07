// Reminders that arrive while Rasa is open (the in-app banner), and clearing reminders once they are no longer needed.
// The service worker side is in public/sw.js; the message shape is InAppPushMessage in shared/api-contract.ts.
import type { InAppPushMessage } from "../../shared/api-contract";

/** A reminder the banner can show: the same fixed, generic text as the system notification (never mood data). */
export type Notice = { title: string; body: string; url: string; tag: InAppPushMessage["tag"]; sentAt: number; sticky?: boolean };

/**
 * How long the banner stays when nobody is touching, hovering over or focused in it. Long enough to read two short lines at an
 * unhurried pace. WCAG 2.2.1 does not apply to the timeout itself: the banner is not essential (the same check-in is always on
 * Hari ini, and the status region has said the text), so nothing is lost when it goes.
 */
export const BANNER_MS = 8000;
/** Swipe up to dismiss: past this share of the card's height, or faster than this many px/ms. Under `tap` px it was a tap. */
export const SWIPE = { share: 0.4, speed: 0.5, tap: 8 } as const;

const CHECKIN = "/?checkin=1";
const TITLE_MAX = 120;
const BODY_MAX = 300;

/**
 * Checks a message from the service worker. Anything that is not a well-formed v1 push message is null, and so is one that
 * arrives after its `respondBy`: the worker has stopped waiting and alerts on its own, so showing it here too would alert twice.
 */
export function readNotice(data: unknown, origin: string, now = Date.now()): Notice | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Partial<Record<keyof InAppPushMessage, unknown>>;
  if (m.type !== "rasa:push" || m.v !== 1) return null;
  if (typeof m.title !== "string" || !m.title.trim() || typeof m.body !== "string" || !m.body.trim()) return null;
  if (m.tag !== "checkin" && m.tag !== "test") return null;
  if (typeof m.sentAt !== "number" || !Number.isFinite(m.sentAt)) return null;
  // Optional, so a page still works with a worker from before respondBy was added (it waits the same 1 s).
  if (m.respondBy !== undefined && (typeof m.respondBy !== "number" || !(now <= m.respondBy))) return null;
  return { title: m.title.slice(0, TITLE_MAX), body: m.body.slice(0, BODY_MAX), url: sameOrigin(m.url, origin), tag: m.tag, sentAt: m.sentAt };
}

/** An absolute address on this origin; anything else opens the check-in. */
function sameOrigin(raw: unknown, origin: string): string {
  if (typeof raw === "string") {
    try {
      const u = new URL(raw, origin);
      if (u.origin === origin) return u.href;
    } catch { /* not a URL: the check-in */ }
  }
  return new URL(CHECKIN, origin).href;
}

const TIME = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" });

/**
 * "sekarang" within a minute, otherwise the local clock time ("08.00"). A time ahead of now (this device's clock is behind the
 * server's) is also "sekarang": a reminder that just arrived never shows a later time.
 */
export function whenLabel(sentAt: number, now: number, nowWord: string): string {
  return now - sentAt < 60_000 ? nowWord : TIME.format(sentAt);
}

/**
 * After a check-in, or after the banner was tapped: closes reminders still in the tray and clears the app badge.
 * Test notifications stay; they are not reminders. Every call is guarded, because each API is missing somewhere.
 */
export async function clearReminders(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    const list = (await reg?.getNotifications?.({ tag: "checkin" })) ?? [];
    for (const n of list) n.close();
  } catch { /* no worker or no Notifications API: nothing in the tray to close */ }
  try {
    const nav = navigator as Navigator & { clearAppBadge?: () => Promise<void> };
    await nav.clearAppBadge?.();
  } catch { /* no Badging API, or not allowed here */ }
}

/**
 * A check-in reminder tapped in the system tray (D34): the service worker opens the app with `?checkin=1&via=notification`.
 * The address is cleaned at once (so the check-in card does not also grab focus), and the banner shows its moods as soon as it
 * can (after loading and signing in). Held here because the app can still be loading when this is known.
 */
let quickPending = false;
export const QUICK_EVENT = "rasa:quick-checkin";

/** True when this address came from a tapped check-in reminder. Strips the marker and the check-in request from the address. */
export function takeQuickFromUrl(href: string = location.href): boolean {
  const u = new URL(href, location.origin);
  if (u.searchParams.get("via") !== "notification") return false;
  u.searchParams.delete("via");
  u.searchParams.delete("checkin");
  history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  quickPending = true;
  dispatchEvent(new Event(QUICK_EVENT));
  return true;
}

/** Taken once by the banner. */
export function takeQuickPending(): boolean {
  const was = quickPending;
  quickPending = false;
  return was;
}
