import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyRemote, getMeta, listEntries, newId, openDb, outboxSize, putLocal, readOutbox, setMeta, tombstoneLocal, wipeLocal, type EntryInput, type StoredEntry } from "../../../src/lib/db";
import { readPrefs, readPrefsUpdatedAt, writePrefs } from "../../../src/lib/internal";
import { createSyncEngine } from "../../../src/lib/sync";
import { createFakeServer, remote, type FakeServer } from "./fakes";

const T = Date.UTC(2026, 11, 2, 10, 0, 0);
const t = (seconds: number) => T + seconds * 1000;
const DAY = 86_400_000;
const input = (over: Partial<EntryInput> = {}): EntryInput => ({ ts: t(-3600), mood: 4, energy: 2, emotions: ["calm"], tags: ["work"], note: "", ...over });
const at = (ms: number) => { vi.setSystemTime(ms); };

let server: FakeServer;
let clockNow = T;
const engine = () => createSyncEngine(server.transport, () => clockNow);
const noteOf = async (id: string) => (await listEntries()).find((e) => e.id === id)?.note;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(T);
  clockNow = T;
  server = createFakeServer();
  server.seedSettings({ lang: "en", tz: "UTC", reminder_times: ["20:00"], skip_if_logged: true, tags: [], client_updated_at: new Date(t(-1000)).toISOString() });
  await wipeLocal();
  await setMeta("ownerId", "user-1");
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("push", () => {
  it("sends the outbox in batches of at most 200, acks it, and reports idle with the sync time", async () => {
    for (let i = 0; i < 250; i++) await putLocal(input({ ts: t(-100000 + i) }));
    const status = await engine().syncNow();
    expect(server.state.pushes.map((b) => b.length)).toEqual([200, 50]);
    expect(await outboxSize()).toBe(0);
    expect(server.live()).toHaveLength(250);
    expect(status).toEqual({ state: "idle", pending: 0, lastSyncedAt: T, errorCode: null, paused: false });
  });

  it("sends the wire shape: ISO timestamps, client_updated_at from updatedAt, null deleted_at", async () => {
    const e = await putLocal(input({ note: "hello" }));
    await engine().syncNow();
    const sent = server.state.pushes[0][0];
    expect(sent).toEqual({ id: e.id, ts: new Date(e.ts).toISOString(), mood: 4, energy: 2, emotions: ["calm"], tags: ["work"], note: "hello", client_updated_at: new Date(e.updatedAt).toISOString(), deleted_at: null });
  });

  it("sends a delete as a content-free tombstone", async () => {
    const e = await putLocal(input({ note: "private" }));
    await engine().syncNow();
    await tombstoneLocal(e.id);
    await engine().syncNow();
    const sent = server.state.pushes.at(-1)![0];
    expect(sent).toMatchObject({ id: e.id, ts: null, mood: null, energy: null, emotions: [], tags: [], note: "" });
    expect(sent.deleted_at).not.toBeNull();
    expect(await outboxSize()).toBe(0);
    expect(await (await openDb()).get("entries", e.id)).toBeUndefined();
  });

  it("does not ack an entry that was edited while its request was in flight: the reply never overwrites the newer edit, and the edit is sent in the next batch", async () => {
    const e = await putLocal(input({ note: "v1" }));
    let seenDuringReply = "";
    server.state.afterPush = async () => {
      server.state.afterPush = null;
      at(t(5));
      await putLocal(input({ id: e.id, note: "v2" }));
      seenDuringReply = "edited";
    };
    const status = await engine().syncNow();
    expect(seenDuringReply).toBe("edited");
    expect(server.state.pushes.map((b) => b.map((r) => r.note))).toEqual([["v1"], ["v2"]]);
    expect(await noteOf(e.id)).toBe("v2");
    expect(server.rows.get(e.id)!.note).toBe("v2");
    expect(status.pending).toBe(0);
  });

  it("drops a corrupt outbox entry instead of letting it block every batch", async () => {
    const good = await putLocal(input());
    const db = await openDb();
    await db.put("entries", { id: newId(), ts: t(1), mood: 4, energy: null, emotions: [], tags: [], note: { x: 1 }, updatedAt: t(1), deletedAt: null });
    const id = (await db.getAll("entries")).find((r) => typeof r.note === "object")!.id;
    await db.put("outbox", { id, queuedAt: t(1) });
    await engine().syncNow();
    expect(server.live().map((r) => r.id)).toEqual([good.id]);
    expect(await outboxSize()).toBe(0);
  });
});

