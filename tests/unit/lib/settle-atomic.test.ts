import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as db from "../../../src/lib/db";
import { createSyncEngine } from "../../../src/lib/sync";
import { createFakeServer } from "./fakes";

// Guards the race window of review #1 without depending on how settling is written: an edit that begins at the moment the
// sent row first leaves the outbox must survive, even when the server's reply differs from what was sent.

const T = Date.UTC(2026, 11, 2);
const input = { ts: T, mood: 4 as const, energy: null, emotions: [], tags: [], note: "v1" };
let server: ReturnType<typeof createFakeServer>;

beforeEach(async () => {
  await db.wipeLocal();
  server = createFakeServer();
  server.seedSettings({ lang: "en", tz: "UTC", reminder_times: [], skip_if_logged: true, tags: [], client_updated_at: new Date(T).toISOString() });
  await db.setMeta("ownerId", "user-1");
});
afterEach(() => vi.restoreAllMocks());

it("an edit that starts when the sent row leaves the outbox survives, local and server end at v2", async () => {
  const first = await db.putLocal(input);
  const realDelete = IDBObjectStore.prototype.delete;
  let edit: Promise<unknown> | null = null;
  vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
    const req = realDelete.call(this, key);
    if (this.name === "outbox" && key === first.id && !edit) {
      req.addEventListener("success", () => { edit = db.putLocal({ ...input, id: first.id, note: "v2" }); });
    }
    return req;
  });
  // The server clamps a client clock that runs ahead, so its reply differs from what was sent.
  const clamped = {
    ...server.transport,
    pushEntries: async (rows: Parameters<typeof server.transport.pushEntries>[0]) =>
      (await server.transport.pushEntries(rows)).map((r) => ({ ...r, client_updated_at: new Date(Date.parse(r.client_updated_at) - 60_000).toISOString() })),
  };
  await createSyncEngine(clamped).syncNow();
  await edit;
  vi.restoreAllMocks();
  await createSyncEngine(server.transport).syncNow(); // a later run may still send it
  expect(edit).not.toBeNull(); // the hook really fired
  expect((await db.listEntries())[0].note).toBe("v2");
  expect(server.rows.get(first.id)?.note).toBe("v2");
});
