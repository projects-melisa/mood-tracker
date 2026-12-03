import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { at, entry } from "../helpers";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => fake.reset());

import { stringsFor, tpl } from "../../../src/i18n";
import { AccountError, AuthFlowError } from "../../../src/lib/auth";
import Account from "../../../src/views/Account";
import { captureDownloads } from "./downloads";

afterEach(() => vi.restoreAllMocks());

const ta = stringsFor("account");

describe("Account card: not signed in", () => {
  it("shows the sign-in (Google, then email) with an optional-account explanation", () => {
    renderWithStore(<Account />);
    expect(screen.getByRole("heading", { name: t.accountTitle })).toBeInTheDocument();
    expect(screen.getByText(t.accountIntro)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.signInGoogle })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.signInEmailInstead })).toBeInTheDocument();
    // The sign-in form carries the privacy link; the card does not repeat it.
    expect(screen.getAllByRole("link", { name: t.privacyLink })).toHaveLength(1);
  });

  it("says sign-in is unavailable when the build has no server, and offers no form", () => {
    fake.auth.set((a) => ({ ...a, status: "unconfigured" }));
    renderWithStore(<Account />);
    expect(screen.getByText(t.accountUnconfigured)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.signInGoogle })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: t.privacyLink })).toBeInTheDocument();
  });

  it("shows a loading state while the session is being restored", () => {
    fake.auth.set((a) => ({ ...a, status: "loading" }));
    renderWithStore(<Account />);
    expect(screen.getByText(t.loading)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.signInGoogle })).not.toBeInTheDocument();
  });
});

