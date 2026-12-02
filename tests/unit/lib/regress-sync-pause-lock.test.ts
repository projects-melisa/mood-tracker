import { expect, it, vi } from 'vitest';
import { putLocal, wipeLocal } from '../../../src/lib/db';
import { createFakeServer, createFakeSupabase } from './fakes';
const h = vi.hoisted(() => ({ allowed: true, client: null as unknown }));
vi.mock('../../../src/lib/auth', () => ({ syncAllowed: () => h.allowed }));
vi.mock('../../../src/lib/supabase', () => ({ getSupabase: () => h.client }));
import { syncNow, setSyncPaused } from '../../../src/lib/sync';

it('rechecks permission after waiting for another tab to release the sync lock', async () => {
  await wipeLocal();
  const server = createFakeServer();
  server.seedSettings({ lang: 'en', tz: 'UTC', reminder_times: [], skip_if_logged: true, tags: [], client_updated_at: new Date().toISOString() });
  const sb = createFakeSupabase(server);
  h.client = sb.client;
  await putLocal({ ts: Date.now(), mood: 3, energy: null, emotions: [], tags: [], note: 'private' });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const request = vi.fn(async (_name: string, callback: () => Promise<unknown>) => { await gate; return callback(); });
  Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
  try {
    const pending = syncNow();
    expect(request).toHaveBeenCalled();
    await setSyncPaused(true);
    h.allowed = false; // auth's syncPaused event has now made syncAllowed false
    release();
    await pending;
    expect(sb.entriesRequests()).toEqual([]);
  } finally {
    Reflect.deleteProperty(navigator, 'locks');
  }
});
