import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringsFor, tpl } from "../../../src/i18n";
import App from "../../../src/App";
import { announceAuthLink, EVENTS, takeAuthLinkResult } from "../../../src/lib/internal";
import { fake, fn } from "./fakeLib";
import { t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => { fake.reset(); window.scrollTo = vi.fn(); history.replaceState(null, "", "/"); });
afterEach(() => { history.replaceState(null, "", "/"); document.documentElement.removeAttribute("data-theme"); });

const tab = (name: string) => screen.getByRole("button", { name });

describe("App shell", () => {
  it("opens on Today and moves between the four tabs", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(tab(t.today)).toHaveAttribute("aria-current", "page");
    for (const [name, heading] of [[t.history, t.history], [t.insights, t.insights], [t.settings, t.settings]]) {
      await user.click(tab(name));
      expect(screen.getByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      expect(tab(name)).toHaveAttribute("aria-current", "page");
    }
  });

  it("names the main navigation from the catalogue", () => {
    render(<App />);
    expect(screen.getByRole("navigation", { name: t.mainNav })).toBeInTheDocument();
  });

  it("follows the language and theme preferences on <html>", () => {
    fake.prefs.set((p) => ({ ...p, lang: "id", theme: "dark" }));
    render(<App />);
    expect(document.documentElement.lang).toBe("id");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("navigation", { name: stringsFor("id", "local").mainNav })).toBeInTheDocument();
  });

  it("opens the privacy notice from the URL with nobody signed in (PR-09)", () => {
    history.replaceState(null, "", "/?tab=privacy");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Rasa privacy notice" })).toBeInTheDocument();
  });

  it("the offline banner says check-ins save on this device, and in account mode that they sync later", () => {
    render(<App />);
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(screen.getByText(t.offline)).toBeInTheDocument();
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(screen.queryByText(t.offline)).not.toBeInTheDocument();

    fake.signIn();
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(screen.getByText(stringsFor("en", "account").offline)).toBeInTheDocument();
    expect(screen.queryByText(/only on this device/i)).not.toBeInTheDocument();
  });

  it("shows how many check-ins wait to sync, on every screen, in account mode", async () => {
    fake.signIn();
    fake.sync.set({ state: "idle", pending: 2, lastSyncedAt: null, errorCode: null, paused: false });
    render(<App />);
    expect(screen.getByText(tpl(t.pendingSync, { count: "2 check-ins" }))).toBeInTheDocument();
    await userEvent.click(tab(t.history));
    expect(screen.getByText(tpl(t.pendingSync, { count: "2 check-ins" }))).toBeInTheDocument();
  });

  it("shows nothing about syncing when signed out", () => {
    render(<App />);
    expect(screen.queryByText(/waiting to sync/)).not.toBeInTheDocument();
  });
});

describe("App: events from the data layer", () => {
  const fire = (name: string, detail?: unknown) => act(() => { window.dispatchEvent(new CustomEvent(name, { detail })); });
  beforeEach(() => { takeAuthLinkResult(); });
  afterEach(() => { takeAuthLinkResult(); });

  it("shows a link result that arrived BEFORE the app was listening, and only once", async () => {
    announceAuthLink("error");
    const first = render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent(t.authLinkError);
    first.unmount();
    render(<App />); // e.g. a remount: the result was taken, so it is not shown again
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a link result that arrives after the app is up, once, and the lib no longer holds it", async () => {
    const first = render(<App />);
    act(() => { announceAuthLink("email-changed"); });
    expect(await screen.findByText(t.authLinkEmailChanged)).toBeInTheDocument();
    expect(takeAuthLinkResult()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: t.dismiss }));
    expect(screen.queryByText(t.authLinkEmailChanged)).not.toBeInTheDocument();
    first.unmount();
    render(<App />);
    expect(screen.queryByText(t.authLinkEmailChanged)).not.toBeInTheDocument();
  });

  it("falls back to the event's own detail when nothing was stored", async () => {
    render(<App />);
    fire(EVENTS.authLink, "error");
    expect(await screen.findByRole("alert")).toHaveTextContent(t.authLinkError);
  });

  it("says nothing for a link that simply signed in", () => {
    render(<App />);
    act(() => { announceAuthLink("signed-in"); });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(t.authLinkEmailChanged)).not.toBeInTheDocument();
  });

  it("asks to close other Rasa tabs and reload when the local database is blocked", async () => {
    render(<App />);
    fire(EVENTS.dbUpgradeNeeded);
    expect(await screen.findByRole("alert")).toHaveTextContent(t.dbUpgradeNeeded);
    expect(screen.getByRole("button", { name: t.reload })).toBeInTheDocument();
  });

  it("says the device data cannot be read when the database fails (rasa:db-error)", async () => {
    render(<App />);
    fire(EVENTS.dbError);
    expect(await screen.findByRole("alert")).toHaveTextContent(t.dbError);
    expect(screen.getByRole("button", { name: t.reload })).toBeInTheDocument();
  });

  it("uses the event names the lib really defines", () => {
    expect([EVENTS.authLink, EVENTS.dbUpgradeNeeded, EVENTS.dbError]).toEqual(["rasa:auth-link", "rasa:db-upgrade-needed", "rasa:db-error"]);
  });

  it("speaks Indonesian when the language is Indonesian", async () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    render(<App />);
    fire(EVENTS.dbError);
    expect(await screen.findByRole("alert")).toHaveTextContent(stringsFor("id", "local").dbError);
    expect(stringsFor("id", "local").dbError).toMatch(/perangkat/);
  });
});

