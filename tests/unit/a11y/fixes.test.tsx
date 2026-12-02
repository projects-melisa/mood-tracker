// One test per accessibility fix from the t11 audit (reviews/a11y.md). Each fails on the code before the fix.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../src/App";
import { stringsFor, tpl } from "../../../src/i18n";
import { OTP_LENGTH } from "../../../src/lib/internal";
import Account from "../../../src/views/Account";
import Privacy from "../../../src/views/Privacy";
import Settings from "../../../src/views/Settings";
import Summary from "../../../src/views/Summary";
import Today from "../../../src/views/Today";
import { entry } from "../helpers";
import { fake, fn } from "../ui/fakeLib";
import { renderWithStore, t } from "../ui/render";

vi.mock("../../../src/lib/data", async () => (await import("../ui/fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("../ui/fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("../ui/fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("../ui/fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("../ui/fakeLib")).pushModule());

const ta = stringsFor("en", "account");

beforeEach(() => {
  fake.reset();
  window.scrollTo = vi.fn();
  history.replaceState(null, "", "/");
  document.title = "Rasa — Mood Tracker";
});

describe("3.3.8 Accessible Authentication: the code can be pasted, however it is formatted", () => {
  async function toCodeStep() {
    const user = userEvent.setup();
    renderWithStore(<Account />);
    await user.type(screen.getByRole("textbox", { name: t.emailLabel }), "ada@example.com");
    await user.click(screen.getByRole("button", { name: t.sendCode }));
    return { user, field: await screen.findByRole("textbox", { name: tpl(t.codeLabel, { n: OTP_LENGTH }) }) };
  }

  it("asks the browser for a one-time code and allows paste", async () => {
    const { field } = await toCodeStep();
    expect(field).toHaveAttribute("autocomplete", "one-time-code");
    expect(field).toHaveAttribute("inputmode", "numeric");
  });

  it("keeps all digits of a pasted code that has a space or dash in it", async () => {
    const { user, field } = await toCodeStep();
    await user.click(field);
    await user.paste("1234 5678");
    expect(field).toHaveValue("12345678");
    expect(screen.getByRole("button", { name: t.signIn })).toBeEnabled();
  });

  it("does not cut a pasted '1234-5678' short at the maxlength before the separators are removed", async () => {
    const { user, field } = await toCodeStep();
    expect(field).not.toHaveAttribute("maxlength");
    await user.click(field);
    await user.paste("1234-5678");
    expect(field).toHaveValue("12345678");
  });

  it("replaces a full field when a new code of exactly 8 digits is pasted", async () => {
    const { user, field } = await toCodeStep();
    await user.type(field, "11112222");
    expect(field).toHaveValue("11112222");
    await user.click(field);
    await user.paste("3333 4444");
    expect(field).toHaveValue("33334444");
  });

  it("still cuts a longer paste to the first 8 digits, and adds a short one to what is there", async () => {
    const { user, field } = await toCodeStep();
    await user.click(field);
    await user.paste("123456789012");
    expect(field).toHaveValue("12345678");
    await user.clear(field);
    await user.type(field, "12");
    await user.paste("34");
    expect(field).toHaveValue("1234");
  });

  it("describes the code field with the 'we sent a code' note, so it is read when the field gets focus", async () => {
    const { field } = await toCodeStep();
    const note = screen.getByRole("status");
    expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(note.id);
    expect(note.id).not.toBe("");
  });
});

describe("4.1.3 Status messages reach a screen reader without moving focus", () => {
  it("only the offline notice is announced; the 'waiting to sync' pill sits beside the region, so a changing count is not read out each time", () => {
    fake.signIn();
    fake.sync.set({ state: "idle", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
    const { container } = render(<App />);
    const bar = container.querySelector(".statusbar") as HTMLElement;
    const region = within(bar).getByRole("status");
    expect(region).toBeEmptyDOMElement();
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(within(region).getByText(ta.offline)).toBeInTheDocument();
    act(() => { fake.sync.set((s) => ({ ...s, pending: 2 })); });
    const pill = within(bar).getByText(tpl(ta.pendingSync, { count: "2 check-ins" }));
    expect(region.contains(pill)).toBe(false);
    expect(pill.closest("[role=status], [aria-live]")).toBeNull();
    expect(bar.querySelector("[role=status]")).toBe(region);
  });

  it("'email address changed' is announced from a region that was there before the message", async () => {
    const { container } = render(<App />);
    const before = new Set(container.querySelectorAll("[role=status]"));
    act(() => { window.dispatchEvent(new CustomEvent("rasa:auth-link", { detail: "email-changed" })); });
    const msg = await screen.findByText(t.authLinkEmailChanged);
    const region = msg.closest("[role=status]");
    expect(region).not.toBeNull();
    expect(before.has(region!)).toBe(true);
  });

  it("the sync state in the account card is a status, so 'Syncing…' then 'Up to date' are announced", () => {
    fake.signIn();
    fake.sync.set({ state: "syncing", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });
    renderWithStore(<Account />);
    const line = screen.getByText(ta.syncSyncing);
    expect(line).toHaveAttribute("role", "status");
    act(() => { fake.sync.set((s) => ({ ...s, state: "idle" })); });
    expect(screen.getByText(ta.syncIdle)).toBe(line);
  });

  it("'confirmation sent' after changing the email appears in a region that was already in the page", async () => {
    fake.signIn();
    const user = userEvent.setup();
    const { container } = renderWithStore(<Account />);
    const before = new Set(container.querySelectorAll("[role=status]"));
    await user.type(screen.getByRole("textbox", { name: ta.newEmailLabel }), "new@example.com");
    await user.click(screen.getByRole("button", { name: ta.sendConfirmation }));
    const region = (await screen.findByText(ta.emailChangeSent)).closest("[role=status]");
    expect(region).not.toBeNull();
    expect(before.has(region!)).toBe(true);
  });

  it("the result of importing a file appears in a region that was already in the page", async () => {
    fn.importFile.mockResolvedValue({ imported: 3, skipped: 1, tagsAdded: 0 });
    const user = userEvent.setup();
    const { container } = renderWithStore(<Settings />);
    const before = new Set(container.querySelectorAll("[role=status]"));
    await user.upload(container.querySelector("input[type=file]")!, new File(['{"app":"rasa","version":1,"entries":[]}'], "x.json", { type: "application/json" }));
    const region = (await screen.findByText(/3/, { selector: ".note" })).closest("[role=status]");
    expect(region).not.toBeNull();
    expect(before.has(region!)).toBe(true);
  });

  it("'reminders are on' appears in a region that was already in the page", async () => {
    const user = userEvent.setup();
    const { container } = renderWithStore(<Settings />);
    const turnOn = await screen.findByRole("button", { name: t.enable });
    const before = new Set(container.querySelectorAll("[role=status]"));
    await user.click(turnOn);
    const region = (await screen.findByText(t.pushOn)).closest("[role=status]");
    expect(region).not.toBeNull();
    expect(before.has(region!)).toBe(true);
  });
});

describe("2.4.2 Page Titled and 2.4.3 Focus Order: moving to another screen", () => {
  const tab = (name: string) => screen.getByRole("button", { name });

  it("names the page in the document title, per screen", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(document.title).toBe(`${t.today} · Rasa`);
    for (const name of [t.history, t.insights, t.settings]) {
      await user.click(tab(name));
      expect(document.title).toBe(`${name} · Rasa`);
    }
  });

  it("titles the privacy notice and the consent screen", async () => {
    history.replaceState(null, "", "/?tab=privacy");
    const { unmount } = render(<App />);
    expect(document.title).toBe(`${t.privacyLink} · Rasa`);
    unmount();
    history.replaceState(null, "", "/");
    fake.signIn({ consent: "none" });
    render(<App />);
    expect(document.title).toBe(`${t.consentTitle} · Rasa`);
  });

  it("follows the language: the title is in Indonesian after switching", () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    render(<App />);
    expect(document.title).toBe(`${stringsFor("id", "local").today} · Rasa`);
  });

  it("moves focus to the new screen's heading when a tab is chosen, so Tab continues from the content", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(tab(t.history));
    expect(screen.getByRole("heading", { level: 1, name: t.history })).toHaveFocus();
    await user.click(tab(t.settings));
    expect(screen.getByRole("heading", { level: 1, name: t.settings })).toHaveFocus();
  });

  it("leaves focus on the check-in when a reminder is tapped while another tab is showing", async () => {
    const worker = new EventTarget();
    Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
    try {
      const user = userEvent.setup();
      render(<App />);
      await user.click(tab(t.history));
      expect(screen.getByRole("heading", { level: 1, name: t.history })).toHaveFocus();
      act(() => { worker.dispatchEvent(new MessageEvent("message", { data: { type: "open", url: `${location.origin}/?checkin=1` } })); });
      await waitFor(() => expect(screen.queryByRole("heading", { level: 1, name: t.history })).toBeNull());
      const heading = screen.getByRole("main").querySelector("h1")!;
      const first = screen.getByRole("main").querySelector<HTMLElement>("input, button")!;
      expect(first).toHaveFocus();
      expect(heading).not.toHaveFocus();
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  });

  it("does not steal focus on the first render", () => {
    render(<App />);
    expect(document.body).toHaveFocus();
  });

  it("opening Insights then the summary and Back puts focus on a heading each time", async () => {
    fake.setEntries([entry(Date.now() - 3600_000)]);
    const user = userEvent.setup();
    render(<App />);
    await user.click(tab(t.insights));
    await user.click(screen.getByRole("button", { name: t.summaryOpen }));
    expect(screen.getByRole("heading", { level: 1, name: t.summaryTitle })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: new RegExp(t.back) }));
    expect(screen.getByRole("heading", { level: 1, name: t.insights })).toHaveFocus();
  });
});

