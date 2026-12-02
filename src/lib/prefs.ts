// Contract stub (ARCHITECTURE.md §7.5). t06 replaces the bodies; signatures are frozen.
import type { Lang } from "../i18n";
import type { Tag } from "../moods";

export type Theme = "auto" | "light" | "dark";
export type Prefs = { lang: Lang; theme: Theme; tags: Tag[]; reminderTimes: string[]; skipIfLogged: boolean };

const todo = (): never => { throw new Error("not implemented"); };

/** localStorage key stays "rasa.prefs" (backward compatible). lang/tags/reminderTimes/skipIfLogged sync to user_settings; theme is local only. */
export function usePrefs(): readonly [Prefs, (patch: Partial<Prefs>) => void] { return todo(); }
export function getPrefs(): Prefs { return todo(); }
export function setPrefs(_patch: Partial<Prefs>): void { todo(); } // marks settingsDirty + requestSync() when a synced field changes
