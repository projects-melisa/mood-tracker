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

// Rasa needs an account (D30): the shell is only shown signed in. Consent "unknown" keeps the device-only copy and no consent screen.
beforeEach(() => { fake.reset(); fake.signIn({ consent: "unknown" }); window.scrollTo = vi.fn(); history.replaceState(null, "", "/"); });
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

  it("scrolls the heading into view when the skip link is used, because the page may be scrolled (WCAG 2.4.7)", async () => {
    history.replaceState(null, "", "/?tab=history");
    const user = userEvent.setup();
    render(<App />);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    await user.tab();
    await user.keyboard("{Enter}");
    const onHeading = focus.mock.contexts.map((el, i) => [el, focus.mock.calls[i][0]] as const).filter(([el]) => (el as HTMLElement).tagName === "H1");
    expect(onHeading).toHaveLength(1);
    expect(onHeading[0][1]?.preventScroll).not.toBe(true);
    focus.mockRestore();
  });

  it("keeps preventScroll when a tab change moves focus, because that change already scrolled to the top", async () => {
    const user = userEvent.setup();
    render(<App />);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    await user.click(screen.getByRole("button", { name: t.history }));
    const onHeading = focus.mock.contexts.map((el, i) => [el, focus.mock.calls[i][0]] as const).filter(([el]) => (el as HTMLElement).tagName === "H1");
    expect(onHeading.at(-1)?.[1]).toEqual({ preventScroll: true });
    focus.mockRestore();
  });

  it("sends focus to the main region when a screen has no heading, instead of leaving it on the skip link", async () => {
    const user = userEvent.setup();
    render(<App />);
    screen.getByRole("main").querySelector("h1")!.remove();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("main")).toHaveFocus();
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

describe("shell: the consent screen inside main", () => {
  it("is the only content of main[data-screen=consent]: one h1, two checkboxes, and the facts, boxes and buttons in reading order", () => {
    fake.signIn({ consent: "none" });
    render(<App />);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("data-screen", "consent");
    expect(main.querySelectorAll("h1")).toHaveLength(1);
    expect(main.querySelectorAll("input[type=checkbox]")).toHaveLength(2);
    const heading = main.querySelector("h1")!, facts = main.querySelector("dl.consent-list")!;
    const [age, agree] = main.querySelectorAll("input[type=checkbox]");
    const accept = main.querySelector("button.primary")!, decline = main.querySelector("button:not(.primary)")!;
    for (const [a, b] of [[heading, facts], [facts, age], [age, agree], [agree, accept], [accept, decline]]) expect(follows(a, b)).toBe(true);
    expect(main.querySelectorAll("section.card.consent")).toHaveLength(1);
  });

  it("keeps the five facts as label and text pairs, which the stylesheet sets side by side from 768px", () => {
    fake.signIn({ consent: "none" });
    render(<App />);
    const rows = document.querySelectorAll("main .consent-list > div");
    expect(rows).toHaveLength(5);
    for (const row of rows) expect([...row.children].map((c) => c.tagName)).toEqual(["DT", "DD"]);
  });
});

describe("shell: a reminder while Rasa is open (the in-app banner)", () => {
  let worker: EventTarget;
  beforeEach(() => {
    worker = new EventTarget();
    Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
  });
  afterEach(() => { Reflect.deleteProperty(navigator, "serviceWorker"); });
  const push = () => {
    const port = { postMessage: vi.fn() };
    const data = { type: "rasa:push", v: 1, title: "Lagi merasa apa?", body: "Luangkan sepuluh detik untuk check-in.", url: `${location.origin}/?checkin=1`, tag: "checkin", sentAt: Date.now() };
    act(() => { worker.dispatchEvent(Object.assign(new Event("message"), { data, ports: [port] })); });
    return port.postMessage;
  };
  const banner = () => screen.queryByRole("region", { name: t.pushBannerLabel });

  it("keeps the skip link the first Tab stop; the banner's open and close buttons and one stop for its moods come next, then help", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(push()).toHaveBeenCalledWith({ shown: true });
    await user.tab();
    expect(screen.getByRole("link", { name: t.skipToContent })).toHaveFocus();
    await user.tab();
    expect(within(banner()!).getAllByRole("button")[0]).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: t.pushBannerClose })).toHaveFocus();
    await user.tab();
    expect(within(banner()!).getByRole("button", { name: t.awful })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: t.helpNow })).toHaveFocus();
  });

  it("sits after the status messages and before the help and navigation wrapper", () => {
    render(<App />);
    push();
    expect(follows(document.querySelector(".statusbar")!, banner()!)).toBe(true);
    expect(follows(banner()!, document.querySelector(".rail")!)).toBe(true);
  });

  it("tapped on another screen: opens Hari ini with the check-in, the same way a tapped notification does", async () => {
    history.replaceState(null, "", "/?tab=settings");
    const user = userEvent.setup();
    const checkin = vi.fn();
    addEventListener("rasa:checkin", checkin);
    render(<App />);
    push();
    await user.click(within(banner()!).getAllByRole("button")[0]);
    expect(banner()).toBeNull();
    expect(location.search).toBe("?checkin=1");
    expect(screen.getByRole("button", { name: t.today })).toHaveAttribute("aria-current", "page");
    expect(checkin).toHaveBeenCalled();
    removeEventListener("rasa:checkin", checkin);
  });

  it("is not shown while Help is open: the worker hears shown: false, and the system notification shows instead", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: t.helpNow }));
    expect(push()).toHaveBeenCalledWith({ shown: false });
    expect(banner()).toBeNull();
  });

  it("is not shown on the sign-in screen", () => {
    fake.auth.set({ ...fake.auth.get(), status: "signed-out", userId: null });
    render(<App />);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(push()).toHaveBeenCalledWith({ shown: false });
  });
});