describe("3.1.2 Language of Parts", () => {
  it("marks each language name in the language switch with its own language", () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    const { unmount } = renderWithStore(<Settings />);
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("lang", "en");
    expect(screen.getByRole("button", { name: "Bahasa Indonesia" })).toHaveAttribute("lang", "id");
    unmount();
    renderWithStore(<Privacy />);
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("lang", "en");
    expect(screen.getByRole("button", { name: "Bahasa Indonesia" })).toHaveAttribute("lang", "id");
  });
});

describe("3.3.1 Error Identification: the summary date range", () => {
  it("marks both dates invalid and ties them to the message when the range is backwards", async () => {
    const user = userEvent.setup();
    renderWithStore(<Summary />);
    await user.click(screen.getByRole("button", { name: t.rangeCustom }));
    const from = screen.getByLabelText(t.rangeFrom);
    await user.clear(from);
    await user.type(from, "2099-01-01");
    const error = await screen.findByRole("alert");
    for (const input of [from, screen.getByLabelText(t.rangeTo)]) {
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(input.getAttribute("aria-describedby")).toBe(error.id);
    }
  });
});

describe("2.3.3 Animation from Interactions: smooth scrolling follows the reduced-motion setting", () => {
  const reduce = (on: boolean) => {
    window.matchMedia = ((q: string) => ({ matches: on && q.includes("prefers-reduced-motion"), media: q, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() })) as unknown as typeof window.matchMedia;
  };

  it.each([[true, "auto"], [false, "smooth"]])("reduce=%s scrolls the check-in into view with behavior %s", async (on, behavior) => {
    reduce(on);
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    fake.setEntries([entry(Date.now() - 60_000, { mood: 4 })]);
    const user = userEvent.setup();
    renderWithStore(<Today />);
    spy.mockClear();
    await user.click(await screen.findByRole("button", { name: t.edit }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls.every(([arg]) => (arg as ScrollIntoViewOptions).behavior === behavior)).toBe(true);
    spy.mockRestore();
  });
});
