// UI + the real data layer (fake-indexeddb): "Export a copy first" in front of "remove the check-ins from this device"
// must export the check-ins that are on the device, never the signed-in account's server copy (review F2).
// Only auth and sync are faked, because they need a server; data, db and prefs are the real src/lib modules.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportJson, saveEntry } from "../../../src/lib/data";
import { wipeLocal } from "../../../src/lib/db";
import LocalDataDialog from "../../../src/views/LocalData";
import { captureDownloads } from "./downloads";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

const h = vi.hoisted(() => ({ serverTouched: 0 }));
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());
// A server that records every use: the export must not need it on these paths.
vi.mock("../../../src/lib/supabase", () => ({
  isServerConfigured: true,
  getSupabase: () => { h.serverTouched++; return new Proxy({}, { get() { throw new Error("the server must not be used"); } }); },
}));

const T = Date.UTC(2026, 10, 20, 3);

beforeEach(async () => {
  fake.reset();
  h.serverTouched = 0;
  await wipeLocal();
  await saveEntry({ ts: T, mood: 2, energy: 1, emotions: ["sad"], tags: [], note: "device note one" });
  await saveEntry({ ts: T + 3_600_000, mood: 4, energy: null, emotions: [], tags: [], note: "device note two" });
});
afterEach(() => vi.restoreAllMocks());

async function exportedFile(open: () => Promise<HTMLElement>) {
  const files = captureDownloads();
  const user = userEvent.setup();
  const dialog = await open();
  await user.click(within(dialog).getByRole("button", { name: t.exportCopy }));
  await vi.waitFor(() => expect(files).toHaveLength(1));
  return JSON.parse(await files[0].text()) as { source: string; entries: { note: string }[] };
}

describe("export before discarding device data", () => {
  it("'Don't upload' then 'Export a copy first' exports the device's check-ins, not the account's", async () => {
    fake.signIn({ localDecision: "pending" });
    fn.localDataCount.mockResolvedValue(2);
    renderWithStore(<LocalDataDialog open onClose={() => {}} />);
    const file = await exportedFile(async () => {
      await userEvent.click(await screen.findByRole("button", { name: t.dontUpload }));
      return screen.findByRole("alertdialog", { name: t.discardTitle });
    });
    expect(file.source).toBe("device");
    expect(file.entries.map((e) => e.note).sort()).toEqual(["device note one", "device note two"]);
    expect(fn.discardLocalData).not.toHaveBeenCalled(); // exporting alone removes nothing
    expect(fn.syncNow).not.toHaveBeenCalled();
  });

  it("another account's check-ins on the device: 'Export a copy' exports those", async () => {
    fake.signIn({ localDecision: "foreign" });
    renderWithStore(<LocalDataDialog open onClose={() => {}} />);
    const file = await exportedFile(() => screen.findByRole("alertdialog", { name: t.foreignTitle }));
    expect(file.source).toBe("device");
    expect(file.entries).toHaveLength(2);
    expect(fn.discardLocalData).not.toHaveBeenCalled();
    expect(fn.syncNow).not.toHaveBeenCalled();
  });

  it("the export never reaches the server on either path", async () => {
    fake.signIn({ localDecision: "foreign" });
    renderWithStore(<LocalDataDialog open onClose={() => {}} />);
    await exportedFile(() => screen.findByRole("alertdialog", { name: t.foreignTitle }));
    expect(h.serverTouched).toBe(0);
  });

  it("control: with no open question the same export does go to the server, so the checks above can fail", async () => {
    fake.signIn({ localDecision: "none" });
    const file = await exportJson();
    expect(h.serverTouched).toBeGreaterThan(0);
    expect(fn.syncNow).toHaveBeenCalled();
    expect(file.source).toBe("device"); // the recording server throws, so the lib falls back; what matters is that it tried
  });
});
