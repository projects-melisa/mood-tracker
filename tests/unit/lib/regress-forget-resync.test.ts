// Review round 4/5 (B1, D21): withdrawing consent, then consenting again, must never cost a device its check-ins.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeServer, createFakeSupabase, trackWindowListeners, type FakeServer, type FakeSupabase } from "./fakes";

const h = vi.hoisted(() => ({ sb: null as unknown }));
vi.mock("../../../src/lib/supabase", () => ({ getSupabase: () => (h.sb as { client: unknown } | null)?.client ?? null, isServerConfigured: true }));
vi.mock("../../../src/lib/push", () => ({ disablePush: vi.fn(async () => undefined) }));

let auth: typeof import("../../../src/lib/auth");
let db: typeof import("../../../src/lib/db");
let sync: typeof import("../../../src/lib/sync");
let server: FakeServer;
let sb: FakeSupabase;
let release: () => void;
const ME = { id: "user-1", email: "me@example.com" };
const DAY = 86_400_000;
const entry = (note: string, day = 20) => ({ ts: Date.UTC(2026, 10, day), mood: 3 as const, energy: null, emotions: [], tags: [], note });

beforeEach(async () => {
  release = trackWindowListeners();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.resetModules();
  server = createFakeServer();
  server.state.consents.push({ id: 1, consent_version: 1, notice_version: "2026-12-02", locale: "en", granted_at: "2026-12-02T00:00:00.000Z", withdrawn_at: null });
  server.seedSettings({ lang: "en", tz: "UTC", reminder_times: ["20:00"], skip_if_logged: true, tags: [], client_updated_at: "2026-01-01T00:00:00.000Z" });
  sb = createFakeSupabase(server);
  h.sb = sb;
  db = await import("../../../src/lib/db");
  await db.wipeLocal();
  localStorage.clear();
  sync = await import("../../../src/lib/sync");
  auth = await import("../../../src/lib/auth");
});
afterEach(() => { release(); vi.restoreAllMocks(); vi.useRealTimers(); });

async function signedIn() {
  sb.signIn(ME);
  auth.getAuthState();
  await vi.waitFor(() => expect(auth.getAuthState()).toMatchObject({ status: "signed-in", userId: ME.id }));
}
/** A device that owns its data and has it on the server. */
async function syncedDevice(...notes: string[]) {
  await db.setMeta("ownerId", ME.id);
  for (const [i, n] of notes.entries()) await db.putLocal(entry(n, 10 + i));
  await signedIn();
  await vi.waitFor(() => expect(auth.syncAllowed()).toBe(true));
  await sync.syncNow();
  expect(server.live()).toHaveLength(notes.length);
  expect(await db.outboxSize()).toBe(0);
}
/** What the account's other device does: withdraw consent (server data goes), then consent again. */
async function otherDeviceForgetsAndConsentsAgain() {
  await sb.client.rpc("forget_my_data", {});
  await sb.client.rpc("give_consent", {
    p_consent_version: 1, p_notice_version: "2026-12-02", p_locale: "en", p_age_confirmed: true,
    p_settings: { lang: "en", tz: "UTC", reminder_times: ["20:00"], skip_if_logged: true, tags: [], client_updated_at: "1970-01-01T00:00:00.000Z" },
  });
}
const oldFullResync = async () => { await db.setMeta("lastFullPullAt", Date.now() - 21 * DAY); };
const localNotes = async () => (await db.listEntries()).map((e) => e.note).sort();
const askedEvent = () => { dispatchEvent(new Event("rasa:consent-check")); };

