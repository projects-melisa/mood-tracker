// The check-in inside the notification banner: five moods under a reminder, then energy, feelings, activities and a note one
// step at a time, Save on every step after the mood, nothing running out or swiped away while it is being filled in.
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { word } from "../../../src/i18n";
import { BANNER_MS, clearReminders, takeQuickFromUrl, takeQuickPending } from "../../../src/lib/notify";
import PushBanner, { SAVED_MS } from "../../../src/views/PushBanner";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());
vi.mock("../../../src/lib/notify", async (actual) => ({ ...(await actual<typeof import("../../../src/lib/notify")>()), clearReminders: vi.fn(async () => undefined) }));

const ORIGIN = location.origin;
const message = (over: Record<string, unknown> = {}) => ({
  type: "rasa:push", v: 1, title: "Lagi merasa apa?", body: "Luangkan sepuluh detik untuk check-in.", url: `${ORIGIN}/?checkin=1`, tag: "checkin", sentAt: Date.now(), ...over,
});

let worker: EventTarget;
function push(data: unknown = message()) {
  const port = { postMessage: vi.fn() };
  act(() => { worker.dispatchEvent(Object.assign(new Event("message"), { data, ports: [port] })); });
  return port.postMessage;
}
const card = () => screen.queryByRole("region", { name: t.pushBannerLabel });
const moods = () => screen.queryByRole("toolbar", { name: t.howFeel });
const btn = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => act(() => { fireEvent.click(btn(name)); });
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const live = () => document.querySelector("p[role=status]")!;

function setup() {
  const view = renderWithStore(<><button>Sebelumnya</button><PushBanner enabled onOpen={vi.fn()} onFocusLost={vi.fn()} /></>);
  return view;
}