describe("Account card: signed in", () => {
  beforeEach(() => fake.signIn());

  it("shows who is signed in and the sync status, with pending changes always visible", () => {
    fake.sync.set({ state: "idle", pending: 3, lastSyncedAt: Date.now() - 5 * 60_000, errorCode: null, paused: false });
    renderWithStore(<Account />);
    expect(screen.getByText(tpl(ta.signedInAs, { email: "ada@example.com" }))).toBeInTheDocument();
    expect(screen.getByText(ta.syncIdle)).toBeInTheDocument();
    expect(screen.getByText(tpl(ta.pendingSync, { count: "3 check-in" }))).toBeInTheDocument();
    expect(screen.getByText(/Terakhir sinkron/)).toBeInTheDocument();
  });

  it("names the problem for each sync error code", () => {
    for (const code of ["consent_required", "auth_expired", "server", "quota"] as const) {
      fake.sync.set({ state: "error", pending: 0, lastSyncedAt: null, errorCode: code, paused: false });
      const { unmount } = renderWithStore(<Account />);
      expect(screen.getByText(ta.syncErr[code])).toBeInTheDocument();
      unmount();
    }
  });

  it("shows offline and syncing states", () => {
    fake.sync.set({ state: "offline", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
    const { unmount } = renderWithStore(<Account />);
    expect(screen.getByText(ta.syncOffline)).toBeInTheDocument();
    unmount();
    fake.sync.set({ state: "syncing", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
    renderWithStore(<Account />);
    expect(screen.getByText(ta.syncSyncing)).toBeInTheDocument();
  });

  it("Sync now asks the engine to sync", async () => {
    fake.sync.set({ state: "idle", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
    renderWithStore(<Account />);
    await userEvent.click(screen.getByRole("button", { name: ta.syncNow }));
    expect(fn.syncNow).toHaveBeenCalled();
  });

  it("pauses and resumes sync (PR-28)", async () => {
    const user = userEvent.setup();
    fake.sync.set({ state: "idle", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
    renderWithStore(<Account />);
    await user.click(screen.getByRole("button", { name: ta.pauseSync }));
    expect(fn.setSyncPaused).toHaveBeenCalledWith(true);

    expect(await screen.findByText(ta.syncPaused)).toBeInTheDocument(); // the fake reports paused: true, state "disabled"
    await user.click(screen.getByRole("button", { name: ta.resumeSync }));
    expect(fn.setSyncPaused).toHaveBeenLastCalledWith(false);
    expect(await screen.findByRole("button", { name: ta.pauseSync })).toBeInTheDocument();
  });

  it("only says sync is paused when the engine says paused, not for every 'disabled' state", () => {
    fake.sync.set({ state: "disabled", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
    renderWithStore(<Account />);
    expect(screen.queryByText(ta.syncPaused)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: ta.resumeSync })).not.toBeInTheDocument();
  });

  it("shows a message instead of an unhandled rejection when syncing or pausing fails", async () => {
    const user = userEvent.setup();
    fake.sync.set({ state: "idle", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
    renderWithStore(<Account />);
    fn.syncNow.mockRejectedValueOnce(new Error("idb"));
    await user.click(screen.getByRole("button", { name: ta.syncNow }));
    expect(await screen.findByRole("alert")).toHaveTextContent(ta.authErr.unknown);
    fn.setSyncPaused.mockRejectedValueOnce(new Error("idb"));
    await user.click(screen.getByRole("button", { name: ta.pauseSync }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(ta.authErr.unknown));
  });

  it("without consent, says sync is off and offers to turn it on", async () => {
    fake.signIn({ consent: "none" });
    const { openConsent } = renderWithStore(<Account />);
    expect(screen.getByText(t.syncOffNoConsent)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: ta.pauseSync })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: t.turnOnSync }));
    expect(openConsent).toHaveBeenCalled();
  });

  it("notes device data that was not uploaded yet and lets the user decide", async () => {
    fake.signIn({ localDecision: "pending" });
    fn.localDataCount.mockResolvedValue(7);
    renderWithStore(<Account />);
    expect(await screen.findByText(tpl(ta.localDataNote, { count: "7 check-in" }))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: ta.handleLocalData }));
    expect(await screen.findByRole("dialog", { name: tpl(ta.uploadTitle, { count: "7 check-in" }) })).toBeInTheDocument();
  });
});

describe("Account card: sign out (PR-24)", () => {
  beforeEach(() => fake.signIn());
  const open = async () => { await userEvent.click(screen.getByRole("button", { name: t.signOut })); return screen.findByRole("dialog", { name: t.signOutTitle }); };

  it("has the 'also delete data on this device' box ticked by default and signs out wiping the device", async () => {
    renderWithStore(<Account />);
    const d = await open();
    const box = within(d).getByRole("checkbox", { name: t.wipeOnSignOut });
    expect(box).toBeChecked();
    await userEvent.click(within(d).getByRole("button", { name: t.signOut }));
    expect(fn.signOut).toHaveBeenCalledWith({ wipeDevice: true, discardPending: false });
  });

  it("keeps the data on the device when the box is unticked", async () => {
    renderWithStore(<Account />);
    const d = await open();
    await userEvent.click(within(d).getByRole("checkbox", { name: t.wipeOnSignOut }));
    await userEvent.click(within(d).getByRole("button", { name: t.signOut }));
    expect(fn.signOut).toHaveBeenCalledWith({ wipeDevice: false, discardPending: false });
  });

  it("when check-ins are not on the server yet, warns with the count and offers export, sign out anyway, or cancel", async () => {
    const user = userEvent.setup();
    const files = captureDownloads();
    fake.sync.set({ state: "idle", pending: 4, lastSyncedAt: null, errorCode: null, paused: false });
    fn.signOut.mockRejectedValueOnce(new AccountError("pending_changes"));
    renderWithStore(<Account />);
    const d = await open();
    await user.click(within(d).getByRole("button", { name: t.signOut }));
    const warn = await screen.findByRole("alertdialog", { name: t.pendingTitle });
    expect(warn).toHaveTextContent(tpl(t.pendingBody, { count: "4 check-in" }));

    await user.click(within(warn).getByRole("button", { name: t.exportFirst }));
    await waitFor(() => expect(files).toHaveLength(1));
    expect(files[0].name).toMatch(/^rasa-.*\.json$/);

    await user.click(within(warn).getByRole("button", { name: t.signOutAnyway }));
    expect(fn.signOut).toHaveBeenLastCalledWith({ wipeDevice: true, discardPending: true });
  });

  // While the upload question is open the engine has queued nothing (pending is 0), yet nothing is on the server either:
  // the warning must count what is on the device, not the empty queue.
  describe.each([["pending"], ["foreign"]] as const)("sign-out warning while the device-data question is %s", (decision) => {
    it("counts the device's entries even though the sync queue is empty", async () => {
      const count = "3 check-in";
      const user = userEvent.setup();
      fake.signIn({ localDecision: decision });
      fake.setEntries([1, 2, 3].map((i) => entry(at(`2026-11-2${i}T10:00`))));
      fake.sync.set({ state: "disabled", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
      fn.signOut.mockRejectedValueOnce(new AccountError("pending_changes"));
      const s = stringsFor("account");
      renderWithStore(<Account />);
      await user.click(screen.getByRole("button", { name: s.signOut }));
      await user.click(within(await screen.findByRole("dialog", { name: s.signOutTitle })).getByRole("button", { name: s.signOut }));
      const warn = await screen.findByRole("alertdialog", { name: s.pendingTitle });
      expect(warn).toHaveTextContent(tpl(s.pendingBody, { count }));
    });
  });

  it("with consent given and nothing waiting, the count comes from the sync queue, not from all entries", async () => {
    const user = userEvent.setup();
    fake.setEntries([1, 2, 3].map((i) => entry(at(`2026-11-2${i}T10:00`))));
    fake.sync.set({ state: "idle", pending: 1, lastSyncedAt: null, errorCode: null, paused: false });
    fn.signOut.mockRejectedValueOnce(new AccountError("pending_changes"));
    renderWithStore(<Account />);
    await user.click(within(await open()).getByRole("button", { name: t.signOut }));
    expect(await screen.findByRole("alertdialog", { name: t.pendingTitle })).toHaveTextContent(tpl(t.pendingBody, { count: "1 check-in" }));
  });

  it("Cancel leaves everything as it was", async () => {
    renderWithStore(<Account />);
    const d = await open();
    await userEvent.click(within(d).getByRole("button", { name: t.cancel }));
    expect(fn.signOut).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the message when sign-out fails", async () => {
    fn.signOut.mockRejectedValueOnce(new AccountError("offline"));
    renderWithStore(<Account />);
    const d = await open();
    await userEvent.click(within(d).getByRole("button", { name: t.signOut }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.accountErr.offline);
  });
});

describe("Account card: withdraw consent (PR-05)", () => {
  beforeEach(() => fake.signIn());

  it("needs one tap and one confirmation, then removes the data from the server", async () => {
    const user = userEvent.setup();
    renderWithStore(<Account />);
    await user.click(screen.getByRole("button", { name: ta.withdraw }));
    const d = await screen.findByRole("alertdialog", { name: ta.withdrawTitle });
    expect(d).toHaveTextContent(ta.withdrawBody);
    expect(fn.forgetServerData).not.toHaveBeenCalled();
    await user.click(within(d).getByRole("button", { name: ta.withdrawConfirm }));
    expect(fn.forgetServerData).toHaveBeenCalledTimes(1);
  });

  it("shows the error and keeps the dialog if it fails", async () => {
    fn.forgetServerData.mockRejectedValueOnce(new AccountError("offline"));
    renderWithStore(<Account />);
    await userEvent.click(screen.getByRole("button", { name: ta.withdraw }));
    const d = await screen.findByRole("alertdialog");
    await userEvent.click(within(d).getByRole("button", { name: ta.withdrawConfirm }));
    expect(await within(d).findByRole("alert")).toHaveTextContent(ta.accountErr.offline);
  });
});

describe("Account card: delete account (PR-27)", () => {
  beforeEach(() => fake.signIn());
  const openDialog = async () => { await userEvent.click(screen.getByRole("button", { name: ta.deleteAccount })); return screen.findByRole("alertdialog", { name: ta.deleteAccountTitle }); };

  it("offers an export first, and needs the typed word instead of a browser prompt", async () => {
    const user = userEvent.setup();
    const files = captureDownloads();
    const prompt = vi.spyOn(window, "prompt"), confirm = vi.spyOn(window, "confirm");
    renderWithStore(<Account />);
    const d = await openDialog();
    expect(d).toHaveTextContent(ta.deleteAccountBody);
    await user.click(within(d).getByRole("button", { name: ta.exportCopy }));
    await waitFor(() => expect(files).toHaveLength(1));

    const confirmBtn = within(d).getByRole("button", { name: ta.deleteAccount });
    expect(confirmBtn).toBeDisabled();
    await user.type(within(d).getByRole("textbox", { name: tpl(ta.typeToConfirm, { word: ta.deleteWord }) }), ta.deleteWord);
    await user.click(confirmBtn);
    expect(fn.deleteAccount).toHaveBeenCalledTimes(1);
    expect(prompt).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks for the Indonesian word in Indonesian", async () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    const id = stringsFor("account");
    renderWithStore(<Account />);
    await userEvent.click(screen.getByRole("button", { name: id.deleteAccount }));
    const d = await screen.findByRole("alertdialog", { name: id.deleteAccountTitle });
    await userEvent.type(within(d).getByRole("textbox", { name: tpl(id.typeToConfirm, { word: "HAPUS" }) }), "hapus");
    expect(within(d).getByRole("button", { name: id.deleteAccount })).toBeEnabled();
  });

  for (const code of ["offline", "delete_incomplete"] as const) {
    it(`shows the message for "${code}" and lets the user retry`, async () => {
      fn.deleteAccount.mockRejectedValueOnce(new AccountError(code));
      renderWithStore(<Account />);
      const d = await openDialog();
      await userEvent.type(within(d).getByRole("textbox"), ta.deleteWord);
      await userEvent.click(within(d).getByRole("button", { name: ta.deleteAccount }));
      expect(await within(d).findByRole("alert")).toHaveTextContent(ta.accountErr[code]);
      expect(within(d).getByRole("button", { name: ta.deleteAccount })).toBeEnabled();
    });
  }
});

describe("Account card: change password (D29)", () => {
  const current = () => screen.getByLabelText(t.currentPasswordLabel);
  const next = () => screen.getByLabelText(t.newPasswordLabel);

  it("shows the address the person signs in with, and offers a password change only to a password account", () => {
    fake.signIn({ email: "sari@example.com", passwordAccount: true });
    const { unmount } = renderWithStore(<Account />);
    expect(screen.getByText(tpl(t.signedInAs, { email: "sari@example.com" }))).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: t.changePassword })).toBeInTheDocument();
    unmount();
    fake.signIn({ passwordAccount: false });
    renderWithStore(<Account />);
    expect(screen.queryByRole("heading", { name: t.changePassword })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /email/i })).not.toBeInTheDocument(); // no email change: Rasa sends no email
  });

  it("sends the current and the new password, then clears both and says other devices were signed out", async () => {
    fake.signIn({ passwordAccount: true });
    const user = userEvent.setup();
    renderWithStore(<Account />);
    expect(current()).toHaveAttribute("autocomplete", "current-password");
    expect(next()).toHaveAttribute("autocomplete", "new-password");
    expect(next().getAttribute("aria-describedby")).toBe(screen.getByText(tpl(t.passwordRule, { n: 8 })).id);
    await user.type(current(), "benang lama sekali");
    await user.type(next(), "benang baru sekali");
    await user.click(screen.getByRole("button", { name: t.savePassword }));
    expect(fn.changePassword).toHaveBeenCalledWith("benang lama sekali", "benang baru sekali");
    expect((await screen.findByText(t.passwordChanged)).closest("[role=status]")).not.toBeNull();
    expect(current()).toHaveValue("");
    expect(next()).toHaveValue("");
  });

  it.each(["wrong_password", "weak_password", "rate_limited", "offline"] as const)("shows the message for %s and keeps what was typed", async (code) => {
    fake.signIn({ passwordAccount: true });
    fn.changePassword.mockRejectedValueOnce(new AuthFlowError(code));
    const user = userEvent.setup();
    renderWithStore(<Account />);
    await user.type(current(), "benang lama sekali");
    await user.type(next(), "benang baru sekali");
    await user.click(screen.getByRole("button", { name: t.savePassword }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.authErr[code]);
    expect(current()).toHaveValue("benang lama sekali");
    expect(screen.queryByText(t.passwordChanged)).not.toBeInTheDocument();
  });
});