describe("this device withdraws consent and consents again (P14, P15)", () => {
  it("withdrawing hands the data back to the device: no owner, no cursor, entries kept (D21 a)", async () => {
    await syncedDevice("one", "two");
    await auth.forgetServerData();
    expect(await db.getMeta("ownerId")).toBeNull();
    expect(await db.getMeta("pullCursor")).toBeNull();
    expect(await db.getMeta("lastFullPullAt")).toBeNull();
    expect(await localNotes()).toEqual(["one", "two"]);
    expect(await auth.localDataCount()).toBe(2);
  });

  it("consenting again asks what to do with the entries, and uploading sends each exactly once (P14)", async () => {
    await syncedDevice("one", "two");
    await auth.forgetServerData();
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(auth.getAuthState().localDecision).toBe("pending");
    expect(await auth.localDataCount()).toBe(2);
    await auth.uploadLocalData();
    await vi.waitFor(() => expect(auth.syncAllowed()).toBe(true));
    await sync.syncNow();
    expect(server.live()).toHaveLength(2);
    expect(await localNotes()).toEqual(["one", "two"]);
    expect(await auth.localDataCount()).toBe(0);
  });

  it("after uploading, a full resync keeps both (P15)", async () => {
    await syncedDevice("one", "two");
    await auth.forgetServerData();
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    await auth.uploadLocalData();
    await vi.waitFor(() => expect(auth.syncAllowed()).toBe(true));
    await sync.syncNow();
    await oldFullResync();
    await sync.syncNow();
    expect(await localNotes()).toEqual(["one", "two"]);
    expect(server.live()).toHaveLength(2);
  });

  it("discarding after consenting again wipes the device and takes the account's data (nothing left behind to resurrect)", async () => {
    await syncedDevice("one");
    await auth.forgetServerData();
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    await auth.discardLocalData();
    await vi.waitFor(() => expect(auth.syncAllowed()).toBe(true));
    await sync.syncNow();
    expect(await localNotes()).toEqual([]);
    expect(server.live()).toHaveLength(0);
  });
});

describe("another device of the account withdraws and consents again (D21 b)", () => {
  it("this device keeps everything, and is asked, before any sync can remove it", async () => {
    await syncedDevice("one", "two");
    await otherDeviceForgetsAndConsentsAgain();
    askedEvent();
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("pending"));
    expect(await localNotes()).toEqual(["one", "two"]);
    expect(await auth.localDataCount()).toBe(2);
    expect(await db.getMeta("ownerId")).toBeNull();
    await oldFullResync();
    await sync.syncNow(); // no sync is allowed while the question is open
    expect(await localNotes()).toEqual(["one", "two"]);
  });

  it("a sync that runs before this device has heard about it does not remove anything either", async () => {
    await syncedDevice("one", "two");
    await otherDeviceForgetsAndConsentsAgain();
    await oldFullResync();
    await sync.syncNow(); // the consent still looks given here
    expect(await localNotes()).toEqual(["one", "two"]);
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("pending")); // and the run asked the account module to look again
    expect(await auth.localDataCount()).toBe(2);
  });

  it("only the check-ins the server does not have are the question (the others come from the account)", async () => {
    await syncedDevice("one", "two");
    await otherDeviceForgetsAndConsentsAgain();
    // The other device uploaded what it had: one of this device's entries (same id) and one of its own.
    const mine = (await db.listEntries()).find((e) => e.note === "one")!;
    await sb.client.rpc("sync_entries", { p_rows: [
      { id: mine.id, ts: new Date(mine.ts).toISOString(), mood: 3, energy: null, emotions: [], tags: [], note: "one", client_updated_at: new Date(mine.updatedAt).toISOString(), deleted_at: null },
    ] });
    askedEvent();
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("pending"));
    expect(await auth.localDataCount()).toBe(1);
  });

  it("uploading after the question sends the rows again without duplicating any (the server keeps one per id)", async () => {
    await syncedDevice("one", "two");
    await otherDeviceForgetsAndConsentsAgain();
    const mine = (await db.listEntries()).find((e) => e.note === "one")!;
    await sb.client.rpc("sync_entries", { p_rows: [
      { id: mine.id, ts: new Date(mine.ts).toISOString(), mood: 3, energy: null, emotions: [], tags: [], note: "one", client_updated_at: new Date(mine.updatedAt).toISOString(), deleted_at: null },
    ] });
    askedEvent();
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("pending"));
    await auth.uploadLocalData();
    await vi.waitFor(() => expect(auth.syncAllowed()).toBe(true));
    await sync.syncNow();
    expect(server.live()).toHaveLength(2);
    expect(await localNotes()).toEqual(["one", "two"]);
  });
});

