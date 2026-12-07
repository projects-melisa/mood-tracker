import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countCheckins, stringsFor, tpl } from "./i18n";
import { CONSENT_VERSION, useAuth } from "./lib/auth";
import { EVENTS, takeAuthLinkResult, type AuthLinkResult } from "./lib/internal";
import { takeQuickFromUrl } from "./lib/notify";
import type { Entry } from "./lib/db";
import { usePrefs } from "./lib/prefs";
import { useSyncStatus } from "./lib/sync";
import { modeOf, StoreContext, type Store, type Tab } from "./store";
import Consent from "./views/Consent";
import Help from "./views/Help";
import History from "./views/History";
import Insights from "./views/Insights";
import InstallSheet from "./views/InstallSheet";
import LocalDataDialog from "./views/LocalData";
import Privacy from "./views/Privacy";
import PushBanner from "./views/PushBanner";
import Settings from "./views/Settings";
import SignIn from "./views/SignIn";
import Summary from "./views/Summary";
import Today from "./views/Today";

const TABS: { id: Exclude<Tab, "privacy" | "summary">; icon: string }[] = [
  { id: "today", icon: "M12 4v16M4 12h16" },
  { id: "history", icon: "M4 5h16v15H4zM4 10h16M9 3v4M15 3v4" },
  { id: "insights", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { id: "settings", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" },
];

const DECLINED_KEY = "rasa.consent-declined";

function tabFromUrl(): Tab {
  const tab = new URLSearchParams(location.search).get("tab");
  return tab === "history" || tab === "insights" || tab === "settings" || tab === "privacy" || tab === "summary" ? tab : "today";
}

type NoticeProps = { text: string; dismiss: string; onDismiss: () => void; reload?: string; alert?: boolean };

/** A message from the data layer. Errors are an alert; "email changed" is plain information and sits inside the page's status region. */
function Notice({ text, dismiss, onDismiss, reload, alert }: NoticeProps) {
  return (
    <div className="notice no-print" role={alert ? "alert" : undefined}>
      <span>{text}</span>
      {reload && <button className="btn small" onClick={() => location.reload()}>{reload}</button>}
      <button className="btn ghost small" onClick={onDismiss}>{dismiss}</button>
    </div>
  );
}

export default function App() {
  const [prefs] = usePrefs();
  const auth = useAuth();
  const sync = useSyncStatus();
  const mode = modeOf(auth);
  const t = useMemo(() => stringsFor(mode), [mode]);
  const [tab, setTab] = useState<Tab>(tabFromUrl);
  const previous = useRef<Tab>("today");
  const [editing, setEditing] = useState<Entry | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [helpOpen, setHelpOpen] = useState(false);
  // Messages from the data layer, which reports them as window events (see src/lib/internal.ts).
  const [banner, setBanner] = useState<"email-changed" | "link-error" | "db-blocked" | "db-error" | null>(null);

  // "Keep on this device only" is remembered per account and consent version, so the question comes back when the version goes up (PR-07).
  const [declined, setDeclined] = useState(() => localStorage.getItem(DECLINED_KEY));
  const [justAgreed, setJustAgreed] = useState(false);
  const [deferUpload, setDeferUpload] = useState(false);
  const declinedNow = auth.userId !== null && declined === `${auth.userId}:${CONSENT_VERSION}`;
  const needsConsent = auth.status === "signed-in" && (auth.consent === "none" || auth.consent === "outdated");
  const showConsent = needsConsent && !declinedNow && !justAgreed && tab !== "privacy";
  const decideLocalData = auth.status === "signed-in" && auth.consent === "given" && auth.localDecision !== "none" && !deferUpload;
  // Rasa needs an account (D30): nobody signed in sees the app, only the sign-in screen, the privacy notice and the help panel.
  // A build without a backend ("unconfigured") cannot sign anyone in, so it runs on the device as before.
  const gate = auth.status === "signed-out" ? "signin" : auth.status === "loading" ? "loading" : null;
  const screen = showConsent ? "consent" : gate === "loading" ? "loading" : gate === "signin" && tab !== "privacy" ? "signin" : tab;

  const rememberDecline = useCallback((userId: string | null) => {
    if (!userId) return;
    const value = `${userId}:${CONSENT_VERSION}`;
    try { localStorage.setItem(DECLINED_KEY, value); } catch { /* private mode: the question simply comes back next launch */ }
    setDeclined(value);
  }, []);

  // Consent that goes from given to none during a session was withdrawn here or on another device: don't ask again right away.
  const lastConsent = useRef(auth.consent);
  useEffect(() => {
    if (lastConsent.current === "given" && auth.consent === "none") rememberDecline(auth.userId);
    if (auth.consent === "given") setJustAgreed(false);
    lastConsent.current = auth.consent;
  }, [auth.consent, auth.userId, rememberDecline]);
  useEffect(() => { if (auth.localDecision === "none") setDeferUpload(false); }, [auth.localDecision]);

  const openConsent = useCallback(() => {
    try { localStorage.removeItem(DECLINED_KEY); } catch { /* nothing stored, nothing to remove */ }
    setDeclined(null); setJustAgreed(false);
    setTab("today");
  }, []);

  useEffect(() => {
    if (prefs.theme === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = prefs.theme;
  }, [prefs.theme]);

  // Every screen has its own title (WCAG 2.4.2).
  const screenTitle = screen === "consent" ? t.consentTitle : screen === "signin" ? t.signInTitle : screen === "loading" ? t.loading
    : screen === "privacy" ? t.privacyLink : screen === "summary" ? t.summaryTitle : t[screen];
  useEffect(() => { document.title = `${screenTitle} · Rasa`; }, [screenTitle]);

  // After choosing a tab, focus would stay on the (already chosen) nav item. It moves to the new screen's heading instead, so Tab
  // continues from the content and a screen reader announces where it landed (WCAG 2.4.3). The skip link uses the same move.
  // A tab change has already scrolled to the top, so it keeps preventScroll; the skip link can be used from anywhere on a scrolled page,
  // so it lets the browser bring the heading into view (scroll-padding keeps it clear of the bars; WCAG 2.4.7).
  // A screen without a heading sends focus to the main region, so the skip link never leaves it where it was.
  const main = useRef<HTMLElement>(null);
  const focusHeading = useCallback((scroll = false) => {
    const target = main.current?.querySelector("h1") ?? main.current;
    if (!target) return;
    target.setAttribute("tabindex", "-1");
    target.focus(scroll ? undefined : { preventScroll: true });
  }, []);
  const shownTab = useRef(tab);
  useEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    // Focus already went to something on the new screen (a reminder tapped from another tab puts it on the check-in): leave it there.
    const at = document.activeElement;
    if (at && at !== main.current && main.current?.contains(at)) return;
    focusHeading();
  }, [tab, focusHeading]);

  // Signing in or out swaps the whole screen: focus goes to the new screen's heading instead of being lost with the old one.
  // The first load (from "loading") leaves focus where the browser put it.
  const shownGate = useRef(gate);
  useEffect(() => {
    if (shownGate.current === gate) return;
    const from = shownGate.current;
    shownGate.current = gate;
    if (from !== "loading" && gate !== "loading") focusHeading();
  }, [gate, focusHeading]);

  // A reminder opened while the app is already open: a tapped system notification, or the in-app banner.
  const openFromNotification = useCallback((href: string) => {
    // A tapped check-in reminder: Hari ini, and the banner asks for the mood (D34). The card keeps its place.
    if (takeQuickFromUrl(href)) { setTab(tabFromUrl()); return; }
    const url = new URL(href, location.origin);
    history.replaceState(null, "", url.pathname + url.search);
    setTab(tabFromUrl());
    window.dispatchEvent(new Event("rasa:checkin"));
  }, []);

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener("online", on); addEventListener("offline", off);
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === "open" && typeof e.data.url === "string") openFromNotification(e.data.url);
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    // A sign-in link that was opened: only a changed email address or a failure needs saying.
    // The lib keeps the result until someone takes it, so a link that finished before this effect ran is not lost,
    // and taking it in both places means it is shown once.
    const showLink = (result: AuthLinkResult | null) => {
      if (result === "email-changed") setBanner("email-changed");
      else if (result === "error") setBanner("link-error");
    };
    showLink(takeAuthLinkResult());
    const onLink = (e: Event) => showLink(takeAuthLinkResult() ?? (e as CustomEvent<AuthLinkResult>).detail);
    // Another tab holds the local database at an older version: nothing works until it is closed.
    const onDbBlocked = () => setBanner("db-blocked");
    // The local database could not be read at all.
    const onDbError = () => setBanner("db-error");
    addEventListener(EVENTS.authLink, onLink);
    addEventListener(EVENTS.dbUpgradeNeeded, onDbBlocked);
    addEventListener(EVENTS.dbError, onDbError);
    return () => {
      removeEventListener("online", on); removeEventListener("offline", off); navigator.serviceWorker?.removeEventListener("message", onMsg);
      removeEventListener(EVENTS.authLink, onLink); removeEventListener(EVENTS.dbUpgradeNeeded, onDbBlocked); removeEventListener(EVENTS.dbError, onDbError);
    };
  }, [openFromNotification]);

  const go = useCallback((next: Tab) => {
    // Privacy and the summary are pages you step into and back out of.
    setTab((cur) => { if ((next === "privacy" || next === "summary") && cur !== "privacy" && cur !== "summary") previous.current = cur; return next; });
    history.replaceState(null, "", next === "today" ? "/" : `/?tab=${next}`);
    scrollTo({ top: 0 });
  }, []);
  const goBack = useCallback(() => go(previous.current), [go]);
  const edit = useCallback((e: Entry | null) => { setEditing(e); if (e) go("today"); }, [go]);

  const openHelp = useCallback(() => setHelpOpen(true), []);

  const store = useMemo<Store>(
    () => ({ t, mode, go, goBack, edit, editing, openConsent, openHelp }),
    [t, mode, go, goBack, edit, editing, openConsent, openHelp],
  );

  return (
    <StoreContext.Provider value={store}>
      <div className="app">
        {/* preventDefault keeps the address as it is (no "#main" appended to ?tab=…); focus goes where a tab change sends it. */}
        <a className="skip-link no-print" href="#main" onClick={(e) => { e.preventDefault(); focusHeading(true); }}>{t.skipToContent}</a>
        {/* A live region has to be in the page before its text appears, or a screen reader may not announce it (WCAG 4.1.3).
            Only going offline is announced; the pending count changes often and is read when someone moves through the page. */}
        <div className="statusbar no-print">
          <div role="status">{!online && <div className="offline">{t.offline}</div>}</div>
          {mode === "account" && sync.pending > 0 && <div className="sync-pill">{tpl(t.pendingSync, { count: countCheckins(t, sync.pending) })}</div>}
        </div>
        <div role="status">
          {banner === "email-changed" && <Notice text={t.authLinkEmailChanged} dismiss={t.dismiss} onDismiss={() => setBanner(null)} />}
        </div>
        {banner && banner !== "email-changed" && (
          <Notice alert text={{ "link-error": t.authLinkError, "db-blocked": t.dbUpgradeNeeded, "db-error": t.dbError }[banner]} dismiss={t.dismiss} onDismiss={() => setBanner(null)}
            reload={banner === "db-blocked" || banner === "db-error" ? t.reload : undefined} />
        )}
        {/* A reminder that arrives while Rasa is open and in front. Fixed at the top; its buttons come before help in Tab order only while it shows. */}
        <PushBanner enabled={gate === null && !showConsent && !helpOpen && !decideLocalData} onOpen={openFromNotification} onFocusLost={focusHeading} />
        {/* One DOM order at every width: help, then navigation, then the screen. From 1024px CSS turns .rail into a side column;
            below that it is display: contents, so the top bar and the fixed tab bar behave as before. */}
        <div className="rail no-print">
          <header className="topbar">
            <span className="brand"><img src="/icons/icon.svg" alt="" width={28} height={28} loading="lazy" />{t.appName}</span>
            <button className="help-btn" onClick={openHelp}>{t.helpNow}</button>
          </header>
          {!gate && <nav className="tabbar" aria-label={t.mainNav}>
            {TABS.map((x) => (
              <button key={x.id} className={tab === x.id ? "on" : ""} aria-current={tab === x.id ? "page" : undefined} onClick={() => go(x.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={x.icon} /></svg>
                <span>{t[x.id]}</span>
              </button>
            ))}
          </nav>}
        </div>
        <main className="page" id="main" data-screen={screen} ref={main}>
          {screen === "loading" ? (
            <p className="muted gate-loading" role="status">{t.loading}</p>
          ) : screen === "signin" ? (
            <SignIn />
          ) : showConsent ? (
            <Consent onDone={(r) => { if (r === "declined") rememberDecline(auth.userId); else setJustAgreed(true); }} />
          ) : (
            <>
              {tab === "today" && <Today />}
              {tab === "history" && <History />}
              {tab === "insights" && <Insights />}
              {tab === "settings" && <Settings />}
              {tab === "privacy" && <Privacy />}
              {tab === "summary" && <Summary />}
            </>
          )}
        </main>
        {/* Also on the sign-in screen: a new device starts there, and on iPhone the home-screen app keeps its own storage, so
            adding it first means signing in once, inside the app (D35). */}
        <InstallSheet beforeSignIn={gate === "signin"}
          hidden={gate === "loading" || showConsent || decideLocalData || helpOpen || tab === "privacy" || (gate === null && (tab === "summary" || tab === "settings"))} />
        <Help open={helpOpen} onClose={() => setHelpOpen(false)} />
        <LocalDataDialog open={decideLocalData} onClose={() => setDeferUpload(true)} />
      </div>
    </StoreContext.Provider>
  );
}
