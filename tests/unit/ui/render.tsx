import { render } from "@testing-library/react";
import { useCallback, useState, type ReactNode } from "react";
import { vi } from "vitest";
import { stringsFor, STRINGS } from "../../../src/i18n";
import { useAuth } from "../../../src/lib/auth";
import type { Entry } from "../../../src/lib/db";
import { usePrefs } from "../../../src/lib/prefs";
import { modeOf, StoreContext, type Store } from "../../../src/store";

/** English, local-mode catalogue. Tests that need another language or mode ask stringsFor() directly. */
export const t = STRINGS.en;

/**
 * Mounts `ui` in the same store the real App provides, so a view can be tested without the shell.
 * Data comes from the mocked src/lib modules (see fakeLib.ts); the language and mode follow them like in App.
 */
export function renderWithStore(ui: ReactNode, opts: { editing?: Entry | null } = {}) {
  const go = vi.fn(), goBack = vi.fn(), openConsent = vi.fn(), openHelp = vi.fn();
  function Harness() {
    const [prefs] = usePrefs();
    const auth = useAuth();
    const [editing, setEditing] = useState<Entry | null>(opts.editing ?? null);
    const edit = useCallback((e: Entry | null) => setEditing(e), []);
    const mode = modeOf(auth);
    const store: Store = { t: stringsFor(prefs.lang, mode), lang: prefs.lang, mode, go, goBack, edit, editing, openConsent, openHelp };
    return <StoreContext.Provider value={store}>{ui}</StoreContext.Provider>;
  }
  return { go, goBack, openConsent, openHelp, ...render(<Harness />) };
}
