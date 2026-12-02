import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as db from '../../../src/lib/db';
import * as local from '../../../src/lib/local';
import { createSyncEngine } from '../../../src/lib/sync';
import { createFakeServer, remote } from './fakes';

const T = Date.UTC(2026, 11, 2);
const input = { ts: T, mood: 4 as const, energy: null, emotions: [], tags: [], note: 'v1' };
let server: ReturnType<typeof createFakeServer>;
beforeEach(async () => {
  await db.wipeLocal();
  server = createFakeServer();
  server.seedSettings({ lang: 'en', tz: 'UTC', reminder_times: [], skip_if_logged: true, tags: [], client_updated_at: new Date(T).toISOString() });
  await db.setMeta('ownerId', 'user-1');
});
afterEach(() => vi.restoreAllMocks());

it('keeps an edit committed between acknowledgement and applying the RPC response', async () => {
  const first = await db.putLocal(input);
  const realSettle = local.settlePush;
  let injected = false;
  // The reply is applied by one transaction (settlePush). An edit that commits right before it must survive.
  vi.spyOn(local, 'settlePush').mockImplementation(async (sent, replies) => {
    if (!injected) {
      injected = true;
      await db.putLocal({ ...input, id: first.id, note: 'v2' });
    }
    await realSettle(sent, replies);
  });
  await createSyncEngine(server.transport).syncNow();
  expect(injected).toBe(true);
  expect((await db.listEntries())[0].note).toBe('v2');
  expect(server.rows.get(first.id)?.note).toBe('v2');
});

it('pulls both rows when a page boundary splits equal updated_at timestamps', async () => {
  const stamp = new Date(T).toISOString();
  for (let i = 0; i < 499; i++) {
    server.put(remote({ id: crypto.randomUUID() }), new Date(T - 1000 - i).toISOString());
  }
  const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  server.put(remote({ id: a }), stamp);
  server.put(remote({ id: b }), stamp);
  // b existed locally before this full resync.
  await db.applyRemote([{ ...input, id: b, updatedAt: T, deletedAt: null }]);
  await createSyncEngine(server.transport).syncNow();
  expect(await db.listEntries()).toHaveLength(501);
  expect((await db.listEntries()).some(e => e.id === b)).toBe(true);
});
