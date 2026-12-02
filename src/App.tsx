import { useCallback, useEffect, useMemo, useState } from "react";
import { allEntries, type Entry } from "./db";
import { detectLang, STRINGS } from "./i18n";
import { loadPrefs, savePrefs, StoreContext, type Prefs, type Store, type Tab } from "./store";
import Today from "./views/Today";
import History from "./views/History";
import Insights from "./views/Insights";
import Settings from "./views/Settings";

const TABS: { id: Tab; icon: string }[] = [
  { id: "today", icon: "M12 4v16M4 12h16" },
  { id: "history", icon: "M4 5h16v15H4zM4 10h16M9 3v4M15 3v4" },
  { id: "insights", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { id: "settings", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" },
];

function tabFromUrl(): Tab {
  const q = new URLSearchParams(location.search);
  const tab = q.get("tab");
  return tab === "history" || tab === "insights" || tab === "settings" ? tab : "today";
}

export default function App() {
  const [prefs, setPrefsState] = useState<Prefs>(() => loadPrefs(detectLang()));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [tab, setTab] = useState<Tab>(tabFromUrl);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [online, setOnline] = useState(navigator.onLine);

  const reload = useCallback(async () => setEntries(await allEntries()), []);
  useEffect(() => { void reload(); }, [reload]);

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((old) => { const next = { ...old, ...p }; savePrefs(next); return next; });
  }, []);

  useEffect(() => {
    document.documentElement.lang = prefs.lang;
    if (prefs.theme === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = prefs.theme;
  }, [prefs.lang, prefs.theme]);

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener("online", on); addEventListener("offline", off);
    // A notification tapped while the app is already open.
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type !== "open") return;
      const url = new URL(e.data.url);
      history.replaceState(null, "", url.pathname + url.search);
      setTab(tabFromUrl());
      window.dispatchEvent(new Event("rasa:checkin"));
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => { removeEventListener("online", on); removeEventListener("offline", off); navigator.serviceWorker?.removeEventListener("message", onMsg); };
  }, []);

  const go = useCallback((next: Tab) => {
    setTab(next);
    history.replaceState(null, "", next === "today" ? "/" : `/?tab=${next}`);
    scrollTo({ top: 0 });
  }, []);

  const edit = useCallback((e: Entry | null) => { setEditing(e); if (e) go("today"); }, [go]);

  const t = STRINGS[prefs.lang];
  const store = useMemo<Store>(() => ({ t, prefs, setPrefs, entries, reload, edit, editing, go }), [t, prefs, setPrefs, entries, reload, edit, editing, go]);

  return (
    <StoreContext.Provider value={store}>
      <div className="app">
        {!online && <div className="offline" role="status">{t.offline}</div>}
        <main className="page">
          {tab === "today" && <Today />}
          {tab === "history" && <History />}
          {tab === "insights" && <Insights />}
          {tab === "settings" && <Settings />}
        </main>
        <nav className="tabbar" aria-label="Main">
          {TABS.map((x) => (
            <button key={x.id} className={tab === x.id ? "on" : ""} aria-current={tab === x.id ? "page" : undefined} onClick={() => go(x.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={x.icon} /></svg>
              <span>{t[x.id]}</span>
            </button>
          ))}
        </nav>
      </div>
    </StoreContext.Provider>
  );
}
