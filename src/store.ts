import { createContext, useContext } from "react";
import { STRINGS, type Lang, type Mode, type Strings } from "./i18n";
import type { AuthState } from "./lib/auth";
import type { Entry } from "./lib/db";

export type { Prefs } from "./lib/prefs";

export type Tab = "today" | "history" | "insights" | "settings" | "privacy" | "summary";

/** Text that depends on where the data lives (PR-10): "account" only once the user signed in and agreed to sync. */
export const modeOf = (auth: AuthState): Mode => (auth.status === "signed-in" && auth.consent === "given" ? "account" : "local");

export type Store = {
  t: Strings;
  lang: Lang;
  mode: Mode;
  go: (tab: Tab) => void;
  /** Back to the tab the user was on before Privacy or the summary. */
  goBack: () => void;
  edit: (e: Entry | null) => void;
  editing: Entry | null;
  /** Shows the consent screen again, after the user chose "keep on this device only". */
  openConsent: () => void;
  /** Opens the "Need help now?" panel, from any screen. */
  openHelp: () => void;
};

export const StoreContext = createContext<Store | null>(null);
export const useStore = () => {
  const s = useContext(StoreContext);
  if (!s) throw new Error("no store");
  return { ...s, t: s.t ?? STRINGS.en };
};
