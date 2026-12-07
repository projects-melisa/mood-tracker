import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InstallSheet from "../../../src/views/InstallSheet";
import { fake } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

const DAY = 24 * 3600_000;
const sheet = () => screen.queryByRole("complementary", { name: t.installTitle });
/** Renders the sheet and lets the short wait after opening the app pass. */
function show(hidden = false) {
  const r = renderWithStore(<InstallSheet hidden={hidden} />);
  act(() => { vi.advanceTimersByTime(1300); });
  return r;
}
function offerPrompt(outcome = "accepted") {
  const prompt = vi.fn(async () => {});
  window.__installPrompt = Object.assign(new Event("beforeinstallprompt"), { prompt, userChoice: Promise.resolve({ outcome }) });
  return prompt;
}

beforeEach(() => { fake.reset(); localStorage.clear(); window.__installPrompt = null; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); window.__installPrompt = null; });

describe("'Add to home screen' sheet", () => {
  it("offers the browser's install prompt where there is one, and goes away once installed", async () => {
    const prompt = offerPrompt();
    show();
    expect(sheet()).toBeInTheDocument();
    expect(screen.getByText(t.installBody)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: t.install })); });
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(sheet()).not.toBeInTheDocument();
  });

  it("on iPhone and iPad, shows the two steps in Safari instead of a button", () => {
    fake.platform.set({ ios: true, standalone: false });
    show();
    expect(sheet()).toBeInTheDocument();
    expect(screen.getByText(t.installStepShare)).toBeInTheDocument();
    expect(screen.getByText(t.installStepAdd)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.install })).not.toBeInTheDocument();
  });

  it("does not appear when Rasa already runs from the home screen", () => {
    fake.platform.set({ ios: true, standalone: true });
    offerPrompt();
    show();
    expect(sheet()).not.toBeInTheDocument();
  });

  describe("on Android without the browser's prompt (another browser, an emulator, Chrome still deciding)", () => {
    const realUa = navigator.userAgent;
    beforeEach(() => { Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36", configurable: true }); });
    afterEach(() => { Object.defineProperty(navigator, "userAgent", { value: realUa, configurable: true }); });

    it("shows the two steps through the browser menu instead of a button", () => {
      show();
      expect(sheet()).toBeInTheDocument();
      expect(screen.getByText(t.installStepMenu)).toBeInTheDocument();
      expect(screen.getByText(t.installStepInstall)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: t.install })).not.toBeInTheDocument();
    });

    it("switches to the button once the prompt arrives", () => {
      show();
      act(() => { offerPrompt(); dispatchEvent(new Event("rasa:installable")); });
      expect(screen.getByRole("button", { name: t.install })).toBeInTheDocument();
      expect(screen.queryByText(t.installStepMenu)).not.toBeInTheDocument();
    });
  });

  it("does not appear where the browser cannot install the app", () => {
    show();
    expect(sheet()).not.toBeInTheDocument();
  });

  it("appears once the browser hands over its prompt, even after the app opened", () => {
    show();
    expect(sheet()).not.toBeInTheDocument();
    offerPrompt();
    act(() => { dispatchEvent(new Event("rasa:installable")); });
    expect(sheet()).toBeInTheDocument();
  });

  it("waits a moment after the app opens, and is not a dialog that blocks the check-in", () => {
    offerPrompt();
    renderWithStore(<InstallSheet hidden={false} />);
    expect(sheet()).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1300); });
    expect(sheet()).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("'Nanti saja' hides it for 14 days, then it comes back", () => {
    offerPrompt();
    const { unmount } = show();
    fireEvent.click(screen.getByRole("button", { name: t.notNow }));
    expect(sheet()).not.toBeInTheDocument();
    unmount();

    vi.setSystemTime(Date.now() + 13 * DAY);
    const second = show();
    expect(sheet()).not.toBeInTheDocument();
    second.unmount();

    vi.setSystemTime(Date.now() + 2 * DAY);
    show();
    expect(sheet()).toBeInTheDocument();
  });

  it("the close button snoozes it the same way", () => {
    offerPrompt();
    show();
    fireEvent.click(screen.getByRole("button", { name: t.close }));
    expect(sheet()).not.toBeInTheDocument();
    expect(Number(localStorage.getItem("rasa.install-snoozed"))).toBeGreaterThan(0);
  });

  it("stays out of the way while another screen needs the person (hidden)", () => {
    offerPrompt();
    show(true);
    expect(sheet()).not.toBeInTheDocument();
  });
});
