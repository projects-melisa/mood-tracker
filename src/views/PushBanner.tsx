import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from "react";
import { tpl } from "../i18n";
import { BANNER_MS, clearReminders, QUICK_EVENT, readNotice, SWIPE, takeQuickPending, whenLabel, type Notice } from "../lib/notify";
import { useStore } from "../store";
import { Icon } from "./Icon";
import PushCheckIn from "./PushCheckIn";

type Props = {
  /** False on loading, sign-in and consent, and while Help or the local-data question is open: the system notification shows instead. */
  enabled: boolean;
  /** Opens the reminder's address the way a tapped system notification does (App: openFromNotification). */
  onOpen: (url: string) => void;
  /** Where focus goes when the banner closes with focus inside and the element focused before it is gone: the screen heading. */
  onFocusLost: () => void;
};

/** Matches the 0.2s fade or slide in src/styles.css (.push-banner.leaving). */
const LEAVE_MS = 200;
const dialogOpen = () => document.querySelector(".dialog-root") !== null;
const NO_HOLD = { hover: false, focus: false, touch: false };
/** Long enough for a screen reader to notice the status region was emptied before the same text comes back. */
const REANNOUNCE_MS = 100;
/** How long "Tersimpan" stays after a check-in made in the banner (paused the same way as the reminder). */
export const SAVED_MS = 6000;
/** Taps on the moods are ignored while the banner drops in: a finger already on its way to the top of the page is not an answer. */
export const ARRIVE_MS = 450;

/** ask: the reminder with its mood buttons. fill: a mood was picked and the next steps are open. saved: the check-in is in. */
type Phase = "ask" | "fill" | "saved";
/** Reminders that ask for a check-in carry their mood buttons; "Pengingat aktif" (the welcome) opens the app and asks nothing. */
const asksCheckin = (url: string) => { try { return new URL(url).searchParams.has("checkin"); } catch { return false; } };

/**
 * A reminder that arrives while Rasa is open and in front, shown the way a phone shows a notification over an app in use:
 * a card at the top that drops in, goes away by itself after a while, and can be closed, swiped up or tapped to check in.
 *
 * The service worker asks first (public/sw.js, message v1) and this answers on the port it sent: `{ shown: true }` only when the
 * banner is really up, so the system notification stays quiet only then. The card never takes focus; a polite status region
 * that is always in the page says what arrived (WCAG 4.1.3), even when the same text comes twice.
 *
 * It goes by itself after BANNER_MS. That meets 2.2.1 because the banner is not essential: the same check-in is always on
 * Hari ini, and the status region has already said the text. Pausing while it is hovered, touched, focused or the tab is
 * hidden is a courtesy on top, not the reason it conforms. Swiping has a single-pointer alternative, the close button (2.5.1).
 */
