import { afterEach, describe, expect, it, vi } from "vitest";
import { clearReminders, readNotice, whenLabel } from "../../../src/lib/notify";

const ORIGIN = "https://rasa.example";
const good = { type: "rasa:push", v: 1, title: "Lagi merasa apa?", body: "Luangkan sepuluh detik untuk check-in.", url: `${ORIGIN}/?checkin=1`, tag: "checkin", sentAt: 1_765_000_000_000 };

describe("readNotice", () => {
  it("takes a well-formed v1 message", () => {
    expect(readNotice(good, ORIGIN)).toEqual({ title: good.title, body: good.body, url: `${ORIGIN}/?checkin=1`, tag: "checkin", sentAt: good.sentAt });
    expect(readNotice({ ...good, tag: "test" }, ORIGIN)?.tag).toBe("test");
  });

  it.each([
    ["null", null],
    ["a string", "rasa:push"],
    ["another type", { ...good, type: "open" }],
    ["another version", { ...good, v: 2 }],
    ["a title that is not text", { ...good, title: 5 }],
    ["an empty title", { ...good, title: "  " }],
    ["a body that is not text", { ...good, body: ["x"] }],
    ["an empty body", { ...good, body: "" }],
    ["an unknown tag", { ...good, tag: "mood" }],
    ["no time", { ...good, sentAt: undefined }],
    ["a time that is not finite", { ...good, sentAt: Number.NaN }],
    ["a respondBy that is not a number", { ...good, respondBy: "soon" }],
    ["a respondBy that is not a time", { ...good, respondBy: Number.NaN }],
  ])("refuses %s", (_name, data) => {
    expect(readNotice(data, ORIGIN)).toBeNull();
  });

  it("takes a message up to its respondBy, and refuses one after it (the worker has stopped waiting and alerts itself)", () => {
    const at = 1_765_000_001_000;
    expect(readNotice({ ...good, respondBy: at }, ORIGIN, at)).not.toBeNull();
    expect(readNotice({ ...good, respondBy: at }, ORIGIN, at + 1)).toBeNull();
    // A worker from before respondBy existed sends none: still shown.
    expect(readNotice(good, ORIGIN, at)).not.toBeNull();
  });

  it("caps long text at the same lengths as the service worker (120 and 300)", () => {
    const n = readNotice({ ...good, title: "t".repeat(400), body: "b".repeat(900) }, ORIGIN)!;
    expect(n.title).toHaveLength(120);
    expect(n.body).toHaveLength(300);
  });

  it("opens the check-in for an address on another origin, or no address at all", () => {
    for (const url of ["https://evil.example/x", "//evil.example/x", "javascript:alert(1)", 7, undefined]) {
      expect(readNotice({ ...good, url }, ORIGIN)!.url, String(url)).toBe(`${ORIGIN}/?checkin=1`);
    }
    expect(readNotice({ ...good, url: `${ORIGIN}/?tab=insights` }, ORIGIN)!.url).toBe(`${ORIGIN}/?tab=insights`);
    expect(readNotice({ ...good, url: "/" }, ORIGIN)!.url).toBe(`${ORIGIN}/`);
  });
});

describe("whenLabel", () => {
  const at = new Date(2026, 11, 7, 8, 0).getTime();
  it.each([0, 59_000])("says 'sekarang' when it was sent %i ms ago", (d) => {
    expect(whenLabel(at, at + d, "sekarang")).toBe("sekarang");
  });
  it.each([1, 59_000, 2 * 60_000, 5 * 60_000])("says 'sekarang', never a later time, for a send time %i ms ahead (this clock is behind)", (d) => {
    expect(whenLabel(at, at - d, "sekarang")).toBe("sekarang");
  });
  it("gives the local clock time from a minute ago", () => {
    expect(whenLabel(at, at + 60_000, "sekarang")).toBe("08.00");
    expect(whenLabel(at, at + 61_000, "sekarang")).toBe("08.00");
  });
});

describe("clearReminders", () => {
  const nav = navigator as Navigator & { clearAppBadge?: () => Promise<void> };
  afterEach(() => {
    Reflect.deleteProperty(navigator, "serviceWorker");
    Reflect.deleteProperty(navigator, "clearAppBadge");
  });

  it("closes the reminders still in the tray (asking only for tag checkin) and clears the app badge", async () => {
    const a = { close: vi.fn() }, b = { close: vi.fn() };
    const getNotifications = vi.fn(async () => [a, b]);
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => ({ getNotifications }) }, configurable: true });
    Object.defineProperty(navigator, "clearAppBadge", { value: vi.fn(async () => undefined), configurable: true });
    await clearReminders();
    expect(getNotifications).toHaveBeenCalledWith({ tag: "checkin" });
    expect(a.close).toHaveBeenCalled();
    expect(b.close).toHaveBeenCalled();
    expect(nav.clearAppBadge).toHaveBeenCalled();
  });

  it("does nothing, and does not throw, without a service worker or the Badging API", async () => {
    await expect(clearReminders()).resolves.toBeUndefined();
  });

  it("still clears the badge when there is no registration, and survives every call failing", async () => {
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => undefined }, configurable: true });
    Object.defineProperty(navigator, "clearAppBadge", { value: vi.fn(async () => undefined), configurable: true });
    await clearReminders();
    expect(nav.clearAppBadge).toHaveBeenCalled();
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => { throw new Error("blocked"); } }, configurable: true });
    Object.defineProperty(navigator, "clearAppBadge", { value: async () => { throw new Error("NotAllowedError"); }, configurable: true });
    await expect(clearReminders()).resolves.toBeUndefined();
  });
});