describe("conflict table (§2.4)", () => {
  async function synced(id: string, note = "base") {
    server.edit(id, { note }, t(0));
    await engine().syncNow();
    expect(await noteOf(id)).toBe(note);
  }

  it("A edits offline at t=10, B edits at t=20, A syncs: B wins and A receives B's version", async () => {
    const id = newId(); await synced(id);
    at(t(10)); await putLocal(input({ id, note: "A" }));
    server.edit(id, { note: "B" }, t(20));
    at(t(30)); clockNow = t(30);
    await engine().syncNow();
    expect(server.rows.get(id)!.note).toBe("B");
    expect(await noteOf(id)).toBe("B");
    expect(await outboxSize()).toBe(0);
    expect((await listEntries())[0].updatedAt).toBe(t(20));
  });

  it("A edits at t=30 after B at t=20: A wins", async () => {
    const id = newId(); await synced(id);
    server.edit(id, { note: "B" }, t(20));
    at(t(30)); await putLocal(input({ id, note: "A" }));
    await engine().syncNow();
    expect(server.rows.get(id)!.note).toBe("A");
    expect(await noteOf(id)).toBe("A");
  });

  it("delete wins: the server already holds the tombstone, a later local edit loses and the entry disappears", async () => {
    const id = newId(); await synced(id);
    server.edit(id, { deleted_at: new Date(t(15)).toISOString() }, t(15));
    at(t(20)); await putLocal(input({ id, note: "B edits after the delete" }));
    await engine().syncNow();
    expect(server.rows.get(id)!.deleted_at).not.toBeNull();
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(0);
  });

  it("follows the server when an older delete arrives after a newer edit (the SQL rejects it)", async () => {
    const id = newId(); await synced(id);
    at(t(15)); await tombstoneLocal(id);
    server.edit(id, { note: "B kept" }, t(20));
    at(t(30)); await engine().syncNow();
    expect(server.rows.get(id)!.deleted_at).toBeNull();
    expect(await noteOf(id)).toBe("B kept");
    expect(await outboxSize()).toBe(0);
  });

  it("a clock a year ahead is clamped by the server to now+5 min, and the device adopts the clamped time", async () => {
    server = createFakeServer(() => T);
    const id = newId();
    at(T + 365 * DAY);
    await putLocal(input({ id, note: "future" }));
    await createSyncEngine(server.transport, () => T).syncNow();
    const stored = server.rows.get(id)!;
    expect(Date.parse(stored.client_updated_at)).toBe(T + 5 * 60_000);
    expect((await listEntries())[0].updatedAt).toBe(T + 5 * 60_000);
  });

  it("equal client_updated_at: the server row stays (strict >) and the device takes it", async () => {
    const id = newId();
    at(t(20)); await putLocal(input({ id, note: "local" }));
    server.edit(id, { note: "server" }, t(20));
    await engine().syncNow();
    expect(server.rows.get(id)!.note).toBe("server");
    expect(await noteOf(id)).toBe("server");
    expect(await outboxSize()).toBe(0);
  });
});