describe("App: consent screen after the first sign-in", () => {
  it("replaces the page content with the consent screen when signed in without consent", () => {
    fake.signIn({ consent: "none" });
    render(<App />);
    expect(screen.getByRole("heading", { name: t.consentTitle })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: t.howFeel })).not.toBeInTheDocument();
  });

  it("is shown again when consent is out of date (PR-07)", () => {
    fake.signIn({ consent: "outdated" });
    render(<App />);
    expect(screen.getByRole("heading", { name: t.consentTitle })).toBeInTheDocument();
    expect(screen.getByText(t.consentOutdated)).toBeInTheDocument();
  });

  it("'Keep on this device only' returns to the app, never blocks it (PR-03), and is remembered", async () => {
    const user = userEvent.setup();
    fake.signIn({ consent: "none" });
    const first = render(<App />);
    await user.click(screen.getByRole("button", { name: t.consentDecline }));
    expect(fn.giveConsent).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: t.howFeel })).toBeInTheDocument();
    first.unmount();
    render(<App />); // next launch
    expect(screen.queryByRole("heading", { name: t.consentTitle })).not.toBeInTheDocument();
  });

  it("Settings > Account > Turn on sync brings the consent screen back", async () => {
    const user = userEvent.setup();
    fake.signIn({ consent: "none" });
    render(<App />);
    await user.click(screen.getByRole("button", { name: t.consentDecline }));
    await user.click(tab(t.settings));
    await user.click(screen.getByRole("button", { name: t.turnOnSync }));
    expect(screen.getByRole("heading", { name: t.consentTitle })).toBeInTheDocument();
  });

  it("agreeing returns to the app", async () => {
    const user = userEvent.setup();
    fake.signIn({ consent: "none" });
    render(<App />);
    await user.click(screen.getByRole("checkbox", { name: t.consentAge }));
    await user.click(screen.getByRole("checkbox", { name: /I agree that Rasa stores and syncs/ }));
    await user.click(screen.getByRole("button", { name: t.consentAccept }));
    expect(fn.giveConsent).toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: t.howFeel })).toBeInTheDocument();
  });

  it("does not show the consent screen to a signed-out user or one who already agreed", () => {
    render(<App />);
    expect(screen.queryByRole("heading", { name: t.consentTitle })).not.toBeInTheDocument();
    fake.signIn();
    expect(screen.queryByRole("heading", { name: t.consentTitle })).not.toBeInTheDocument();
  });
});

describe("App: 'Upload N check-ins?' after consent (PR-06)", () => {
  beforeEach(() => fn.localDataCount.mockResolvedValue(132));

  it("appears when device data is waiting for a decision, and Not now closes it for the session", async () => {
    const user = userEvent.setup();
    fake.signIn({ localDecision: "pending" });
    render(<App />);
    const d = await screen.findByRole("dialog", { name: "Upload 132 check-ins from this device to your account?" });
    await user.click(within(d).getByRole("button", { name: t.notNow }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fn.uploadLocalData).not.toHaveBeenCalled();
  });

  it("does not appear before consent: the consent screen comes first and nothing is uploaded", () => {
    fake.signIn({ consent: "none", localDecision: "pending" });
    render(<App />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fn.uploadLocalData).not.toHaveBeenCalled();
  });

  it("does not appear when there is no decision to make", () => {
    fake.signIn({ localDecision: "none" });
    render(<App />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("tells the user when the device holds another account's data", async () => {
    fake.signIn({ localDecision: "foreign" });
    render(<App />);
    expect(await screen.findByRole("alertdialog", { name: t.foreignTitle })).toBeInTheDocument();
  });
});
