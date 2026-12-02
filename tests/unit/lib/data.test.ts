import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMeta, listEntries, openDb, outboxSize, putLocal, readOutbox, setMeta, tombstoneLocal, toUuid, wipeLocal } from "../../../src/lib/db";
import { CONSENTS_TIMEOUT_MS, deleteEntry, DataError, exportJson, importFile, saveEntry, useEntries, wipeDevice } from "../../../src/lib/data";
import { getPrefs } from "../../../src/lib/prefs";
import { DEFAULT_TAGS } from "../../../src/moods";
import fixture from "../../fixtures/export-v1.json";
import { createFakeServer, createFakeSupabase, remote, type FakeServer, type FakeSupabase } from "./fakes";

const h = vi.hoisted(() => ({
  auth: { status: "signed-in", userId: "user-1", email: "me@example.com", consent: "given", localDecision: "none" } as Record<string, string>,
  allowed: true,
  sb: null as unknown,
  requestSync: vi.fn(),
  syncNow: vi.fn(async () => ({ state: "idle", pending: 0, lastSyncedAt: 1, errorCode: null })),
}));
vi.mock("../../../src/lib/auth", () => ({ getAuthState: () => h.auth, syncAllowed: () => h.allowed }));
vi.mock("../../../src/lib/sync", () => ({ requestSync: h.requestSync, syncNow: h.syncNow }));
vi.mock("../../../src/lib/supabase", () => ({ getSupabase: () => (h.sb as { client: unknown } | null)?.client ?? null, isServerConfigured: true }));

const T = Date.UTC(2026, 10, 20, 3);
const input = (over: Partial<Parameters<typeof saveEntry>[0]> = {}) => ({ ts: T, mood: 4 as const, energy: 2 as const, emotions: ["calm"], tags: ["work"], note: "hi", ...over });
const settle = () => new Promise((r) => setTimeout(r, 10));
let server: FakeServer;
let sb: FakeSupabase;

beforeEach(async () => {
  Object.assign(h.auth, { status: "signed-in", userId: "user-1", email: "me@example.com", consent: "given", localDecision: "none" });
  h.allowed = true;
  h.requestSync.mockClear(); h.syncNow.mockClear();
  server = createFakeServer();
  sb = createFakeSupabase(server);
  h.sb = sb;
  await wipeLocal();
});
afterEach(() => { vi.restoreAllMocks(); Reflect.deleteProperty(navigator, "storage"); Reflect.deleteProperty(navigator, "clearAppBadge"); });

describe("useEntries", () => {
  it("starts not ready, then delivers the entries in time order", async () => {
    await putLocal(input({ ts: T + 1000 })); await putLocal(input({ ts: T }));
    const { result } = renderHook(() => useEntries());
    expect(result.current.ready).toBe(false);
    await vi.waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.entries.map((e) => e.ts)).toEqual([T, T + 1000]);
  });

  it("updates after a local save and a delete", async () => {
    const { result } = renderHook(() => useEntries());
    await vi.waitFor(() => expect(result.current.ready).toBe(true));
    let saved!: Awaited<ReturnType<typeof saveEntry>>;
    await act(async () => { saved = await saveEntry(input()); });
    await vi.waitFor(() => expect(result.current.entries).toHaveLength(1));
    await act(async () => { await deleteEntry(saved.id); });
    await vi.waitFor(() => expect(result.current.entries).toHaveLength(0));
  });

  it("updates when another tab writes (BroadcastChannel) and when sync applies rows", async () => {
    const { result } = renderHook(() => useEntries());
    await vi.waitFor(() => expect(result.current.ready).toBe(true));
    await (await openDb()).put("entries", { id: crypto.randomUUID(), ts: T, mood: 3, energy: null, emotions: [], tags: [], note: "from another tab", updatedAt: T, deletedAt: null });
    const other = new BroadcastChannel("rasa");
    other.postMessage({ type: "entries-changed" });
    other.close();
    await vi.waitFor(() => expect(result.current.entries.map((e) => e.note)).toEqual(["from another tab"]));
  });

  it("keeps the same snapshot object when nothing changed (no needless re-render)", async () => {
    await putLocal(input());
    const { result } = renderHook(() => useEntries());
    await vi.waitFor(() => expect(result.current.ready).toBe(true));
    const first = result.current;
    dispatchEvent(new Event("rasa:entries-changed"));
    await settle();
    expect(result.current).toBe(first);
  });

  it("stops listening when the last component unmounts", async () => {
    const add = vi.spyOn(window, "addEventListener"), remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useEntries());
    await settle();
    unmount();
    const added = add.mock.calls.filter(([t]) => t === "rasa:entries-changed").length;
    const removed = remove.mock.calls.filter(([t]) => t === "rasa:entries-changed").length;
    expect(added).toBeGreaterThan(0);
    expect(removed).toBe(added);
  });
});