describe("pull: cursor, lookback, paging", () => {
  it("applies pulled rows, stores the highest updated_at as the cursor, and asks for it minus 2 minutes next time", async () => {
    const a = newId(), b = newId();
    server.edit(a, { note: "a" }, t(0)); server.edit(b, { note: "b" }, t(0));
    await engine().syncNow();
    expect((await listEntries()).map((e) => e.note).sort()).toEqual(["a", "b"]);
    const cursor = (await getMeta("pullCursor"))!;
    expect(cursor).toBe(server.rows.get(b)!.updated_at);

    server.state.pulls.length = 0;
    await engine().syncNow();
    expect(server.state.pulls[0].after).toEqual({ updatedAt: new Date(Date.parse(cursor) - 120_000).toISOString(), id: null });
  });

  it("reads a row that committed late, inside the 2-minute lookback, and applying re-read rows changes nothing", async () => {
    const early = newId(), late = newId();
    server.edit(early, { note: "early" }, t(0));
    await engine().syncNow();
    const cursor = Date.parse((await getMeta("pullCursor"))!);
    server.put(remote({ id: late, note: "late", client_updated_at: new Date(t(0)).toISOString() }), new Date(cursor - 60_000).toISOString());
    const changed = vi.fn();
    addEventListener("rasa:entries-changed", changed);
    await engine().syncNow();
    removeEventListener("rasa:entries-changed", changed);
    expect(await noteOf(late)).toBe("late");
    expect(changed).toHaveBeenCalledTimes(1); // only the late row is new; the early one was re-read unchanged
  });

  it("pages through more than 500 rows, continuing after the last (updated_at, id) of each page", async () => {
    for (let i = 0; i < 1100; i++) server.edit(newId(), { note: `n${i}`, ts: new Date(t(-200000 + i)).toISOString() }, t(0));
    await engine().syncNow();
    expect((await listEntries()).length).toBe(1100);
    const pulls = server.state.pulls;
    expect(pulls.map((p) => p.limit)).toEqual([500, 500, 500]);
    const sorted = [...server.rows.values()].sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1));
    expect(pulls[1].after).toEqual({ updatedAt: sorted[499].updated_at, id: sorted[499].id });
    expect(pulls[2].after).toEqual({ updatedAt: sorted[999].updated_at, id: sorted[999].id });
    expect(await getMeta("pullCursor")).toBe(sorted[1099].updated_at);
  });

  it("a pulled tombstone removes the local entry and its outbox row", async () => {
    const id = newId();
    server.edit(id, { note: "x" }, t(0));
    await engine().syncNow();
    server.edit(id, { deleted_at: new Date(t(5)).toISOString() }, t(5));
    await engine().syncNow();
    expect(await listEntries()).toEqual([]);
    expect(await outboxSize()).toBe(0);
  });

  it("skips server rows that fail validation and still applies the rest (BUG-03..06 from the server)", async () => {
    const good = newId();
    server.put(remote({ id: newId(), note: { text: "x" } as unknown as string }), "2026-12-01T00:00:01.000Z");
    server.put(remote({ id: newId(), energy: 9 }), "2026-12-01T00:00:02.000Z");
    server.put(remote({ id: newId(), tags: [1] as unknown as string[] }), "2026-12-01T00:00:03.000Z");
    server.put(remote({ id: newId(), ts: "not a date" }), "2026-12-01T00:00:04.000Z");
    server.put(remote({ id: newId(), ts: null }), "2026-12-01T00:00:05.000Z");
    server.put(remote({ id: good }), "2026-12-01T00:00:06.000Z");
    const status = await engine().syncNow();
    expect(status.state).toBe("idle");
    expect((await listEntries()).map((e) => e.id)).toEqual([good]);
  });
});

