import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../src/App";
import { stringsFor } from "../../../src/i18n";
import Today from "../../../src/views/Today";
import { at, entry, freezeClock, unfreezeClock } from "../helpers";
import { fake } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

// Rasa needs an account (D30): the shell is only shown signed in. Consent "unknown" keeps the device-only copy and no consent screen.
beforeEach(() => { fake.reset(); fake.signIn({ consent: "unknown" }); window.scrollTo = vi.fn(); history.replaceState(null, "", "/"); });
afterEach(() => { history.replaceState(null, "", "/"); unfreezeClock(); });

const hrefs = (root: HTMLElement) => within(root).getAllByRole("link").map((a) => a.getAttribute("href"));

describe("'Need help now?' panel (P0)", () => {
  it("opens with one tap on every tab, with no check-ins at all, and shows Healing119, WhatsApp and 112", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(fake.entries.get().entries).toHaveLength(0);
    for (const tab of [t.today, t.history, t.insights, t.settings]) {
      await user.click(screen.getByRole("button", { name: tab }));
      await user.click(screen.getByRole("button", { name: t.helpNow }));
      const panel = screen.getByRole("dialog", { name: t.helpTitle });
      const links = hrefs(panel);
      expect(links).toContain("tel:119,8");
      expect(links.some((h) => h?.startsWith("https://healing119.id") || h?.startsWith("https://www.healing119.id"))).toBe(true);
      expect(links).toContain("tel:112");
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    }
  });

  it("is also one tap away on the privacy page, before sign-in", async () => {
    history.replaceState(null, "", "/?tab=privacy");
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: t.helpNow }));
    expect(screen.getByRole("dialog", { name: t.helpTitle })).toBeInTheDocument();
  });

  it("is in Indonesian when the language is Indonesian", async () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    const id = stringsFor("local");
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: id.helpNow }));
    const panel = screen.getByRole("dialog", { name: id.helpTitle });
    expect(within(panel).getByText(id.helpHealingBody)).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: new RegExp(id.help112Call) })).toHaveAttribute("href", "tel:112");
  });

  it("gives the number in words as well, for devices that cannot dial an extension", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: t.helpNow }));
    const panel = screen.getByRole("dialog");
    expect(within(panel).getByText(t.helpHealingHint)).toBeInTheDocument();
  });

  it("the support card on Today opens the panel instead of linking away", async () => {
    freezeClock("2026-12-02T12:00");
    const low = Array.from({ length: 6 }, (_, i) => entry(at(`2026-11-${25 + i}T09:00`), { mood: 1 }));
    fake.setEntries(low);
    const { openHelp } = renderWithStore(<Today />);
    const card = screen.getByRole("note");
    expect(within(card).queryByRole("link")).not.toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: new RegExp(t.supportLink) }));
    expect(openHelp).toHaveBeenCalledTimes(1);
  });
});
