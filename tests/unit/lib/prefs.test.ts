import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMeta, wipeLocal } from "../../../src/lib/db";
import { getPrefs, setPrefs, usePrefs } from "../../../src/lib/prefs";
import { DEFAULT_TAGS } from "../../../src/moods";

const requestSync = vi.fn();
vi.mock("../../../src/lib/sync", () => ({ requestSync: () => requestSync() }));

beforeEach(async () => { await wipeLocal(); requestSync.mockClear(); });

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("getPrefs", () => {
  it("returns the defaults on a fresh device: language from the browser, one reminder at 20:00, skip if logged", () => {
    expect(getPrefs()).toEqual({ lang: "en", theme: "auto", tags: DEFAULT_TAGS, reminderTimes: ["20:00"], skipIfLogged: true });
  });

  it("reads what the old app stored under the same key", () => {
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id", theme: "dark", tags: DEFAULT_TAGS.slice(0, 2), reminderTimes: ["08:00", "21:30"], skipIfLogged: false }));
    expect(getPrefs()).toEqual({ lang: "id", theme: "dark", tags: DEFAULT_TAGS.slice(0, 2), reminderTimes: ["08:00", "21:30"], skipIfLogged: false });
  });

  it("fills in the fields an older version did not store", () => {
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id" }));
    expect(getPrefs()).toMatchObject({ lang: "id", theme: "auto", reminderTimes: ["20:00"], skipIfLogged: true });
  });

  it.each([
    ["not JSON", "{oops"], ["null", "null"], ["an array", "[1]"],
  ])("falls back to the defaults when storage holds %s", (_n, raw) => {
    localStorage.setItem("rasa.prefs", raw);
    expect(getPrefs().reminderTimes).toEqual(["20:00"]);
  });

  it("replaces malformed fields one by one instead of trusting them", () => {
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "fr", theme: "neon", tags: [{ id: "x" }, 3], reminderTimes: ["25:99", 4], skipIfLogged: "yes" }));
    expect(getPrefs()).toEqual({ lang: "en", theme: "auto", tags: [], reminderTimes: ["20:00"], skipIfLogged: true });
  });

  it("returns the same object until something changes (safe for useSyncExternalStore)", () => {
    expect(getPrefs()).toBe(getPrefs());
  });
});

describe("setPrefs", () => {
  it("merges the patch, persists it under rasa.prefs, and keeps the other fields", () => {
    setPrefs({ lang: "id" });
    expect(JSON.parse(localStorage.getItem("rasa.prefs")!)).toMatchObject({ lang: "id", theme: "auto", reminderTimes: ["20:00"] });
    expect(getPrefs().lang).toBe("id");
  });

  it("ignores invalid values in the patch", () => {
    setPrefs({ reminderTimes: ["7pm"], lang: "xx" as never });
    expect(getPrefs()).toMatchObject({ lang: "en", reminderTimes: ["20:00"] });
    expect(requestSync).not.toHaveBeenCalled();
  });

  it("a synced field marks settings dirty, stamps the change time, and asks for a sync", async () => {
    setPrefs({ reminderTimes: ["09:00"] });
    await settle();
    expect(await getMeta("settingsDirty")).toBe(true);
    expect(requestSync).toHaveBeenCalledTimes(1);
    expect(Number(localStorage.getItem("rasa.prefs.updatedAt"))).toBeGreaterThan(0);
  });

  it.each([
    ["lang", { lang: "id" as const }], ["tags", { tags: DEFAULT_TAGS.slice(1) }],
    ["skipIfLogged", { skipIfLogged: false }], ["reminderTimes", { reminderTimes: ["06:00", "18:00"] }],
  ])("%s is a synced field", async (_n, patch) => {
    setPrefs(patch);
    await settle();
    expect(await getMeta("settingsDirty")).toBe(true);
    expect(requestSync).toHaveBeenCalled();
  });

  it("theme is local to the device: no dirty flag, no sync, no change time", async () => {
    setPrefs({ theme: "dark" });
    await settle();
    expect(getPrefs().theme).toBe("dark");
    expect(await getMeta("settingsDirty")).toBeUndefined();
    expect(requestSync).not.toHaveBeenCalled();
    expect(localStorage.getItem("rasa.prefs.updatedAt")).toBeNull();
  });

  it("setting a field to the value it already has does nothing", async () => {
    setPrefs({ skipIfLogged: true, reminderTimes: ["20:00"] });
    await settle();
    expect(await getMeta("settingsDirty")).toBeUndefined();
    expect(requestSync).not.toHaveBeenCalled();
  });

  it("keeps the change time strictly increasing across quick edits", () => {
    setPrefs({ reminderTimes: ["09:00"] });
    const a = Number(localStorage.getItem("rasa.prefs.updatedAt"));
    setPrefs({ reminderTimes: ["10:00"] });
    expect(Number(localStorage.getItem("rasa.prefs.updatedAt"))).toBeGreaterThan(a);
  });

  it("still works in memory when the browser refuses to store (private mode)", async () => {
    vi.resetModules(); // the in-memory fallback is module state; keep it away from the other tests
    const fresh = await import("../../../src/lib/prefs");
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    fresh.setPrefs({ lang: "id" });
    expect(fresh.getPrefs().lang).toBe("id");
    spy.mockRestore();
  });
});

describe("usePrefs", () => {
  it("returns the prefs and a setter, and re-renders when the prefs change", () => {
    const { result } = renderHook(() => usePrefs());
    expect(result.current[0].lang).toBe("en");
    act(() => result.current[1]({ lang: "id" }));
    expect(result.current[0].lang).toBe("id");
  });

  it("re-renders when another module (sync) rewrites the stored prefs, or another tab does", () => {
    const { result } = renderHook(() => usePrefs());
    act(() => {
      localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id" }));
      dispatchEvent(new Event("rasa:prefs-changed"));
    });
    expect(result.current[0].lang).toBe("id");
    act(() => {
      localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "en", theme: "light" }));
      dispatchEvent(new StorageEvent("storage", { key: "rasa.prefs" }));
    });
    expect(result.current[0].theme).toBe("light");
  });

  it("gives the setter a stable identity", () => {
    const { result, rerender } = renderHook(() => usePrefs());
    const first = result.current[1];
    rerender();
    expect(result.current[1]).toBe(first);
  });
});