describe("a new consent version without any loss (no question)", () => {
  it("consenting again for the same account keeps every entry and asks nothing", async () => {
    await syncedDevice("one", "two");
    server.state.consents[0].consent_version = 0; // the notice changed: the active consent is out of date
    askedEvent();
    await vi.waitFor(() => expect(auth.getAuthState().consent).toBe("outdated"));
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    await vi.waitFor(() => expect(auth.getAuthState()).toMatchObject({ consent: "given", localDecision: "none" }));
    await oldFullResync();
    await sync.syncNow();
    expect(await localNotes()).toEqual(["one", "two"]);
    expect(server.live()).toHaveLength(2);
    expect(await auth.localDataCount()).toBe(0);
  });
});

describe("a full resync only removes what the server once confirmed (D21 c)", () => {
  it("a check-in the server never confirmed survives, even with an empty queue and a matching grant", async () => {
    await db.setMeta("ownerId", ME.id);
    for (const n of ["one", "two"]) {
      const e = await db.putLocal(entry(n));
      await db.ackOutbox([{ id: e.id, updatedAt: e.updatedAt }]); // off the queue without the server ever answering
    }
    await db.setMeta("grantId", 1);
    await signedIn();
    await vi.waitFor(() => expect(auth.syncAllowed()).toBe(true));
    await oldFullResync();
    await sync.syncNow();
    expect(await localNotes()).toEqual(["one", "two"]);
  });

  it("a check-in the server confirmed and later removed (deleted on another device) is still removed", async () => {
    await syncedDevice("one", "two");
    const gone = (await db.listEntries()).find((e) => e.note === "two")!;
    server.rows.delete(gone.id);
    await oldFullResync();
    await sync.syncNow();
    expect(await localNotes()).toEqual(["one"]);
  });
});

describe("data from before the confirmation marker existed", () => {
  it("rows the server holds are recognised at the first look, rows it lacks are the question", async () => {
    await db.setMeta("ownerId", ME.id);
    const a = await db.putLocal(entry("on the server"));
    await db.putLocal(entry("only here", 12));
    await db.ackOutbox([{ id: a.id, updatedAt: a.updatedAt }]);
    const all = await db.readOutbox(10);
    for (const r of all) await db.ackOutbox([{ id: r.id, updatedAt: r.updatedAt }]); // an old database: nothing queued, nothing marked
    server.put({ id: a.id, ts: new Date(a.ts).toISOString(), mood: 3, energy: null, emotions: [], tags: [], note: "on the server", client_updated_at: new Date(a.updatedAt).toISOString(), deleted_at: null }, "2026-12-01T00:00:00.000Z");
    await signedIn();
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("pending"));
    expect(await auth.localDataCount()).toBe(1);
    expect(await localNotes()).toEqual(["on the server", "only here"]);
  });
});

