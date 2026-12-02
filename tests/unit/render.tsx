import { render } from "@testing-library/react";
import { useCallback, useState, type ReactNode } from "react";
import { vi } from "vitest";
import { allEntries, type Entry } from "../../src/db";
import { STRINGS } from "../../src/i18n";
import { loadPrefs, StoreContext, type Store } from "../../src/store";

export const t = STRINGS.en;

/**
 * Mounts `ui` inside the same store the real App provides (entries from IndexedDB, edit state),
 * so a view can be tested without the whole shell. `reload` is a spy that still really reloads.
 */
export function renderWithStore(ui: ReactNode, opts: { editing?: Entry | null } = {}) {
  const reload = vi.fn<() => Promise<void>>();
  function Harness() {
    const [entries, setEntries] = useState<Entry[]>([]);
    const [editing, setEditing] = useState<Entry | null>(opts.editing ?? null);
    reload.mockImplementation(async () => setEntries(await allEntries()));
    const edit = useCallback((e: Entry | null) => setEditing(e), []);
    const store: Store = { t, prefs: loadPrefs("en"), setPrefs: vi.fn(), entries, reload, edit, editing, go: vi.fn() };
    return <StoreContext.Provider value={store}>{ui}</StoreContext.Provider>;
  }
  return { reload, ...render(<Harness />) };
}