describe("when the database cannot be read", () => {
  it("one failed read is retried, and the entries still arrive", async () => {
    await putLocal(input());
    const real = (await import("../../../src/lib/db")).listEntries;
    const spy = vi.spyOn(await import("../../../src/lib/db"), "listEntries").mockRejectedValueOnce(new Error("idb broke")).mockImplementation(real);
    const seen = vi.fn();
    addEventListener("rasa:db-error", seen);
    const { result } = renderHook(() => useEntries());
    await vi.waitFor(() => expect(result.current.ready).toBe(true));
    removeEventListener("rasa:db-error", seen);
    expect(result.current.entries).toHaveLength(1);
    expect(seen).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("two failures end the loading state with no entries and a rasa:db-error signal, instead of loading forever", async () => {
    const spy = vi.spyOn(await import("../../../src/lib/db"), "listEntries").mockRejectedValue(new Error("idb broke"));
    const seen = vi.fn();
    addEventListener("rasa:db-error", seen);
    const { result } = renderHook(() => useEntries());
    await vi.waitFor(() => expect(result.current.ready).toBe(true));
    removeEventListener("rasa:db-error", seen);
    expect(result.current.entries).toEqual([]);
    expect(seen).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("saveEntry and deleteEntry", () => {
  it("saveEntry stores the entry, queues it, and asks for a sync", async () => {
    const e = await saveEntry(input());
    expect(await listEntries()).toEqual([e]);
    expect(await outboxSize()).toBe(1);
    expect(h.requestSync).toHaveBeenCalledTimes(1);
  });

  it("saveEntry rejects invalid input and writes nothing", async () => {
    await expect(saveEntry(input({ note: 5 as unknown as string }))).rejects.toThrow();
    expect(await listEntries()).toEqual([]);
    expect(h.requestSync).not.toHaveBeenCalled();
  });

  it("maps a full disk to storage_full", async () => {
    const real = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...a: Parameters<typeof real>) {
      if (this.name === "entries") throw new DOMException("full", "QuotaExceededError");
      return real.apply(this, a);
    });
    await expect(saveEntry(input())).rejects.toMatchObject({ code: "storage_full" });
    await expect(saveEntry(input())).rejects.toBeInstanceOf(DataError);
  });

  it("deleteEntry removes the entry and asks for a sync", async () => {
    const e = await saveEntry(input());
    h.requestSync.mockClear();
    await deleteEntry(e.id);
    expect(await listEntries()).toEqual([]);
    expect(h.requestSync).toHaveBeenCalledTimes(1);
  });

  it("clears the app badge after a check-in when the browser has one", async () => {
    const clearAppBadge = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clearAppBadge", { value: clearAppBadge, configurable: true });
    await saveEntry(input());
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
  });

  it("works without the Badging API", async () => {
    await expect(saveEntry(input())).resolves.toBeDefined();
  });
});

describe("storage.persist (§2.9)", () => {
  const storage = (persist: () => Promise<boolean>) => Object.defineProperty(navigator, "storage", { value: { persist }, configurable: true });

  it("is requested once, after the first check-in is saved, and recorded in meta", async () => {
    const persist = vi.fn(async () => true);
    storage(persist);
    expect(persist).not.toHaveBeenCalled();
    await saveEntry(input());
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    expect(await getMeta("persistAsked")).toBe(true);
    await saveEntry(input({ ts: T + 1 })); await saveEntry(input({ ts: T + 2 }));
    await settle();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("does not ask again on a later visit once it is recorded", async () => {
    await setMeta("persistAsked", true);
    const persist = vi.fn(async () => true);
    storage(persist);
    await saveEntry(input());
    await settle();
    expect(persist).not.toHaveBeenCalled();
  });

  it("two quick saves still ask only once", async () => {
    const persist = vi.fn(async () => true);
    storage(persist);
    await Promise.all([saveEntry(input()), saveEntry(input({ ts: T + 1 }))]);
    await settle();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("is a no-op where the browser lacks the API, and a refusal does not break saving", async () => {
    await expect(saveEntry(input())).resolves.toBeDefined();
    storage(async () => { throw new Error("refused"); });
    await setMeta("persistAsked", false);
    await expect(saveEntry(input({ ts: T + 1 }))).resolves.toBeDefined();
  });
});

describe("importFile", () => {
  it("imports the v1 fixture: every entry, nothing skipped, the unknown tag merged into prefs", async () => {
    const result = await importFile(fixture);
    expect(result).toEqual({ imported: fixture.entries.length, skipped: 0, tagsAdded: 1 });
    const list = await listEntries();
    expect(list).toHaveLength(fixture.entries.length);
    expect(list.map((e) => e.id).sort()).toEqual(fixture.entries.map((e) => e.id).sort());
    expect(getPrefs().tags.some((t) => t.id === "ngopi-sore")).toBe(true);
    expect(getPrefs().tags).toHaveLength(DEFAULT_TAGS.length + 1);
    expect(await getMeta("v1ImportedAt")).toBeGreaterThan(0);
  });

  it("stamps updatedAt with the entry's own time and queues the entries for the account", async () => {
    await importFile(fixture);
    const queued = await readOutbox(1000);
    expect(queued).toHaveLength(fixture.entries.length);
    for (const row of queued) expect(row.updatedAt).toBe(row.ts);
    expect(h.requestSync).toHaveBeenCalled();
  });

  it("is idempotent: importing the same file again changes nothing", async () => {
    await importFile(fixture);
    const before = JSON.stringify(await readOutbox(1000));
    const entriesBefore = JSON.stringify(await listEntries());
    const changed = vi.fn();
    addEventListener("rasa:entries-changed", changed);
    const again = await importFile(fixture);
    removeEventListener("rasa:entries-changed", changed);
    expect(again).toEqual({ imported: fixture.entries.length, skipped: 0, tagsAdded: 0 });
    expect(JSON.stringify(await readOutbox(1000))).toBe(before);
    expect(JSON.stringify(await listEntries())).toBe(entriesBefore);
    expect(changed).not.toHaveBeenCalled();
    expect(getPrefs().tags).toHaveLength(DEFAULT_TAGS.length + 1);
  });

  it("counts invalid entries as skipped and never stores them (BUG-03..06)", async () => {
    const good = { id: "11111111-1111-4111-8111-111111111111", ts: T, mood: 3, energy: null, emotions: [], tags: [], note: "" };
    const result = await importFile({ app: "rasa", version: 1, entries: [
      good,
      { ...good, id: "b3", note: { text: "hi" } }, { ...good, id: "b4", energy: 9 }, { ...good, id: "b5", tags: [1, { a: 1 }] },
      { ...good, id: "b6", ts: Infinity }, null, "junk",
    ] });
    expect(result).toEqual({ imported: 1, skipped: 6, tagsAdded: 0 });
    expect((await listEntries()).map((e) => e.id)).toEqual([good.id]);
  });

  it("maps ids that are not UUIDs to the deterministic UUID, so re-importing never duplicates", async () => {
    const entry = { id: "legacy-1", ts: T, mood: 3, energy: null, emotions: [], tags: [], note: "" };
    await importFile([entry]); await importFile([entry]);
    expect((await listEntries()).map((e) => e.id)).toEqual([await toUuid("legacy-1")]);
  });

  it("does not overwrite an entry the user edited since (the edit is newer than the file)", async () => {
    await importFile(fixture);
    const first = (await listEntries())[0];
    await saveEntry({ ...first, note: "edited after the import" });
    await importFile(fixture);
    expect((await listEntries()).find((e) => e.id === first.id)!.note).toBe("edited after the import");
  });

  it("does not bring back an entry that was deleted on an account-owned device", async () => {
    await setMeta("ownerId", "user-1");
    await importFile(fixture);
    const first = (await listEntries())[0];
    await tombstoneLocal(first.id);
    await importFile(fixture);
    expect((await listEntries()).map((e) => e.id)).not.toContain(first.id);
  });

  it("caps the tag list at 100 when merging", async () => {
    const tags = Array.from({ length: 150 }, (_, i) => ({ id: `new-${i}`, label: `N${i}`, icon: "x", group: "custom" }));
    const result = await importFile({ app: "rasa", version: 1, tags, entries: [] });
    expect(getPrefs().tags).toHaveLength(100);
    expect(result.tagsAdded).toBe(100 - DEFAULT_TAGS.length);
  });

  it.each([["null", null], ["a string", "hello"], ["an object without entries", { app: "rasa" }], ["another app", { app: "x", entries: [] }]])("rejects %s as invalid_file", async (_n, data) => {
    await expect(importFile(data)).rejects.toMatchObject({ code: "invalid_file" });
  });

  it("refuses to merge into a device that holds another account's data (foreign_data)", async () => {
    h.auth.localDecision = "foreign";
    await expect(importFile(fixture)).rejects.toMatchObject({ code: "foreign_data" });
    expect(await listEntries()).toEqual([]);
  });

  it("maps a full disk to storage_full and leaves nothing half imported", async () => {
    const real = IDBObjectStore.prototype.put;
    let n = 0;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...a: Parameters<typeof real>) {
      if (this.name === "entries" && ++n === 3) throw new DOMException("full", "QuotaExceededError");
      return real.apply(this, a);
    });
    await expect(importFile(fixture)).rejects.toMatchObject({ code: "storage_full" });
    vi.restoreAllMocks();
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(0);
  });
});

describe("exportJson", () => {
  const baseEntry = () => ({ id: crypto.randomUUID(), ts: T, mood: 3 as const, energy: null, emotions: [], tags: [], note: "", updatedAt: T });

  it("from the device when sync is not allowed: local entries, prefs, no consents or devices", async () => {
    h.allowed = false;
    const e = await putLocal(input({ note: "mine" }));
    const out = await exportJson();
    expect(out).toMatchObject({ app: "rasa", version: 2, source: "device", consents: [], pushDevices: [] });
    expect(out.entries).toEqual([e]);
    expect(out.settings).toEqual({ lang: getPrefs().lang, tags: getPrefs().tags, reminderTimes: ["20:00"], skipIfLogged: true });
    expect(Date.parse(out.exportedAt)).toBeGreaterThan(0);
    expect(h.syncNow).not.toHaveBeenCalled();
    expect(sb.calls.rest).toEqual(["select:consents"]); // signed in: only the person's own consent rows are read, never entries or settings
  });

  it("from the device when the account has not decided about device data yet", async () => {
    h.auth.localDecision = "pending";
    await putLocal(input());
    expect((await exportJson()).source).toBe("device");
    expect(sb.calls.rest).toEqual(["select:consents"]);
  });

  it("from the server when allowed: syncs first, then reads entries, settings, consents and push devices", async () => {
    await setMeta("ownerId", "user-1");
    const id = crypto.randomUUID();
    server.put({ ...remote({ id, note: "on the server" }), created_at: "2026-11-20T04:00:00.000Z" } as never, "2026-11-20T05:00:00.000Z");
    server.put(remote({ id: crypto.randomUUID(), deleted_at: "2026-11-21T00:00:00.000Z", ts: null, mood: null }), "2026-11-21T00:00:00.000Z");
    server.seedSettings({ lang: "id", tz: "UTC", reminder_times: ["07:00"], skip_if_logged: false, tags: [{ id: "a", label: "A", icon: "x", group: "g" }], client_updated_at: "2026-11-20T00:00:00.000Z" });
    server.state.consents.push({ id: 1, consent_version: 1, notice_version: "2026-12-02", locale: "id", granted_at: "2026-11-01T00:00:00.000Z", withdrawn_at: null });
    server.state.pushDevices.push({ id: "d1", created_at: "2026-11-02T00:00:00.000Z", last_success_at: null });

    const out = await exportJson();
    expect(h.syncNow).toHaveBeenCalledTimes(1);
    expect(out.source).toBe("server");
    expect(out.entries).toHaveLength(1);
    expect(out.entries[0]).toMatchObject({ id, note: "on the server", createdAt: "2026-11-20T04:00:00.000Z", serverUpdatedAt: "2026-11-20T05:00:00.000Z" });
    expect(out.settings).toEqual({ lang: "id", tz: "UTC", reminderTimes: ["07:00"], skipIfLogged: false, tags: [{ id: "a", label: "A", icon: "x", group: "g" }] });
    expect(out.account).toEqual({ email: "me@example.com" });
    expect(out.consentsUnavailable).toBeUndefined();
    expect(out.consents).toEqual([{ consentVersion: 1, noticeVersion: "2026-12-02", locale: "id", grantedAt: "2026-11-01T00:00:00.000Z", withdrawnAt: null }]);
    expect(out.pushDevices).toEqual([{ id: "d1", createdAt: "2026-11-02T00:00:00.000Z", lastSuccessAt: null }]);
    expect(JSON.stringify(out)).not.toMatch(/endpoint|p256dh|auth_key/);
  });

  it("pages through more than 1000 server entries", async () => {
    await setMeta("ownerId", "user-1");
    for (let i = 0; i < 1100; i++) server.put(remote({ id: crypto.randomUUID(), ts: new Date(T - i * 1000).toISOString() }), new Date(Date.UTC(2026, 10, 1) + i * 1000).toISOString());
    const out = await exportJson();
    expect(out.entries).toHaveLength(1100);
  });

  it("keeps changes that are still waiting on the device: a newer local edit and a not-yet-sent entry both appear", async () => {
    await setMeta("ownerId", "user-1");
    const id = crypto.randomUUID();
    server.put(remote({ id, note: "old server version", client_updated_at: new Date(T).toISOString() }), "2026-11-20T05:00:00.000Z");
    await (await openDb()).put("entries", { ...baseEntry(), id, note: "newer local edit", updatedAt: T + 5000, deletedAt: null });
    const unsent = await putLocal(input({ note: "not sent yet" }));
    const out = await exportJson();
    const notes = out.entries.map((e) => e.note).sort();
    expect(notes).toEqual(["newer local edit", "not sent yet"]);
    expect(out.entries.find((e) => e.id === unsent.id)).toBeDefined();
  });

  it("falls back to the device when the server cannot be read", async () => {
    await setMeta("ownerId", "user-1");
    const e = await putLocal(input());
    server.state.failure = { status: 500 };
    const out = await exportJson();
    expect(out.source).toBe("device");
    expect(out.entries).toEqual([e]);
  });

  it("offline: from the device without a request, and it says the consent history is missing", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await putLocal(input());
    const out = await exportJson();
    expect(out.source).toBe("device");
    expect(sb.calls.rest).toEqual([]);
    expect(out.consents).toEqual([]);
    expect(out.consentsUnavailable).toBe(true);
    expect(out.account).toEqual({ email: "me@example.com" });
  });

  describe("the consent history after consent was withdrawn (review P-4, D27)", () => {
    const history = () => {
      server.state.consents.push({ id: 1, consent_version: 1, notice_version: "2026-12-02", locale: "id", granted_at: "2026-11-01T00:00:00.000Z", withdrawn_at: "2026-11-10T00:00:00.000Z" });
      server.state.consents.push({ id: 2, consent_version: 1, notice_version: "2026-12-02", locale: "en", granted_at: "2026-11-15T00:00:00.000Z", withdrawn_at: "2026-11-20T00:00:00.000Z" });
    };

    it("an export from the device still carries the consent rows the server keeps, and the account's email", async () => {
      h.allowed = false;
      h.auth.consent = "none";
      history();
      const e = await putLocal(input({ note: "mine" }));
      const out = await exportJson();
      expect(out.source).toBe("device");
      expect(out.entries).toEqual([e]);
      expect(out.consents).toEqual([
        { consentVersion: 1, noticeVersion: "2026-12-02", locale: "id", grantedAt: "2026-11-01T00:00:00.000Z", withdrawnAt: "2026-11-10T00:00:00.000Z" },
        { consentVersion: 1, noticeVersion: "2026-12-02", locale: "en", grantedAt: "2026-11-15T00:00:00.000Z", withdrawnAt: "2026-11-20T00:00:00.000Z" },
      ]);
      expect(out.account).toEqual({ email: "me@example.com" });
      expect(out.consentsUnavailable).toBeUndefined();
      expect(out.pushDevices).toEqual([]);
      expect(sb.calls.rest).toEqual(["select:consents"]);
    });

    it("when the server cannot be read the export still works, without the history and with a marker", async () => {
      h.allowed = false;
      history();
      server.state.failure = { status: 500 };
      await putLocal(input());
      const out = await exportJson();
      expect(out.entries).toHaveLength(1);
      expect(out.consents).toEqual([]);
      expect(out.consentsUnavailable).toBe(true);
    });

    it("paused: the export makes no request at all, and says the history could not be read (review R10-1, PPZ)", async () => {
      h.allowed = false;
      history();
      await setMeta("paused", true);
      const e = await putLocal(input({ note: "mine" }));
      const out = await exportJson();
      expect(out.source).toBe("device");
      expect(out.entries).toEqual([e]);
      expect(out.consents).toEqual([]);
      expect(out.consentsUnavailable).toBe(true);
      expect(out.account).toEqual({ email: "me@example.com" });
      expect(sb.calls.rest).toEqual([]);
      expect(sb.calls.rpc).toEqual([]);
    });

    it("paused in another tab but not yet known here: the stored pause still stops every request, the sync included", async () => {
      h.allowed = true;
      history();
      await setMeta("paused", true);
      await putLocal(input());
      const out = await exportJson();
      expect(out.source).toBe("device");
      expect(out.consentsUnavailable).toBe(true);
      expect(h.syncNow).not.toHaveBeenCalled();
      expect(sb.calls.rest).toEqual([]);
    });

    it("the pause cannot be read: counts as paused, no request", async () => {
      h.allowed = false;
      history();
      await putLocal(input());
      vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(() => { throw new Error("idb"); });
      const out = await exportJson();
      expect(out.entries).toHaveLength(1);
      expect(out.consentsUnavailable).toBe(true);
      expect(sb.calls.rest).toEqual([]);
    });

    it("resumed: the history is read again", async () => {
      h.allowed = false;
      history();
      await setMeta("paused", false);
      await putLocal(input());
      const out = await exportJson();
      expect(out.consents).toHaveLength(2);
      expect(out.consentsUnavailable).toBeUndefined();
      expect(sb.calls.rest).toEqual(["select:consents"]);
    });

    describe("a network that never answers (review R10-2, PHG)", () => {
      const realSetTimeout = globalThis.setTimeout;
      const real = (ms: number) => new Promise((r) => realSetTimeout(r, ms));
      afterEach(() => { vi.useRealTimers(); });

      it("the export finishes after the time limit, without the history and with the marker", async () => {
        h.allowed = false;
        history();
        server.state.silent = true;
        const e = await putLocal(input({ note: "mine" }));
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        let out: Awaited<ReturnType<typeof exportJson>> | null = null;
        const pending = exportJson().then((v) => { out = v; });
        await real(50);
        expect(sb.calls.rest).toEqual(["select:consents"]);
        expect(out).toBeNull();
        await vi.advanceTimersByTimeAsync(CONSENTS_TIMEOUT_MS - 1);
        await real(50);
        expect(out).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        await pending;
        expect(out!.entries).toEqual([e]);
        expect(out!.consents).toEqual([]);
        expect(out!.consentsUnavailable).toBe(true);
        expect(out!.source).toBe("device");
      });

      it("a client that ignores the abort cannot hold the export back either", async () => {
        h.allowed = false;
        history();
        server.state.silent = "deaf";
        const e = await putLocal(input());
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        let out: Awaited<ReturnType<typeof exportJson>> | null = null;
        const pending = exportJson().then((v) => { out = v; });
        await real(50);
        await vi.advanceTimersByTimeAsync(CONSENTS_TIMEOUT_MS);
        await pending;
        expect(out!.entries).toEqual([e]);
        expect(out!.consentsUnavailable).toBe(true);
      });

      it("the read is aborted at the limit, so the request does not stay open", async () => {
        h.allowed = false;
        server.state.silent = true;
        const signals: AbortSignal[] = [];
        const wrapped = sb.client.from.bind(sb.client);
        vi.spyOn(sb.client, "from").mockImplementation(((table: string) => {
          const q = wrapped(table as never) as unknown as { abortSignal: (s: AbortSignal) => unknown };
          const original = q.abortSignal.bind(q);
          q.abortSignal = (s: AbortSignal) => { signals.push(s); return original(s); };
          return q as never;
        }) as never);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const pending = exportJson();
        await real(50);
        expect(signals).toHaveLength(1);
        expect(signals[0].aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(CONSENTS_TIMEOUT_MS);
        await pending;
        expect(signals[0].aborted).toBe(true);
      });

      it("an answer that comes in time is used, and no timer is left behind", async () => {
        h.allowed = false;
        history();
        await putLocal(input());
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const out = await exportJson();
        expect(out.consents).toHaveLength(2);
        expect(out.consentsUnavailable).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
      });
    });

    it("signed out: nothing about an account, no request, no marker", async () => {
      Object.assign(h.auth, { status: "signed-out", userId: null, email: null, consent: "unknown" });
      h.allowed = false;
      await putLocal(input());
      const out = await exportJson();
      expect(out.account).toBeUndefined();
      expect(out.consentsUnavailable).toBeUndefined();
      expect(out.consents).toEqual([]);
      expect(sb.calls.rest).toEqual([]);
    });

    it("check-ins another account left on this device are exported alone: nothing about the signed-in account, no request", async () => {
      h.auth.localDecision = "foreign";
      history();
      await putLocal(input({ note: "someone else's" }));
      const out = await exportJson();
      expect(out.account).toBeUndefined();
      expect(out.consents).toEqual([]);
      expect(out.consentsUnavailable).toBeUndefined();
      expect(sb.calls.rest).toEqual([]);
    });

    it("an export that has the new parts is still read by the importer, like the older ones", async () => {
      h.allowed = false;
      history();
      for (let i = 0; i < 3; i++) await putLocal(input({ ts: T + i * 60_000, note: `n${i}` }));
      const before = (await listEntries()).map(({ updatedAt: _u, ...e }) => e);
      const exported = JSON.parse(JSON.stringify(await exportJson()));
      expect(exported.account).toEqual({ email: "me@example.com" });
      await wipeLocal();
      expect(await importFile(exported)).toMatchObject({ imported: 3, skipped: 0 });
      expect((await listEntries()).map(({ updatedAt: _u, ...e }) => e)).toEqual(before);
      await wipeLocal();
      const { account: _a, consentsUnavailable: _c, ...old } = exported;
      expect(await importFile({ ...old, settings: { lang: old.settings.lang, tags: old.settings.tags, reminderTimes: old.settings.reminderTimes, skipIfLogged: old.settings.skipIfLogged } })).toMatchObject({ imported: 3 });
    });
  });

  it("round trip: a v2 export imported into an empty device gives the same entries (DoD 4)", async () => {
    h.allowed = false;
    for (let i = 0; i < 5; i++) await putLocal(input({ ts: T + i * 60_000, mood: ((i % 5) + 1) as 1, note: `n${i}`, emotions: ["calm"], tags: ["work"] }));
    const before = (await listEntries()).map(({ updatedAt: _u, ...e }) => e);
    const exported = JSON.parse(JSON.stringify(await exportJson()));
    await wipeLocal();
    const result = await importFile(exported);
    expect(result).toMatchObject({ imported: 5, skipped: 0 });
    expect((await listEntries()).map(({ updatedAt: _u, ...e }) => e)).toEqual(before);
  });

  it("round trip of a v1 file: import, export, import into an empty device is identical", async () => {
    h.allowed = false;
    await importFile(fixture);
    const first = (await listEntries()).map(({ updatedAt: _u, ...e }) => e);
    const exported = JSON.parse(JSON.stringify(await exportJson()));
    await wipeLocal();
    await importFile(exported);
    expect((await listEntries()).map(({ updatedAt: _u, ...e }) => e)).toEqual(first);
  });
});

describe("wipeDevice", () => {
  it("keeps the pause choice (PR-28): wiping is not resuming", async () => {
    await setMeta("paused", true);
    await wipeDevice();
    expect(await getMeta("paused")).toBe(true);
  });

  it("deletes the local database and asks for a sync (a signed-in device then pulls again)", async () => {
    await saveEntry(input());
    h.requestSync.mockClear();
    await wipeDevice();
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain("rasa");
    expect(await listEntries()).toEqual([]);
    expect(h.requestSync).toHaveBeenCalledTimes(1);
  });
});
