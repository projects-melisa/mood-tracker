// axe-core over every screen, dialog, panel and banner, in English and Indonesian (WCAG 2.2 A and AA rules).
// Contrast and target size need a real browser: see reviews/a11y.md. Theme only changes colours, which jsdom cannot judge.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../src/App";
import { stringsFor, word } from "../../../src/i18n";
import { AccountError } from "../../../src/lib/auth";
import { EVENTS } from "../../../src/lib/internal";
import Account from "../../../src/views/Account";
import Consent from "../../../src/views/Consent";
import Help from "../../../src/views/Help";
import History from "../../../src/views/History";
import Insights from "../../../src/views/Insights";
import LocalDataDialog from "../../../src/views/LocalData";
import Settings from "../../../src/views/Settings";
import Summary from "../../../src/views/Summary";
import Today from "../../../src/views/Today";
import { DAY, entry } from "../helpers";
import { fake, fn } from "../ui/fakeLib";
import { renderWithStore } from "../ui/render";
import { expectNoAxeViolations } from "./axe";

vi.mock("../../../src/lib/data", async () => (await import("../ui/fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("../ui/fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("../ui/fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("../ui/fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("../ui/fakeLib")).pushModule());

const now = Date.now();
/** A month of check-ins with emotions, tags, notes and a few low days, so every chart and list has something in it. */
const month = () => Array.from({ length: 40 }, (_, i) => entry(now - i * 9 * 3600_000, {
  mood: ((i * 3) % 5 + 1) as 1 | 2 | 3 | 4 | 5, energy: ((i % 3) + 1) as 1 | 2 | 3,
  emotions: [["calm", "content"], ["anxious"], ["tired", "sad"], ["joyful"]][i % 4], tags: i % 2 ? ["work"] : ["exercise", "friends"],
  note: i % 5 === 0 ? "Slept badly, long day." : "",
}));
const lowStretch = () => Array.from({ length: 8 }, (_, i) => entry(now - i * DAY, { mood: 1, energy: 3, emotions: ["anxious"] }));

describe("axe: no WCAG 2.2 A/AA violations", () => {
  const local = stringsFor("local"), acct = stringsFor("account");
  beforeEach(() => {
    fake.reset();
    window.scrollTo = vi.fn();
    history.replaceState(null, "", "/");
    fake.setEntries(month());
  });

  describe("check-in", () => {
    it("Today, empty form", async () => {
      fake.setEntries([]);
      renderWithStore(<Today />);
      await expectNoAxeViolations();
    });

    it("Today with entries and the low-stretch support card", async () => {
      fake.setEntries(lowStretch());
      renderWithStore(<Today />);
      await expectNoAxeViolations();
    });

    it("after picking a mood: energy, feelings, activities, note, time", async () => {
      const user = userEvent.setup();
      renderWithStore(<Today />);
      await user.click(screen.getAllByRole("radio")[0]);
      await expectNoAxeViolations();
    });

    it("with an emotion definition open and a past time set", async () => {
      const user = userEvent.setup();
      renderWithStore(<Today />);
      await user.click(screen.getAllByRole("radio")[1]);
      await user.click(document.querySelector<HTMLElement>(".chip-info")!);
      const when = document.querySelector<HTMLInputElement>("input[type=datetime-local]")!;
      await user.clear(when);
      await user.type(when, "2026-03-01T08:30");
      await expectNoAxeViolations();
    });

    it("after saving a hard check-in: the toast and the ideas list", async () => {
      const user = userEvent.setup();
      renderWithStore(<Today />);
      await user.click(screen.getAllByRole("radio")[0]);
      await user.click(screen.getByRole("radio", { name: local.energyHigh }));
      await user.click(screen.getByRole("button", { name: word("anxious") }));
      await user.click(screen.getByRole("button", { name: local.save }));
      await screen.findByText(local.tipsTitle);
      await expectNoAxeViolations();
    });

    it("an error under the form", async () => {
      const user = userEvent.setup();
      fn.saveEntry.mockRejectedValueOnce(new Error("boom"));
      renderWithStore(<Today />);
      await user.click(screen.getAllByRole("radio")[2]);
      await user.click(screen.getByRole("button", { name: local.save }));
      await screen.findByRole("alert");
      await expectNoAxeViolations();
    });
  });

  describe("history, insights, summary", () => {
    it("History: year grid and the list", async () => {
      renderWithStore(<History />);
      await expectNoAxeViolations();
    });

    it("History with a day picked", async () => {
      const user = userEvent.setup();
      renderWithStore(<History />);
      await user.click(document.querySelector<HTMLElement>(".cal-day.filled")!);
      await expectNoAxeViolations();
    });

    it("Insights: stats, chart with its table, bars, lifts and drags, quadrants", async () => {
      renderWithStore(<Insights />);
      await user_open_chart_data();
      await expectNoAxeViolations();
    });

    it("Insights, empty", async () => {
      fake.setEntries([]);
      renderWithStore(<Insights />);
      await expectNoAxeViolations();
    });

    it("Summary: 7 days, custom range, invalid range, with notes", async () => {
      const user = userEvent.setup();
      renderWithStore(<Summary />);
      await expectNoAxeViolations();
      await user.click(screen.getByRole("button", { name: local.rangeCustom }));
      await expectNoAxeViolations();
      await user.click(screen.getByRole("checkbox", { name: local.includeNotes }));
      await expectNoAxeViolations();
      const from = document.querySelector<HTMLInputElement>("input[type=date]")!;
      await user.clear(from);
      await user.type(from, "2099-01-01");
      await screen.findByRole("alert");
      await expectNoAxeViolations();
    });
  });

  describe("settings and account", () => {
    it("Settings in local mode", async () => {
      fake.auth.set((a) => ({ ...a, status: "unconfigured" }));
      renderWithStore(<Settings />);
      await expectNoAxeViolations();
    });

    it("the sign-in screen (D30): Google first, then the email and password form, then creating an account", async () => {
      const user = userEvent.setup();
      fake.setEntries([]);
      render(<App />);
      await expectNoAxeViolations();
      await user.click(screen.getByRole("button", { name: local.signInEmailInstead }));
      await expectNoAxeViolations();
      await user.click(screen.getByRole("button", { name: local.toRegister }));
      await expectNoAxeViolations();
    });

    it("login: an error under the fields", async () => {
      const user = userEvent.setup();
      fn.signInWithPassword.mockRejectedValueOnce(new (await import("../../../src/lib/auth")).AuthFlowError("invalid_credentials"));
      render(<App />);
      await user.click(screen.getByRole("button", { name: local.signInEmailInstead }));
      await user.type(screen.getByRole("textbox", { name: local.emailLabel }), "ada@example.com");
      await user.type(screen.getByLabelText(local.passwordLabel), "salah sekali");
      await user.click(screen.getByRole("button", { name: local.signIn }));
      await screen.findByRole("alert");
      await expectNoAxeViolations();
    });

    it("Settings, signed in with a password account: the change-password form", async () => {
      fake.signIn({ passwordAccount: true });
      renderWithStore(<Settings />);
      await expectNoAxeViolations();
    });

    it("Settings, signed in and synced", async () => {
      fake.signIn();
      fake.sync.set({ state: "idle", pending: 0, lastSyncedAt: now - 5 * 60_000, errorCode: null, paused: false });
      renderWithStore(<Settings />);
      await expectNoAxeViolations();
    });

    it.each([
      ["syncing", { state: "syncing" as const }],
      ["offline", { state: "offline" as const }],
      ["quota error", { state: "error" as const, errorCode: "quota" as const }],
      ["3 waiting", { state: "idle" as const, pending: 3 }],
      ["paused", { state: "disabled" as const, paused: true }],
    ])("Account card, sync %s", async (_name, patch) => {
      fake.signIn();
      fake.sync.set(Object.assign({ state: "idle", pending: 0, lastSyncedAt: now - 60_000, errorCode: null, paused: false }, patch));
      renderWithStore(<Account />);
      await expectNoAxeViolations();
    });

    it("Account card, signed in without consent", async () => {
      fake.signIn({ consent: "none" });
      renderWithStore(<Account />);
      await expectNoAxeViolations();
    });

    it("Account card with device data waiting for the upload question", async () => {
      fake.signIn({ localDecision: "pending" });
      fn.localDataCount.mockResolvedValue(12);
      renderWithStore(<Account />);
      await screen.findByText(/12/);
      await expectNoAxeViolations();
    });

    it("Settings: reminders on, a message after import, an error after export", async () => {
      fake.push.set("on");
      fn.importFile.mockResolvedValue({ imported: 3, skipped: 1, tagsAdded: 1 });
      const user = userEvent.setup();
      renderWithStore(<Settings />);
      await screen.findByRole("button", { name: local.disable });
      const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
      await user.upload(input, new File(['{"app":"rasa","version":1,"entries":[]}'], "x.json", { type: "application/json" }));
      await screen.findByText(/3/);
      await expectNoAxeViolations();
    });
  });

  describe("consent, privacy, help", () => {
    it("Consent screen, first time and after the version went up", async () => {
      fake.signIn({ consent: "none" });
      const { unmount } = renderWithStore(<Consent onDone={() => {}} />);
      await expectNoAxeViolations();
      unmount();
      fake.signIn({ consent: "outdated" });
      renderWithStore(<Consent onDone={() => {}} />);
      await expectNoAxeViolations();
    });

    it("Consent screen with a server error", async () => {
      const user = userEvent.setup();
      fake.signIn({ consent: "none" });
      fn.giveConsent.mockRejectedValueOnce(new AccountError("server"));
      renderWithStore(<Consent onDone={() => {}} />);
      for (const box of screen.getAllByRole("checkbox")) await user.click(box);
      await user.click(screen.getByRole("button", { name: acct.consentAccept }));
      await screen.findByRole("alert");
      await expectNoAxeViolations();
    });

    it("the whole app on the consent screen", async () => {
      fake.signIn({ consent: "none" });
      render(<App />);
      await expectNoAxeViolations();
    });

    it("Privacy notice page", async () => {
      history.replaceState(null, "", "/?tab=privacy");
      render(<App />);
      await expectNoAxeViolations();
    });

    it("Help panel", async () => {
      renderWithStore(<Help open onClose={() => {}} />);
      await expectNoAxeViolations();
    });

    it("Help panel opened from the app", async () => {
      const user = userEvent.setup();
      render(<App />);
      await user.click(screen.getByRole("button", { name: local.helpNow }));
      await screen.findByRole("dialog", { name: local.helpTitle });
      await expectNoAxeViolations();
    });
  });

  describe("dialogs", () => {
    it("delete a check-in, with and without an error", async () => {
      const user = userEvent.setup();
      fn.deleteEntry.mockRejectedValueOnce(new Error("boom"));
      fake.setEntries([entry(Date.now() - 60_000, { mood: 4 })]);
      renderWithStore(<Today />);
      await user.click(await screen.findByRole("button", { name: local.delete }));
      const d = await screen.findByRole("alertdialog");
      await expectNoAxeViolations();
      await user.click(within(d).getByRole("button", { name: local.delete }));
      await screen.findByRole("alert");
      await expectNoAxeViolations();
    });

    it("delete everything on this device (typed word)", async () => {
      const user = userEvent.setup();
      renderWithStore(<Settings />);
      await user.click(screen.getByRole("button", { name: local.deleteAll }));
      const d = await screen.findByRole("alertdialog");
      await expectNoAxeViolations();
      await user.type(within(d).getByRole("textbox"), "x");
      await expectNoAxeViolations();
    });

    it.each([
      ["sign out", acct.signOut, "dialog"],
      ["withdraw consent", acct.withdraw, "alertdialog"],
      ["delete account", acct.deleteAccount, "alertdialog"],
    ] as const)("account: %s", async (_name, label, role) => {
      const user = userEvent.setup();
      fake.signIn();
      renderWithStore(<Account />);
      await user.click(screen.getByRole("button", { name: label }));
      await screen.findByRole(role);
      await expectNoAxeViolations();
    });

    it("account: sign out with changes still waiting, and a failed delete", async () => {
      const user = userEvent.setup();
      fake.signIn();
      fn.signOut.mockRejectedValueOnce(new AccountError("pending_changes"));
      renderWithStore(<Account />);
      await user.click(screen.getByRole("button", { name: acct.signOut }));
      await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: acct.signOut }));
      await screen.findByRole("alertdialog", { name: acct.pendingTitle });
      await expectNoAxeViolations();
    });

    it("account: delete account shows its error", async () => {
      const user = userEvent.setup();
      fake.signIn();
      fn.deleteAccount.mockRejectedValueOnce(new AccountError("server"));
      renderWithStore(<Account />);
      await user.click(screen.getByRole("button", { name: acct.deleteAccount }));
      const d = await screen.findByRole("alertdialog");
      await user.type(within(d).getByRole("textbox"), acct.deleteWord);
      await user.click(within(d).getByRole("button", { name: acct.deleteAccount }));
      await screen.findByRole("alert");
      await expectNoAxeViolations();
    });

    it("upload / discard / foreign-data questions", async () => {
      const user = userEvent.setup();
      fake.signIn({ localDecision: "pending" });
      fn.localDataCount.mockResolvedValue(7);
      const { unmount } = renderWithStore(<LocalDataDialog open onClose={() => {}} />);
      await screen.findByRole("dialog");
      await expectNoAxeViolations();
      await user.click(screen.getByRole("button", { name: acct.dontUpload }));
      await screen.findByRole("alertdialog");
      await expectNoAxeViolations();
      unmount();
      fake.signIn({ localDecision: "foreign" });
      renderWithStore(<LocalDataDialog open onClose={() => {}} />);
      await screen.findByRole("alertdialog");
      await expectNoAxeViolations();
    });
  });

  describe("banners and status", () => {
    it.each([
      ["database error", () => window.dispatchEvent(new Event(EVENTS.dbError))],
      ["another tab holds the database", () => window.dispatchEvent(new Event(EVENTS.dbUpgradeNeeded))],
      ["sign-in link failed", () => window.dispatchEvent(new CustomEvent(EVENTS.authLink, { detail: "error" }))],
      ["email address changed", () => window.dispatchEvent(new CustomEvent(EVENTS.authLink, { detail: "email-changed" }))],
    ])("banner: %s", async (_name, fire) => {
      render(<App />);
      act(() => fire());
      await waitFor(() => expect(document.querySelector(".notice")).not.toBeNull());
      await expectNoAxeViolations();
    });

    it.each(["light", "dark"])("a reminder shown inside the app on Hari ini (%s theme)", async (theme) => {
      document.documentElement.dataset.theme = theme;
      fake.signIn({ consent: "unknown" });
      const worker = new EventTarget();
      Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
      try {
        render(<App />);
        const data = { type: "rasa:push", v: 1, title: "Lagi merasa apa?", body: "Luangkan sepuluh detik untuk check-in.", url: `${location.origin}/?checkin=1`, tag: "checkin", sentAt: Date.now() };
        act(() => { worker.dispatchEvent(Object.assign(new Event("message"), { data, ports: [{ postMessage: vi.fn() }] })); });
        expect(screen.getByRole("region", { name: local.pushBannerLabel })).toBeInTheDocument();
        await expectNoAxeViolations();
      } finally {
        Reflect.deleteProperty(navigator, "serviceWorker");
        delete document.documentElement.dataset.theme;
      }
    });

    it("offline banner and the 'waiting to sync' pill", async () => {
      fake.signIn();
      fake.sync.set({ state: "idle", pending: 2, lastSyncedAt: null, errorCode: null, paused: false });
      render(<App />);
      act(() => { window.dispatchEvent(new Event("offline")); });
      await waitFor(() => screen.getByText(acct.offline));
      await expectNoAxeViolations();
    });
  });
});

async function user_open_chart_data() {
  const summary = document.querySelector<HTMLElement>(".chart-data summary");
  if (summary) await userEvent.click(summary);
}