describe("full resync", () => {
  async function localSynced() {
    const keep = newId(), gone = newId();
    server.edit(keep, { note: "keep" }, t(0)); server.edit(gone, { note: "gone" }, t(0));
    await engine().syncNow();
    return { keep, gone };
  }

  it("on the first sync records lastFullPullAt", async () => {
    await engine().syncNow();
    expect(await getMeta("lastFullPullAt")).toBe(clockNow);
  });

  it("when lastFullPullAt is older than 20 days, removes local rows the server no longer has", async () => {
    const { keep, gone } = await localSynced();
    server.rows.delete(gone); // purged on the server (e.g. a tombstone older than 30 days)
    await setMeta("lastFullPullAt", clockNow - 21 * DAY);
    await engine().syncNow();
    expect((await listEntries()).map((e) => e.id)).toEqual([keep]);
    expect(await getMeta("lastFullPullAt")).toBe(clockNow);
  });

  it("does not run it when the last one was less than 20 days ago", async () => {
    const { gone } = await localSynced();
    server.rows.delete(gone);
    await setMeta("lastFullPullAt", clockNow - 19 * DAY);
    await engine().syncNow();
    expect((await listEntries()).map((e) => e.id)).toContain(gone);
  });

  it("never removes a local row that is still waiting in the outbox (written while the pull was running)", async () => {
    const { gone } = await localSynced();
    server.rows.delete(gone);
    await setMeta("lastFullPullAt", clockNow - 30 * DAY);
    let pending = "";
    server.state.beforePullPage = () => { server.state.beforePullPage = null; at(t(5)); void putLocal(input({ note: "written during the pull" })).then((e) => { pending = e.id; }); };
    await engine().syncNow();
    await vi.waitFor(() => expect(pending).not.toBe(""));
    const ids = (await listEntries()).map((e) => e.id);
    expect(ids).toContain(pending);
    expect(ids).not.toContain(gone);
  });

  it("removes nothing when the server has no settings row, which means consent was withdrawn elsewhere", async () => {
    const { keep, gone } = await localSynced();
    server.rows.clear();
    server.state.settings = null;
    await setMeta("lastFullPullAt", clockNow - 30 * DAY);
    const seen = vi.fn();
    addEventListener("rasa:consent-check", seen);
    const status = await engine().syncNow();
    removeEventListener("rasa:consent-check", seen);
    expect(status).toMatchObject({ state: "error", errorCode: "consent_required" });
    expect(seen).toHaveBeenCalled();
    expect((await listEntries()).map((e) => e.id).sort()).toEqual([keep, gone].sort());
  });

  it("removes nothing when the pull fails half way", async () => {
    for (let i = 0; i < 600; i++) server.edit(newId(), { ts: new Date(t(-90000 + i)).toISOString() }, t(0));
    await engine().syncNow();
    const gone = [...server.rows.keys()][0];
    server.rows.delete(gone);
    await setMeta("lastFullPullAt", clockNow - 30 * DAY);
    server.state.pulls.length = 0;
    server.state.beforePullPage = (page) => { if (page === 1) server.state.failure = { status: 500 }; };
    const status = await engine().syncNow();
    expect(server.state.pulls).toHaveLength(2); // the second page was requested and failed
    expect(status.state).toBe("error");
    expect((await listEntries()).map((e) => e.id)).toContain(gone);
  });
});

describe("settings (§2.3 step 4)", () => {
  const prefsAt = (updatedAt: number, over: Partial<ReturnType<typeof readPrefs>> = {}) => writePrefs({ ...readPrefs(), ...over }, updatedAt);

  it("pushes dirty prefs with the device time zone and the change time, then clears the flag", async () => {
    prefsAt(t(10), { reminderTimes: ["07:30"], lang: "id" });
    await setMeta("settingsDirty", true);
    await engine().syncNow();
    expect(server.state.settingsPushes).toHaveLength(1);
    expect(server.state.settingsPushes[0]).toMatchObject({ lang: "id", reminder_times: ["07:30"], skip_if_logged: true, client_updated_at: new Date(t(10)).toISOString() });
    expect(server.state.settingsPushes[0].tz).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(await getMeta("settingsDirty")).toBe(false);
  });

  it("does not push when nothing is dirty", async () => {
    await engine().syncNow();
    expect(server.state.settingsPushes).toHaveLength(0);
  });

  it("applies newer server settings to the device, keeping the theme, and adopts their time", async () => {
    prefsAt(t(-5000), { theme: "dark", lang: "en" });
    server.seedSettings({ lang: "id", tz: "UTC", reminder_times: ["06:00", "21:00"], skip_if_logged: false, tags: [{ id: "a", label: "A", icon: "x", group: "g" }], client_updated_at: new Date(t(100)).toISOString() });
    await engine().syncNow();
    expect(readPrefs()).toEqual({ lang: "id", theme: "dark", reminderTimes: ["06:00", "21:00"], skipIfLogged: false, tags: [{ id: "a", label: "A", icon: "x", group: "g" }] });
    expect(readPrefsUpdatedAt()).toBe(t(100));
  });

  it("a newer local change wins over the server (LWW): the server keeps the pushed values", async () => {
    server.seedSettings({ lang: "en", tz: "UTC", reminder_times: ["20:00"], skip_if_logged: true, tags: [], client_updated_at: new Date(t(5)).toISOString() });
    prefsAt(t(50), { reminderTimes: ["09:00"] });
    await setMeta("settingsDirty", true);
    await engine().syncNow();
    expect(server.state.settings!.reminder_times).toEqual(["09:00"]);
    expect(readPrefs().reminderTimes).toEqual(["09:00"]);
  });

  it("an older local change loses to the server: the server's values replace the local ones and the flag clears", async () => {
    server.seedSettings({ lang: "en", tz: "UTC", reminder_times: ["22:00"], skip_if_logged: true, tags: [], client_updated_at: new Date(t(500)).toISOString() });
    prefsAt(t(50), { reminderTimes: ["09:00"] });
    await setMeta("settingsDirty", true);
    await engine().syncNow();
    expect(readPrefs().reminderTimes).toEqual(["22:00"]);
    expect(await getMeta("settingsDirty")).toBe(false);
  });

  it("keeps the dirty flag when the prefs changed again while the request was in flight", async () => {
    prefsAt(t(10), { reminderTimes: ["07:30"] });
    await setMeta("settingsDirty", true);
    const real = server.transport.pushSettings;
    server.transport.pushSettings = async (s) => { await real(s); prefsAt(t(20), { reminderTimes: ["08:00"] }); };
    await engine().syncNow();
    expect(await getMeta("settingsDirty")).toBe(true);
    expect(readPrefs().reminderTimes).toEqual(["08:00"]);
  });

  it("ignores malformed server settings instead of writing them to the device", async () => {
    server.seedSettings({ lang: "fr" as never, tz: "UTC", reminder_times: ["99:99"], skip_if_logged: "x" as never, tags: "no" as never, client_updated_at: new Date(t(100)).toISOString() });
    await engine().syncNow();
    expect(readPrefs()).toEqual({ ...readPrefs(), lang: "en", reminderTimes: ["20:00"], skipIfLogged: true });
  });
});

