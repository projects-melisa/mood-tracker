import { openDB } from "idb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFakeServer, createFakeSupabase, trackWindowListeners, type FakeSupabase } from "./fakes";

const h = vi.hoisted(() => ({ sb: null as unknown }));
vi.mock("../../../src/lib/supabase", () => ({
  getSupabase: () => (h.sb as { client: unknown } | null)?.client ?? null,
  isServerConfigured: true,
}));
vi.mock("../../../src/lib/push", () => ({ disablePush: vi.fn(async () => undefined) }));
let auth: typeof import("../../../src/lib/auth");
let db: typeof import("../../../src/lib/db");
let sb: FakeSupabase;
let release: () => void;
const accountB = { id: "user-b", email: "b@example.com" };

beforeEach(async () => {
  release = trackWindowListeners();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.resetModules();
  sb = createFakeSupabase(createFakeServer());
  h.sb = sb;
  db = await import("../../../src/lib/db");
  await db.wipeLocal();
  auth = await import("../../../src/lib/auth");
});
afterEach(() => { release(); vi.restoreAllMocks(); vi.useRealTimers(); });

async function signIn() {
  sb.signIn(accountB);
  auth.getAuthState();
  await vi.waitFor(() => expect(auth.getAuthState().status).toBe("signed-in"));
}

it("does not send the previous account's private tags when the new account consents", async () => {
  const privateTag = { id: "private-therapy", label: "Private therapy", icon: "", group: "health" };
  // State left by account A signing out without wiping this device.
  await db.setMeta("ownerId", "user-a");
  localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [privateTag] }));
  await signIn();
  expect(auth.getAuthState().localDecision).toBe("foreign");
  await auth.giveConsent({ locale: "en", ageConfirmed: true });
  const calls = sb.calls.rpc.filter((c) => c.fn === "give_consent");
  expect(JSON.stringify(calls)).not.toContain("Private therapy");
});

it("requires explicit discard before wiping v1 entries that have never been uploaded", async () => {
  const v1 = await openDB("rasa", 1, { upgrade(d) {
    d.createObjectStore("entries", { keyPath: "id" }).createIndex("ts", "ts");
  } });
  await v1.put("entries", { id: "11111111-1111-4111-8111-111111111111", ts: Date.now(), mood: 3, emotions: [], tags: [] });
  v1.close();
  await signIn();
  expect(auth.getAuthState().consent).toBe("none");
  expect(await db.listEntries()).toHaveLength(1);
  expect(await db.outboxSize()).toBe(0);
  await expect(auth.signOut({ wipeDevice: true, discardPending: false })).rejects.toMatchObject({ code: "pending_changes" });
  expect(await db.listEntries()).toHaveLength(1);
});
