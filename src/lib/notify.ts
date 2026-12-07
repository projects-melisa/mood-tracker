// Reminders that arrive while Rasa is open (the in-app banner), and clearing reminders once they are no longer needed.
// The service worker side is in public/sw.js; the message shape is InAppPushMessage in shared/api-contract.ts.
import type { InAppPushMessage } from "../../shared/api-contract";

/** A reminder the banner can show: the same fixed, generic text as the system notification (never mood data). */
export type Notice = { title: string; body: string; url: string; tag: InAppPushMessage["tag"]; sentAt: number };

/** How long the banner stays when nobody is touching, hovering over or focused in it (WCAG 2.2.1: it pauses for all of those). */
export const BANNER_MS = 6000;
/** Swipe up to dismiss: past this share of the card's height, or faster than this many px/ms. Under `tap` px it was a tap. */
export const SWIPE = { share: 0.4, speed: 0.5, tap: 8 } as const;

const CHECKIN = "/?checkin=1";
const TITLE_MAX = 120;
const BODY_MAX = 300;

/** Checks a message from the service worker. Anything that is not a well-formed v1 push message is null. */
export function readNotice(data: unknown, origin: string): Notice | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Partial<Record<keyof InAppPushMessage, unknown>>;
  if (m.type !== "rasa:push" || m.v !== 1) return null;
  if (typeof m.title !== "string" || !m.title.trim() || typeof m.body !== "string" || !m.body.trim()) return null;
  if (m.tag !== "checkin" && m.tag !== "test") return null;
  if (typeof m.sentAt !== "number" || !Number.isFinite(m.sentAt)) return null;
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

/** "sekarang" within a minute either side of now, otherwise the local clock time ("08.00"). A push lives at most an hour. */
export function whenLabel(sentAt: number, now: number, nowWord: string): string {
  return Math.abs(now - sentAt) < 60_000 ? nowWord : TIME.format(sentAt);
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
