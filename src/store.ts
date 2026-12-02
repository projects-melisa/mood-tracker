import { createContext, useContext } from "react";
import type { Entry } from "./db";
import { STRINGS, type Lang, type Strings } from "./i18n";
import { DEFAULT_TAGS, type Tag } from "./moods";

export type Prefs = {
  lang: Lang;
  theme: "auto" | "light" | "dark";
  tags: Tag[];
  reminderTimes: string[];
  skipIfLogged: boolean;
};

const KEY = "rasa.prefs";

export function loadPrefs(fallbackLang: Lang): Prefs {
  const base: Prefs = { lang: fallbackLang, theme: "auto", tags: DEFAULT_TAGS, reminderTimes: ["20:00"], skipIfLogged: true };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved ? { ...base, ...saved } : base;
  } catch {
    return base;
  }
}

export function savePrefs(p: Prefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode: prefs stay in memory */ }
}

export type Store = {
  t: Strings;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  entries: Entry[];
  reload: () => Promise<void>;
  edit: (e: Entry | null) => void;
  editing: Entry | null;
  go: (tab: Tab) => void;
};

export type Tab = "today" | "history" | "insights" | "settings";

export const StoreContext = createContext<Store | null>(null);
export const useStore = () => {
  const s = useContext(StoreContext);
  if (!s) throw new Error("no store");
  return { ...s, t: s.t ?? STRINGS.en };
};
