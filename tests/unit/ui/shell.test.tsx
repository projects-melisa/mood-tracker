// The app shell: one DOM order at every width (skip link, help, navigation, screen), landmarks, the skip link and the focus move.
// jsdom has no layout, so what the side rail looks like is checked in src/styles.css by shellCss.test.ts and in a real browser.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../src/App";
import { stringsFor } from "../../../src/i18n";
import { fake } from "./fakeLib";
import { t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => { fake.reset(); window.scrollTo = vi.fn(); history.replaceState(null, "", "/"); });
afterEach(() => { history.replaceState(null, "", "/"); document.documentElement.removeAttribute("data-theme"); });

const NAV = [t.today, t.history, t.insights, t.settings];
// Testing Library also reports a screen's own <header> inside <main> as a banner (browsers do not), so the shell's is picked by class.
const topbar = () => document.querySelector<HTMLElement>("header.topbar")!;
const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("shell: DOM order and landmarks", () => {
  it("puts the skip link, the help button and the navigation before the screen, in that order", () => {
    render(<App />);
    const skip = screen.getByRole("link", { name: t.skipToContent });
    const help = screen.getByRole("button", { name: t.helpNow });
    const nav = screen.getByRole("navigation", { name: t.mainNav });
    const main = screen.getByRole("main");
    expect(follows(skip, help)).toBe(true);
    expect(follows(help, nav)).toBe(true);
    expect(follows(nav, main)).toBe(true);
  });

  it("has a banner landmark before the navigation, a navigation landmark, and one main", () => {
    render(<App />);
    const banner = topbar();
    expect(banner.closest("main, section, article, aside, nav"), "a header only counts as the page banner outside these").toBeNull();
    expect(follows(banner, screen.getByRole("navigation", { name: t.mainNav }))).toBe(true);
    expect(within(banner).getByRole("button", { name: t.helpNow })).toBeInTheDocument();
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("keeps help and navigation together in one wrapper, so a stylesheet can turn it into a side column", () => {
    render(<App />);
    const rail = topbar().parentElement!;
    expect(rail).toHaveClass("rail", "no-print");
    expect(rail).toContainElement(screen.getByRole("navigation", { name: t.mainNav }));
    expect(rail).not.toContainElement(screen.getByRole("main"));
  });

  it("labels the main region and tells CSS which screen it holds", async () => {
    const user = userEvent.setup();
    render(<App />);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main");
    expect(main).toHaveAttribute("data-screen", "today");
    for (const [name, screenId] of [[t.history, "history"], [t.insights, "insights"], [t.settings, "settings"]]) {
      await user.click(screen.getByRole("button", { name }));
      expect(main).toHaveAttribute("data-screen", screenId);
    }
  });

  it.each([["privacy"], ["summary"]])("names the %s page in data-screen, and no navigation item is current there", (tab) => {
    history.replaceState(null, "", `/?tab=${tab}`);
    render(<App />);
    expect(screen.getByRole("main")).toHaveAttribute("data-screen", tab);
    const nav = screen.getByRole("navigation", { name: t.mainNav });
    expect(within(nav).queryByRole("button", { current: "page" })).toBeNull();
  });

  it("names the consent screen in data-screen while it replaces the page", () => {
    fake.signIn({ consent: "none" });
    render(<App />);
    expect(screen.getByRole("main")).toHaveAttribute("data-screen", "consent");
    expect(screen.getByRole("navigation", { name: t.mainNav })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.helpNow })).toBeInTheDocument();
  });

  it("lists the four destinations and marks exactly the open one as the current page", async () => {
    const user = userEvent.setup();
    render(<App />);
    const nav = screen.getByRole("navigation", { name: t.mainNav });
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual(NAV);
    for (const name of NAV) {
      await user.click(within(nav).getByRole("button", { name }));
      const current = within(nav).getAllByRole("button", { current: "page" });
      expect(current).toHaveLength(1);
      expect(current[0]).toHaveTextContent(name);
    }
  });

  it("keeps the brand out of the reading order as a heading, link or focus stop", () => {
    render(<App />);
    const brand = topbar().querySelector(".brand")!;
    expect(brand).toHaveTextContent(t.appName);
    expect(brand.querySelector("img")).toHaveAttribute("alt", "");
    expect(within(topbar()).queryByRole("heading")).toBeNull();
    expect(within(topbar()).queryByRole("link")).toBeNull();
  });
});

describe("shell: keyboard path", () => {
  it("makes the skip link the first Tab stop, then help, then the four navigation items, then the screen", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.tab();
    expect(screen.getByRole("link", { name: t.skipToContent })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: t.helpNow })).toHaveFocus();
    for (const name of NAV) {
      await user.tab();
      expect(screen.getByRole("button", { name })).toHaveFocus();
    }
    await user.tab();
    expect(screen.getByRole("main")).toContainElement(document.activeElement as HTMLElement);
  });

  it("moves focus to the screen heading when the skip link is activated, and leaves the address alone", async () => {
    history.replaceState(null, "", "/?tab=history");
    const user = userEvent.setup();
    render(<App />);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { level: 1, name: t.history })).toHaveFocus();
    expect(location.search).toBe("?tab=history");
    expect(location.hash).toBe("");
  });

  it("makes Shift+Tab from the screen heading land on the navigation (it now comes before the screen)", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: t.settings }));
    expect(screen.getByRole("heading", { level: 1, name: t.settings })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: t.settings })).toHaveFocus();
  });

  it("keeps the skip link working on the consent screen too", async () => {
    fake.signIn({ consent: "none" });
    const user = userEvent.setup();
    render(<App />);
    // The consent heading takes focus when it appears, so the skip link is reached from there with Shift+Tab; focus it directly.
    const heading = screen.getByRole("heading", { level: 1, name: stringsFor("account").consentTitle });
    expect(heading).toHaveFocus();
    act(() => screen.getByRole("link", { name: t.skipToContent }).focus());
    expect(heading).not.toHaveFocus();
    await user.keyboard("{Enter}");
    expect(heading).toHaveFocus();
  });

  it("opens help from the button in the shell on every screen", async () => {
    const user = userEvent.setup();
    render(<App />);
    for (const name of NAV) {
      await user.click(screen.getByRole("button", { name }));
      await user.click(screen.getByRole("button", { name: t.helpNow }));
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  });
});