export default function PushBanner({ enabled, onOpen, onFocusLost }: Props) {
  const { t, openHelp } = useStore();
  const [notice, setNotice] = useState<Notice | null>(null);
  // Bumped by every push shown: restarts the timer when a second one replaces the text in place.
  const [arrival, setArrival] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [said, setSaid] = useState("");
  const [hold, setHold] = useState(NO_HOLD);
  const [hidden, setHidden] = useState(() => document.visibilityState === "hidden");
  const [phase, setPhase] = useState<Phase>("ask");
  const [savedLine, setSavedLine] = useState({ line: "", hard: false });
  const [fresh, setFresh] = useState(false);
  const savedText = useRef<HTMLParagraphElement>(null);
  const card = useRef<HTMLElement>(null);
  /** The element that had focus before focus came into the banner, to go back to when it closes. */
  const before = useRef<HTMLElement | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const drag = useRef<{ id: number; y0: number; t0: number; dy: number; moved: boolean } | null>(null);
  /** A swipe ends with a click on the button under the finger; that click must not open the check-in. */
  const swallowClick = useRef(false);
  /** Stops listening for the end of a press anywhere in the window (see onPointerDown). */
  const stopWatchingRelease = useRef<(() => void) | null>(null);
  /** What the status region says now, and the timer that puts the same text back after emptying it. */
  const saying = useRef("");
  const sayTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /** A live region is only read when its text changes, so the same text again is emptied first and put back a moment later. */
  function say(text: string) {
    clearTimeout(sayTimer.current);
    if (text && text === saying.current) {
      setSaid("");
      sayTimer.current = setTimeout(() => setSaid(text), REANNOUNCE_MS);
    } else {
      setSaid(text);
    }
    saying.current = text;
  }

  /** Gone at once, no animation: the screen is about to change, or something more important took over. */
  function remove() {
    clearTimeout(leaveTimer.current);
    stopWatchingRelease.current?.();
    drag.current = null;
    setNotice(null); setLeaving(false); setDragging(false); setHold(NO_HOLD); say(""); setPhase("ask"); setFresh(false);
  }

  /** The banner closes with focus inside: put focus back where it was, or on the screen heading. Never leave it on the body. */
  function returnFocus() {
    if (!card.current?.contains(document.activeElement)) return;
    if (before.current?.isConnected && !card.current.contains(before.current)) before.current.focus({ preventScroll: true });
    else onFocusLost();
  }

  function dismiss() {
    if (!notice || leaving) return;
    returnFocus();
    setLeaving(true);
    leaveTimer.current = setTimeout(remove, LEAVE_MS);
  }

  function open() {
    if (swallowClick.current) { swallowClick.current = false; return; }
    if (!notice) return;
    const url = notice.url;
    remove();
    onOpen(url);
    void clearReminders();
  }

  // Timers and listeners call the latest versions without re-subscribing.
  const latest = useRef({ dismiss, remove, say, enabled, t, phase });
  latest.current = { dismiss, remove, say, enabled, t, phase };

  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const onMessage = (e: MessageEvent) => {
      const data: unknown = e.data;
      if (typeof data !== "object" || data === null || (data as { type?: unknown }).type !== "rasa:push") return;
      const n = readNotice(data, location.origin);
      const show = n !== null && latest.current.enabled && document.visibilityState === "visible" && !dialogOpen();
      if (show && latest.current.phase === "fill") {
        // A check-in is being filled in: another reminder does not wipe it. It is up, so the system stays quiet.
      } else if (show) {
        clearTimeout(leaveTimer.current);
        // A swipe that just dismissed the last one left its offset on the card; this one starts where a banner rests.
        if (!drag.current?.moved) card.current?.style.removeProperty("--pb-dy");
        setNotice(n); setLeaving(false); setArrival((a) => a + 1); setPhase("ask"); setFresh(true);
        latest.current.say(tpl(latest.current.t.pushBannerSr, { title: n.title, body: n.body }));
      }
      // Answered right away, after the update is scheduled. A page that cannot show it says so, and the system notification shows.
      try { e.ports?.[0]?.postMessage({ shown: show }); } catch { /* the worker stopped waiting */ }
    };
    sw.addEventListener("message", onMessage);
    return () => sw.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const onVisibility = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimeout(leaveTimer.current);
      clearTimeout(sayTimer.current);
      stopWatchingRelease.current?.();
    };
  }, []);

  // A check-in reminder tapped in the system tray (D34): the moods drop in as soon as the banner may show, and stay until answered
  // or closed (the person came here to answer). Waits through loading, signing in and the consent question.
  useEffect(() => {
    const show = () => {
      if (!latest.current.enabled || dialogOpen() || latest.current.phase === "fill" || !takeQuickPending()) return;
      clearTimeout(leaveTimer.current);
      card.current?.style.removeProperty("--pb-dy");
      const tt = latest.current.t;
      setNotice({ title: tt.pbQuickTitle, body: tt.pbQuickBody, url: new URL("/?checkin=1", location.origin).href, tag: "checkin", sentAt: Date.now(), sticky: true });
      setLeaving(false); setArrival((a) => a + 1); setPhase("ask"); setFresh(true);
      latest.current.say(tpl(tt.pushBannerSr, { title: tt.pbQuickTitle, body: tt.pbQuickBody }));
      void clearReminders();
    };
    if (enabled) show();
    addEventListener(QUICK_EVENT, show);
    return () => removeEventListener(QUICK_EVENT, show);
  }, [enabled]);

  // Help, signing out or the local-data question took over: the banner goes at once.
  const up = notice !== null;
  useEffect(() => { if (up && !enabled) latest.current.remove(); }, [up, enabled]);
  // So does any other dialog (a confirmation in Riwayat or Pengaturan), which is added at the end of the body.
  useEffect(() => {
    if (!up) return;
    const watch = new MutationObserver(() => { if (dialogOpen()) latest.current.remove(); });
    watch.observe(document.body, { childList: true });
    return () => watch.disconnect();
  }, [up]);

  useEffect(() => {
    if (!fresh) return;
    const id = setTimeout(() => setFresh(false), ARRIVE_MS);
    return () => clearTimeout(id);
  }, [fresh, arrival]);

  // While a check-in is being filled in nothing runs out: the person is answering, and closing would lose what they chose.
  const held = hold.hover || hold.focus || hold.touch || hidden;
  useEffect(() => {
    if (!up || leaving || held || phase === "fill" || (phase === "ask" && notice?.sticky)) return;
    const id = setTimeout(() => latest.current.dismiss(), phase === "saved" ? SAVED_MS : BANNER_MS);
    return () => clearTimeout(id);
  }, [up, arrival, leaving, held, phase, notice?.sticky]);

  function saved(line: string, hard: boolean) {
    const inside = card.current?.contains(document.activeElement) || document.activeElement === document.body;
    setSavedLine({ line, hard });
    setPhase("saved");
    say(tpl(t.pbSavedSr, { more: line }));
    // The step that had focus is gone; the result takes it, so the keyboard stays in the banner until it closes.
    if (inside) setTimeout(() => savedText.current?.focus({ preventScroll: true }), 0);
  }

  function onFocus(e: FocusEvent<HTMLElement>) {
    const from = e.relatedTarget as HTMLElement | null;
    if (!card.current?.contains(from)) before.current = from && from !== document.body ? from : null;
    setHold((h) => ({ ...h, focus: true }));
  }
  function onBlur(e: FocusEvent<HTMLElement>) {
    if (!card.current?.contains(e.relatedTarget as Node | null)) setHold((h) => ({ ...h, focus: false }));
  }
  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    // Escape closes a reminder or "Tersimpan", never a check-in being filled in: that takes the button that says it discards.
    if (e.key === "Escape" && phase !== "fill") { e.preventDefault(); dismiss(); }
  }

  /**
   * A mouse that presses on the card and lets go outside it sends pointerup to whatever is under it, not to the card (only a
   * swipe captures the pointer). So the end of the press is heard on the window as well; otherwise the timer stays paused.
   */
  function watchRelease(id: number) {
    stopWatchingRelease.current?.();
    const end = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      setHold((h) => ({ ...h, touch: false }));
      if (drag.current?.id === id && !drag.current.moved) drag.current = null;
    };
    const stop = () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stopWatchingRelease.current = null;
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stopWatchingRelease.current = stop;
  }

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    swallowClick.current = false;
    setHold((h) => ({ ...h, touch: true }));
    watchRelease(e.pointerId);
    // Only a reminder or a "Tersimpan" can be swiped away; an open check-in is closed with its button, so nothing goes by accident.
    if ((e.pointerType === "mouse" && e.button !== 0) || (e.target as Element).closest(".pb-close") || phase === "fill") return;
    drag.current = { id: e.pointerId, y0: e.clientY, t0: e.timeStamp, dy: 0, moved: false };
  }
  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id || !card.current) return;
    d.dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(d.dy) >= SWIPE.tap) {
      // Captured only once it is a swipe, so a plain tap still clicks the button under it.
      d.moved = true;
      // Also straight on the element: the transition must stop now, not one render later.
      card.current.classList.add("dragging");
      setDragging(true);
      try { card.current.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    }
    if (!d.moved) return;
    // Up follows the finger; down gives a little and stops, as a notification does.
    const shift = d.dy < 0 ? d.dy : Math.min(12, d.dy * 0.2);
    card.current.style.setProperty("--pb-dy", `${shift}px`);
  }
  function onPointerUp(e: PointerEvent<HTMLElement>) {
    setHold((h) => ({ ...h, touch: false }));
    const d = drag.current;
    drag.current = null;
    if (!d || e.pointerId !== d.id || !d.moved) return;
    d.dy = e.clientY - d.y0;
    card.current?.classList.remove("dragging");
    setDragging(false);
    // The click that ends this gesture comes right after, in the same task; a later Enter must still open.
    swallowClick.current = true;
    setTimeout(() => { swallowClick.current = false; }, 0);
    const height = card.current?.offsetHeight || 1;
    const speed = -d.dy / Math.max(1, e.timeStamp - d.t0);
    if (-d.dy > SWIPE.share * height || speed > SWIPE.speed) dismiss();
    else card.current?.style.setProperty("--pb-dy", "0px");
  }
  function onPointerCancel(e: PointerEvent<HTMLElement>) {
    setHold((h) => ({ ...h, touch: false }));
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    card.current?.classList.remove("dragging");
    setDragging(false);
    card.current?.style.setProperty("--pb-dy", "0px");
  }

  const when = notice ? whenLabel(notice.sentAt, Date.now(), t.pushBannerNow) : "";
  const interactive = notice !== null && asksCheckin(notice.url);
  const meta = notice && (
    <span className="pb-meta">
      <span className="pb-app">{t.appName}</span>{" "}
      <span aria-hidden="true">·</span>{" "}
      <time dateTime={new Date(Math.min(notice.sentAt, Date.now())).toISOString()}>{when}</time>
    </span>
  );
  const classes = ["push-banner", "no-print", leaving && "leaving", dragging && "dragging", phase === "fill" && "engaged", fresh && "arriving"].filter(Boolean).join(" ");
  return (
    <>
      <p className="sr-only" role="status">{said}</p>
      {notice && (
        <section ref={card} className={classes} aria-label={t.pushBannerLabel}
          onFocus={onFocus} onBlur={onBlur} onKeyDown={onKeyDown}
          onPointerEnter={() => setHold((h) => ({ ...h, hover: true }))} onPointerLeave={() => setHold((h) => ({ ...h, hover: false }))}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
          {phase === "ask" ? (
            <button type="button" className="pb-open" onClick={open}>
              <img className="pb-icon" src="/icons/icon.svg" alt="" width={36} height={36} draggable={false} />
              {meta}{" "}
              <span className="pb-title">{notice.title}</span>{" "}
              <span className="pb-body">{notice.body}</span>
              {" "}<span className="sr-only">{t.pushBannerOpen}</span>
            </button>
          ) : (
            <div className="pb-head">
              <img className="pb-icon small" src="/icons/icon.svg" alt="" width={24} height={24} draggable={false} />
              {meta}
            </div>
          )}
          <button type="button" className="icon-btn pb-close" aria-label={phase === "fill" ? t.pbDiscard : t.pushBannerClose} onClick={dismiss}><Icon name="close" /></button>
          {interactive && phase !== "saved" && (
            <div className="pb-quick"><PushCheckIn onStart={() => setPhase("fill")} onSaved={saved} /></div>
          )}
          {phase === "saved" && (
            <div className="pb-saved">
              <Icon name="check" />
              <p ref={savedText} tabIndex={-1}><strong>{t.saved}</strong>{savedLine.line && <> <span>{savedLine.line}</span></>}</p>
              {savedLine.hard && <button type="button" className="link pb-help" onClick={openHelp}>{t.helpNow}</button>}
            </div>
          )}
          <span className="pb-grabber" aria-hidden="true" />
        </section>
      )}
    </>
  );
}