beforeEach(() => {
  fake.reset();
  vi.mocked(clearReminders).mockClear();
  vi.useFakeTimers();
  worker = new EventTarget();
  Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("the moods under a reminder", () => {
  it("a check-in reminder carries the five moods, named by their words", () => {
    setup();
    push();
    const group = moods()!;
    expect(group).toBeInTheDocument();
    const names = [t.awful, t.bad, t.okay, t.good, t.great];
    for (const n of names) expect(btn(n)).toHaveAttribute("aria-pressed", "false");
    expect(group.querySelectorAll("button")).toHaveLength(5);
  });

  it("'Pengingat aktif' (it opens the app, not a check-in) carries no moods", () => {
    setup();
    push(message({ title: "Pengingat aktif", body: "Rasa akan mengingatkanmu pada jam yang kamu pilih.", url: `${ORIGIN}/`, tag: "test" }));
    expect(card()).toBeInTheDocument();
    expect(moods()).toBeNull();
  });

  it("a reminder nobody answers still goes by itself", () => {
    setup();
    push();
    wait(BANNER_MS + 300);
    expect(card()).toBeNull();
  });
});

describe("the moods by keyboard", () => {
  it("are one Tab stop; arrows, Home and End move along them and wrap; Enter picks", () => {
    setup();
    push();
    const first = btn(t.awful);
    expect([...moods()!.querySelectorAll("button")].filter((b) => b.tabIndex === 0)).toEqual([first]);
    act(() => { first.focus(); });
    act(() => { fireEvent.keyDown(first, { key: "ArrowRight" }); });
    expect(btn(t.bad)).toHaveFocus();
    act(() => { fireEvent.keyDown(btn(t.bad), { key: "End" }); });
    expect(btn(t.great)).toHaveFocus();
    act(() => { fireEvent.keyDown(btn(t.great), { key: "ArrowRight" }); });
    expect(btn(t.awful)).toHaveFocus();
    act(() => { fireEvent.keyDown(btn(t.awful), { key: "ArrowLeft" }); });
    expect(btn(t.great)).toHaveFocus();
    expect(btn(t.great).tabIndex).toBe(0);
    click(t.great);
    expect(screen.getByRole("heading", { name: t.energy })).toHaveFocus();
  });
});

describe("filling it in", () => {
  it("picking a mood opens the energy step with focus on its heading; nothing is saved yet", () => {
    setup();
    push();
    click(t.good);
    expect(fn.saveEntry).not.toHaveBeenCalled();
    expect(moods()).toBeNull();
    const heading = screen.getByRole("heading", { name: t.energy });
    expect(heading).toHaveFocus();
    expect(card()).toHaveTextContent("Langkah 2 dari 5");
    expect(btn(t.save)).toBeInTheDocument();
  });

  it("does not run out, is not closed by Escape, and its close button says it discards", () => {
    setup();
    push();
    click(t.okay);
    wait(BANNER_MS * 4);
    act(() => { fireEvent.keyDown(card()!, { key: "Escape" }); });
    wait(500);
    expect(card()).toBeInTheDocument();
    expect(btn(t.pbDiscard)).toBeInTheDocument();
  });

  it("all the way through: energy, a feeling, an activity and a note are saved with the mood", async () => {
    setup();
    push();
    click(t.good);
    click(t.energyHigh);
    click(t.pbNext);
    expect(screen.getByRole("heading", { name: t.nameIt })).toHaveFocus();
    click(word("excited"));
    click(t.pbNext);
    click(new RegExp(word("exercise")));
    click(t.pbNext);
    act(() => { fireEvent.change(screen.getByRole("textbox", { name: t.note }), { target: { value: "  jalan pagi  " } }); });
    expect(screen.queryByRole("button", { name: t.pbNext })).toBeNull();
    click(t.save);
    await flush();
    expect(fn.saveEntry).toHaveBeenCalledTimes(1);
    expect(fn.saveEntry.mock.calls[0][0]).toMatchObject({ mood: 4, energy: 3, emotions: ["excited"], tags: ["exercise"], note: "jalan pagi" });
    expect(clearReminders).toHaveBeenCalled();
    expect(card()).toHaveTextContent(t.saved);
    expect(live().textContent).toMatch(/^Check-in tersimpan\./);
  });

  it("Save on the first step after the mood saves the mood alone", async () => {
    setup();
    push();
    click(t.great);
    click(t.save);
    await flush();
    expect(fn.saveEntry.mock.calls[0][0]).toMatchObject({ mood: 5, energy: null, emotions: [], tags: [], note: "" });
  });

  it("Kembali goes back a step; from energy back to the moods, with the picked one pressed and focused", () => {
    setup();
    push();
    click(t.bad);
    click(t.pbNext);
    click(t.back);
    expect(screen.getByRole("heading", { name: t.energy })).toHaveFocus();
    click(t.back);
    expect(btn(t.bad)).toHaveAttribute("aria-pressed", "true");
    expect(btn(t.bad)).toHaveFocus();
    // Changing the mood is allowed and keeps going.
    click(t.okay);
    expect(screen.getByRole("heading", { name: t.energy })).toBeInTheDocument();
  });

  it("closing it discards: nothing is saved", async () => {
    setup();
    push();
    click(t.good);
    click(t.pbDiscard);
    wait(300);
    await flush();
    expect(card()).toBeNull();
    expect(fn.saveEntry).not.toHaveBeenCalled();
  });

  it("another reminder while it is filled in does not wipe it, and the worker is told it is shown", () => {
    setup();
    push();
    click(t.good);
    click(t.energyLow);
    const reply = push();
    expect(reply).toHaveBeenCalledWith({ shown: true });
    expect(btn(t.energyLow)).toHaveAttribute("aria-pressed", "true");
  });

  it("a failed save says so and keeps everything", async () => {
    setup();
    fn.saveEntry.mockRejectedValueOnce(new Error("nope"));
    push();
    click(t.good);
    click(t.save);
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(t.saveFailed);
    expect(btn(t.save)).toBeEnabled();
    expect(card()).not.toHaveTextContent(t.saved);
  });
});

describe("after saving", () => {
  it("'Tersimpan' takes focus and goes by itself after a while", async () => {
    setup();
    push();
    click(t.good);
    btn(t.save).focus();
    click(t.save);
    await flush();
    wait(0);
    expect(screen.getByText(t.saved).closest("p")).toHaveFocus();
    // Focus inside pauses it; once focus leaves, it runs out.
    act(() => { (screen.getByText("Sebelumnya") as HTMLElement).focus(); });
    wait(SAVED_MS + 300);
    expect(card()).toBeNull();
  });

  it("a hard mood offers help, one tap away", async () => {
    const { openHelp } = setup();
    push();
    click(t.awful);
    click(t.save);
    await flush();
    click(t.helpNow);
    expect(openHelp).toHaveBeenCalled();
  });

  it("a good mood does not", async () => {
    setup();
    push();
    click(t.good);
    click(t.save);
    await flush();
    expect(screen.queryByRole("button", { name: t.helpNow })).toBeNull();
  });
});

describe("a check-in reminder tapped in the system tray (D34)", () => {
  afterEach(() => { takeQuickPending(); history.replaceState(null, "", "/"); });

  it("the address is cleaned: no marker, no check-in request for the card; other parts stay", () => {
    history.replaceState(null, "", "/?checkin=1&via=notification");
    expect(takeQuickFromUrl()).toBe(true);
    expect(location.search).toBe("");
    history.replaceState(null, "", "/?tab=today&checkin=1");
    expect(takeQuickFromUrl()).toBe(false);
    expect(location.search).toBe("?tab=today&checkin=1");
  });

  it("opening the app from it: the moods are already up when the banner mounts, and they stay until answered or closed", () => {
    history.replaceState(null, "", "/?checkin=1&via=notification");
    takeQuickFromUrl();
    setup();
    expect(moods()).toBeInTheDocument();
    expect(card()).toHaveTextContent(t.pbQuickTitle);
    expect(clearReminders).toHaveBeenCalled();
    wait(BANNER_MS * 4);
    expect(moods()).toBeInTheDocument();
    click(t.good);
    click(t.save);
    expect(fn.saveEntry).toHaveBeenCalled();
  });

  it("with the app already open: the tap reaches the banner at once, and is taken once", () => {
    setup();
    expect(card()).toBeNull();
    act(() => { takeQuickFromUrl(`${ORIGIN}/?checkin=1&via=notification`); });
    expect(moods()).toBeInTheDocument();
    click(t.pushBannerClose);
    wait(300);
    expect(card()).toBeNull();
    expect(takeQuickPending()).toBe(false);
  });

  it("does not wipe a check-in already being filled in", () => {
    setup();
    push();
    click(t.good);
    click(t.energyHigh);
    act(() => { takeQuickFromUrl(`${ORIGIN}/?checkin=1&via=notification`); });
    expect(btn(t.energyHigh)).toHaveAttribute("aria-pressed", "true");
  });
});