describe("no entry traffic while sync is paused (PR-28, review R5-1)", () => {
  const entriesRequests = () => sb.calls.rest.filter((c) => c === "select:entries").length;
  const refreshSettled = async () => {
    sb.calls.rest.length = 0;
    askedEvent();
    await vi.waitFor(() => expect(sb.calls.rest).toContain("select:consents"));
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };

  it("a new consent grant seen while paused sends no request for entries and changes nothing (PP)", async () => {
    await syncedDevice("one", "two");
    await sync.setSyncPaused(true);
    await otherDeviceForgetsAndConsentsAgain();
    const grantBefore = await db.getMeta("grantId");
    await refreshSettled();
    expect(entriesRequests()).toBe(0);
    expect(await db.getMeta("grantId")).toBe(grantBefore);
    expect(auth.getAuthState().localDecision).toBe("none");
  });

  it("after resuming: nothing is pruned, then the match runs and the question appears (PP, after resume)", async () => {
    await syncedDevice("one", "two");
    await sync.setSyncPaused(true);
    await otherDeviceForgetsAndConsentsAgain();
    await refreshSettled();
    await oldFullResync();
    await sync.setSyncPaused(false);
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("pending"));
    expect(await localNotes()).toEqual(["one", "two"]);
    expect(await auth.localDataCount()).toBe(2);
  });

  it("after resuming, the match runs even when no full resync is due (the resume itself looks again)", async () => {
    await syncedDevice("one", "two");
    await sync.setSyncPaused(true);
    await otherDeviceForgetsAndConsentsAgain();
    await refreshSettled();
    await sync.setSyncPaused(false);
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("pending"));
    expect(await localNotes()).toEqual(["one", "two"]);
  });

  it("a device from before the grant marker, paused at its first sign-in, sends no request for entries either (PPL)", async () => {
    await db.setMeta("ownerId", ME.id);
    const e = await db.putLocal(entry("old data"));
    await db.ackOutbox([{ id: e.id, updatedAt: e.updatedAt }]);
    await db.setMeta("paused", true);
    await signedIn();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    expect(entriesRequests()).toBe(0);
    expect(await db.getMeta("grantId")).toBeUndefined();
    await sync.setSyncPaused(false);
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("pending")); // the server holds none of it: the question
    expect(await localNotes()).toEqual(["old data"]);
  });
});

describe("a delete made on another device is not a check-in only this device has (review R5-2, PV)", () => {
  it("the fake server answers `deleted_at is null` like PostgREST, so these tests can tell the two apart", async () => {
    await syncedDevice("keep", "gone");
    const gone = (await db.listEntries()).find((e) => e.note === "gone")!;
    await sb.client.rpc("sync_entries", { p_rows: [
      { id: gone.id, ts: new Date(gone.ts).toISOString(), mood: 3, energy: null, emotions: [], tags: [], note: "", client_updated_at: new Date(gone.updatedAt + 1000).toISOString(), deleted_at: new Date(gone.updatedAt + 1000).toISOString() },
    ] });
    const all = (await sb.client.from("entries").select()) as unknown as { data: { id: string }[] };
    const live = (await sb.client.from("entries").select().is("deleted_at", null)) as unknown as { data: { id: string }[] };
    expect(all.data.map((r) => r.id)).toContain(gone.id);
    expect(live.data.map((r) => r.id)).not.toContain(gone.id);
    expect(live.data).toHaveLength(1);
  });

  it("a new consent version with a tombstone on the server asks nothing", async () => {
    await syncedDevice("keep", "deleted elsewhere");
    const gone = (await db.listEntries()).find((e) => e.note === "deleted elsewhere")!;
    await sb.client.rpc("sync_entries", { p_rows: [
      { id: gone.id, ts: new Date(gone.ts).toISOString(), mood: 3, energy: null, emotions: [], tags: [], note: "", client_updated_at: new Date(gone.updatedAt + 1000).toISOString(), deleted_at: new Date(gone.updatedAt + 1000).toISOString() },
    ] });
    server.state.consents[0].withdrawn_at = "2026-12-03T00:00:00.000Z";
    server.state.consents.push({ id: 2, consent_version: 1, notice_version: "2026-12-02", locale: "en", granted_at: "2026-12-03T00:00:00.000Z", withdrawn_at: null });
    askedEvent();
    await vi.waitFor(async () => expect(await db.getMeta("grantId")).toBe(2));
    expect(auth.getAuthState().localDecision).toBe("none");
    expect(await db.getMeta("ownerId")).toBe(ME.id);
    await sync.syncNow(); // the next pull takes the delete
    expect(await localNotes()).toEqual(["keep"]);
  });
});