describe("errors map to states and codes, and keep the outbox", () => {
  beforeEach(async () => { await putLocal(input()); });

  it.each([
    ["a network failure (TypeError)", new TypeError("Failed to fetch"), { state: "offline", errorCode: null }],
    ["status 0 (supabase-js reports network errors that way)", { status: 0 }, { state: "offline", errorCode: null }],
    ["a wrapped fetch failure by message", { message: "TypeError: Failed to fetch" }, { state: "offline", errorCode: null }],
    ["Safari's wording", new TypeError("Load failed"), { state: "offline", errorCode: null }],
    ["a programming error is not a network problem", new TypeError("invalid entry"), { state: "error", errorCode: "server" }],
    ["401", { status: 401 }, { state: "error", errorCode: "auth_expired" }],
    ["PGRST301", { code: "PGRST301" }, { state: "error", errorCode: "auth_expired" }],
    ["403", { status: 403 }, { state: "error", errorCode: "consent_required" }],
    ["42501", { code: "42501" }, { state: "error", errorCode: "consent_required" }],
    ["500", { status: 500 }, { state: "error", errorCode: "server" }],
    ["503", { status: 503 }, { state: "error", errorCode: "server" }],
    ["an unknown error", new Error("???"), { state: "error", errorCode: "server" }],
    ["a full disk", Object.assign(new Error("full"), { name: "QuotaExceededError" }), { state: "error", errorCode: "quota" }],
    ["the server's rate limit (429)", { status: 429 }, { state: "error", errorCode: "quota" }],
    ["the server's entry quota (SQLSTATE 54000)", { message: "entry_quota", code: "54000", status: 400 }, { state: "error", errorCode: "quota" }],
    ["the server's entry quota by its SQLSTATE alone", { code: "54000", status: 400 }, { state: "error", errorCode: "quota" }],
    ["the server's sync rate, by message (P0001 is shared by every raise)", { message: "sync_rate_limited", code: "P0001", status: 400 }, { state: "error", errorCode: "quota" }],
    ["the consent rate limit is a plain server error, not a quota", { message: "consent_rate_limited", code: "P0001", status: 400 }, { state: "error", errorCode: "server" }],
    ["another P0001 raise is a plain server error", { message: "batch_too_large", code: "P0001", status: 400 }, { state: "error", errorCode: "server" }],
  ])("%s", async (_n, failure, expected) => {
    server.state.failure = failure instanceof Error ? { message: failure.message } : failure;
    if (failure instanceof Error) server.transport.pushEntries = async () => { throw failure; };
    const status = await engine().syncNow();
    expect(status).toMatchObject({ ...expected, pending: 1, lastSyncedAt: null });
  });

  it("the server's quota signals live in one table: adding a code there is enough", async () => {
    const { SERVER_QUOTA } = await import("../../../src/lib/internal");
    server.state.failure = { code: "ZZ001", status: 400 };
    expect(await engine().syncNow()).toMatchObject({ errorCode: "server" });
    SERVER_QUOTA.codes.push("ZZ001");
    try {
      expect(await engine().syncNow()).toMatchObject({ errorCode: "quota" });
    } finally {
      SERVER_QUOTA.codes.pop();
    }
  });

  it("keeps the time of the last successful sync across a failure", async () => {
    const e = engine();
    await e.syncNow();
    clockNow = T + 1000;
    await putLocal(input({ ts: t(-5) }));
    server.state.failure = { status: 500 };
    expect(await e.syncNow()).toMatchObject({ state: "error", lastSyncedAt: T, pending: 1 });
  });

  it("announces a consent problem so auth can re-check the consent status", async () => {
    const seen = vi.fn();
    addEventListener("rasa:consent-check", seen);
    server.state.consent = false;
    const status = await engine().syncNow();
    removeEventListener("rasa:consent-check", seen);
    expect(status.errorCode).toBe("consent_required");
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe("a remote row replaces a pushed one without leaving it queued", () => {
  it("after a conflict the device holds the server version and nothing is queued", async () => {
    const id = newId();
    server.edit(id, { note: "base" }, t(0));
    await engine().syncNow();
    at(t(10)); await putLocal(input({ id, note: "A" }));
    server.edit(id, { note: "B" }, t(20));
    const queued = (await readOutbox(10)).map((r: StoredEntry) => r.id);
    expect(queued).toEqual([id]);
    await engine().syncNow();
    expect(await readOutbox(10)).toEqual([]);
  });

  it("applyRemote with force is what makes the reply authoritative (guard for the contract)", async () => {
    const id = newId();
    const local = await putLocal(input({ id, note: "mine" }));
    await applyRemote([{ ...local, note: "server", updatedAt: local.updatedAt - 1, deletedAt: null }], { force: true });
    expect(await noteOf(id)).toBe("server");
  });
});

describe("the account is at its entry limit (D24)", () => {
  const quota = (hint = "rows") => Object.assign(new Error("entry_quota"), { code: "54000", status: 400, hint });
  /** The server of t05: a batch that would add a live row (one it does not hold live yet) is refused; deletes and edits never are. */
  const limited = (sent: StoredEntry["id"][][] = []) => ({
    ...server.transport,
    pushEntries: async (batch: Parameters<typeof server.transport.pushEntries>[0]) => {
      sent.push(batch.map((r) => r.id));
      if (batch.some((r) => r.deleted_at === null && !server.rows.has(r.id))) throw quota();
      return server.transport.pushEntries(batch);
    },
  });
  async function oneOnServer() {
    const old = await putLocal(input({ note: "old", ts: t(-5000) }));
    await engine().syncNow(); // on the server and confirmed
    return old;
  }

  it("a delete queued behind a new entry still goes out; the status says quota and the new entry stays queued", async () => {
    const old = await oneOnServer();
    const fresh = await putLocal(input({ note: "new", ts: t(-4000) }));
    await tombstoneLocal(old.id);
    const sent: string[][] = [];
    const status = await createSyncEngine(limited(sent), () => clockNow).syncNow();
    expect(status).toMatchObject({ state: "error", errorCode: "quota", pending: 1 });
    expect(server.rows.get(old.id)!.deleted_at).not.toBeNull(); // the space was freed
    expect(sent).toEqual([expect.arrayContaining([fresh.id, old.id]), [old.id]]); // the same batch again, without the new entry
    expect((await readOutbox(10)).map((r) => r.id)).toEqual([fresh.id]);
    expect(await noteOf(fresh.id)).toBe("new");
  });

  it("an edit of an entry the server already holds goes with the deletes", async () => {
    const old = await oneOnServer();
    const other = await putLocal(input({ note: "other", ts: t(-4500) }));
    await engine().syncNow();
    await putLocal({ ...input({ note: "edited", ts: t(-5000) }), id: old.id });
    await tombstoneLocal(other.id);
    await putLocal(input({ note: "brand new", ts: t(-4000) }));
    const sent: string[][] = [];
    const status = await createSyncEngine(limited(sent), () => clockNow).syncNow();
    expect(status).toMatchObject({ errorCode: "quota", pending: 1 });
    expect(server.rows.get(old.id)!.note).toBe("edited");
    expect(server.rows.get(other.id)!.deleted_at).not.toBeNull();
    expect(sent.at(-1)!.sort()).toEqual([old.id, other.id].sort());
  });

  it("when only new entries are waiting there is nothing to free: one request, the quota error as before", async () => {
    await putLocal(input({ note: "a", ts: t(-4000) }));
    await putLocal(input({ note: "b", ts: t(-3000) }));
    const sent: string[][] = [];
    const status = await createSyncEngine(limited(sent), () => clockNow).syncNow();
    expect(status).toMatchObject({ state: "error", errorCode: "quota", pending: 2 });
    expect(sent).toHaveLength(1);
  });

  it("the new entries go out on the next sync once there is room", async () => {
    const old = await oneOnServer();
    const fresh = await putLocal(input({ note: "new", ts: t(-4000) }));
    await tombstoneLocal(old.id);
    await createSyncEngine(limited(), () => clockNow).syncNow();
    const status = await engine().syncNow(); // the real server has room now
    expect(status).toMatchObject({ state: "idle", pending: 0 });
    expect(server.rows.get(fresh.id)!.note).toBe("new");
  });

  describe("at the byte limit an edit that grows the note is refused too (review R2-2)", () => {
    /** The server of t05 at its byte limit: any live row that is new or larger than the server's copy is refused; tombstones never. */
    const byteLimited = (sent: string[][] = []) => ({
      ...server.transport,
      pushEntries: async (batch: Parameters<typeof server.transport.pushEntries>[0]) => {
        sent.push(batch.map((r) => r.id));
        const grows = (r: (typeof batch)[number]) => r.deleted_at === null && (!server.rows.has(r.id) || (r.note ?? "").length > (server.rows.get(r.id)!.note ?? "").length);
        if (batch.some(grows)) throw quota("bytes");
        return server.transport.pushEntries(batch);
      },
    });

    it("the deletes go out alone, the growing edit stays queued with its text, the status says quota", async () => {
      const old = await oneOnServer();
      const other = await putLocal(input({ note: "other", ts: t(-4500) }));
      await engine().syncNow();
      await putLocal({ ...input({ note: "a much longer note than before", ts: t(-5000) }), id: old.id });
      await tombstoneLocal(other.id);
      const sent: string[][] = [];
      const status = await createSyncEngine(byteLimited(sent), () => clockNow).syncNow();
      expect(status).toMatchObject({ state: "error", errorCode: "quota", pending: 1 });
      expect(server.rows.get(other.id)!.deleted_at).not.toBeNull(); // the space was freed
      expect(server.rows.get(old.id)!.note).toBe("old");
      expect((await readOutbox(10)).map((r) => r.id)).toEqual([old.id]);
      expect(await noteOf(old.id)).toBe("a much longer note than before");
      expect(sent).toEqual([expect.arrayContaining([old.id, other.id]), [other.id]]); // the batch, then the delete alone (deletes and edits were already all it held)
    });

    it("with a new entry as well, a batch costs at most three requests, never a loop", async () => {
      const old = await oneOnServer();
      const other = await putLocal(input({ note: "other", ts: t(-4500) }));
      await engine().syncNow();
      await putLocal({ ...input({ note: "a much longer note than before", ts: t(-5000) }), id: old.id });
      await putLocal(input({ note: "brand new", ts: t(-4000) }));
      await tombstoneLocal(other.id);
      const sent: string[][] = [];
      const status = await createSyncEngine(byteLimited(sent), () => clockNow).syncNow();
      expect(status).toMatchObject({ errorCode: "quota", pending: 2 });
      expect(sent).toHaveLength(3);
      expect(sent[2]).toEqual([other.id]);
    });

    it("when nothing but growing edits is waiting there is nothing to free: the quota error as before", async () => {
      const old = await oneOnServer();
      await putLocal({ ...input({ note: "a much longer note than before", ts: t(-5000) }), id: old.id });
      const sent: string[][] = [];
      const status = await createSyncEngine(byteLimited(sent), () => clockNow).syncNow();
      expect(status).toMatchObject({ errorCode: "quota", pending: 1 });
      expect(sent).toHaveLength(1); // nothing smaller to try
    });
  });

  describe("a long queue of new entries in front of the deletes (review R7-1)", () => {
    async function oldEntries(n: number) {
      const out: string[] = [];
      for (let i = 0; i < n; i++) out.push((await putLocal(input({ note: `old ${i}`, ts: t(-90000 + i) }))).id);
      await engine().syncNow(); // on the server and confirmed
      return out;
    }
    const manyNew = async (n: number) => { for (let i = 0; i < n; i++) await putLocal(input({ note: `new ${i}`, ts: t(-50000 + i) })); };

    it("200 new entries refused, then a delete behind them: the delete still reaches the server (PH)", async () => {
      const [gone] = await oldEntries(1);
      await manyNew(200);
      at(T + 1000); // strictly later than the new entries, so the delete is really behind them in the queue
      await tombstoneLocal(gone);
      const sent: string[][] = [];
      const status = await createSyncEngine(limited(sent), () => clockNow).syncNow();
      expect(status).toMatchObject({ state: "error", errorCode: "quota", pending: 200 });
      expect(server.rows.get(gone)!.deleted_at).not.toBeNull();
      expect(sent.length).toBeLessThanOrEqual(3);
      expect(sent.at(-1)).toEqual([gone]);
      expect(await outboxSize()).toBe(200);
    });

    it("150 new entries refused with 60 deletes behind them: all 60 deletes arrive (PH2)", async () => {
      const olds = await oldEntries(60);
      await manyNew(150);
      at(T + 1000);
      for (const id of olds) await tombstoneLocal(id);
      const sent: string[][] = [];
      const status = await createSyncEngine(limited(sent), () => clockNow).syncNow();
      expect(status).toMatchObject({ errorCode: "quota", pending: 150 });
      expect(olds.every((id) => server.rows.get(id)!.deleted_at !== null)).toBe(true);
      expect(sent.length).toBeLessThanOrEqual(3);
    });

    it("an edit of an entry the server holds, behind 200 new ones, arrives too", async () => {
      const [old] = await oldEntries(1);
      await manyNew(200);
      at(T + 1000);
      await putLocal({ ...input({ note: "edited", ts: t(-90000) }), id: old });
      const status = await createSyncEngine(limited(), () => clockNow).syncNow();
      expect(status).toMatchObject({ errorCode: "quota", pending: 200 });
      expect(server.rows.get(old)!.note).toBe("edited");
    });

    it("the number of requests stays bounded by the batch limit however long the queue is", async () => {
      await oldEntries(1);
      await manyNew(450);
      const sent: string[][] = [];
      const status = await createSyncEngine(limited(sent), () => clockNow).syncNow();
      expect(status).toMatchObject({ errorCode: "quota", pending: 450 });
      expect(sent).toHaveLength(1); // the first batch is refused; there is nothing to free, so nothing more is sent
    });
  });

  it("a rate limit is not an entry quota: nothing is resent", async () => {
    const old = await oneOnServer();
    await putLocal(input({ note: "new", ts: t(-4000) }));
    await tombstoneLocal(old.id); // there is something that could be sent alone, and still it must not be
    let calls = 0;
    const throttled = { ...server.transport, pushEntries: async () => { calls++; throw Object.assign(new Error("sync_rate_limited"), { code: "P0001", status: 400 }); } };
    const status = await createSyncEngine(throttled, () => clockNow).syncNow();
    expect(status).toMatchObject({ errorCode: "quota", pending: 2 });
    expect(calls).toBe(1);
  });
});
