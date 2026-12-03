// In-memory stand-in for src/lib/* (the real modules are still contract stubs, owned by t06).
// Every UI test file mocks the five modules with the factories below:
//   vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
// and drives the world through `fake`.
import { useSyncExternalStore } from "react";
import { vi, type Mock } from "vitest";
import type { Entry, EntryInput, ExportV2 } from "../../../src/lib/db";
import type { AuthState } from "../../../src/lib/auth";
import type { Prefs } from "../../../src/lib/prefs";
import type { PushState } from "../../../src/lib/push";
import type { SyncStatus } from "../../../src/lib/sync";
import { DEFAULT_TAGS } from "../../../src/moods";

function cell<T>(initial: () => T) {
  let value = initial();
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set(next: T | ((old: T) => T)) {
      value = typeof next === "function" ? (next as (old: T) => T)(value) : next;
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
    reset() { value = initial(); subs.forEach((f) => f()); },
  };
}

const initialAuth = (): AuthState => ({ status: "signed-out", userId: null, email: null, consent: "unknown", localDecision: "none", passwordAccount: false });
const initialPrefs = (): Prefs => ({ lang: "en", theme: "auto", tags: DEFAULT_TAGS, reminderTimes: ["20:00"], skipIfLogged: true });
const initialSync = (): SyncStatus => ({ state: "disabled", pending: 0, lastSyncedAt: null, errorCode: null, paused: false });

const resets: (() => void)[] = [];
/** A vi.fn whose implementation is restored by fake.reset(). */
function spy<A extends unknown[], R>(impl: (...a: A) => R): Mock<(...a: A) => R> {
  const fn = vi.fn(impl);
  resets.push(() => { fn.mockReset(); fn.mockImplementation(impl); });
  return fn;
}

const entries = cell(() => ({ ready: true, entries: [] as Entry[] }));
const prefs = cell(initialPrefs);
const auth = cell(initialAuth);
const sync = cell(initialSync);
/** What the device is: an iPhone or not, and whether Rasa runs from the home screen. */
const platform = cell(() => ({ ios: false, standalone: false }));
const push = cell<PushState>(() => "off");

const emptyExport = (): ExportV2 => ({
  app: "rasa", version: 2, exportedAt: "2026-12-02T00:00:00.000Z", source: "device",
  settings: { lang: "en", tags: DEFAULT_TAGS, reminderTimes: ["20:00"], skipIfLogged: true },
  entries: [], consents: [], pushDevices: [],
});

export const fn = {
  saveEntry: spy(async (input: EntryInput): Promise<Entry> => {
    const e: Entry = { ...input, id: input.id ?? crypto.randomUUID(), updatedAt: Date.now() };
    entries.set((s) => ({ ...s, entries: [...s.entries.filter((x) => x.id !== e.id), e].sort((a, b) => a.ts - b.ts) }));
    return e;
  }),
  deleteEntry: spy(async (id: string) => { entries.set((s) => ({ ...s, entries: s.entries.filter((x) => x.id !== id) })); }),
  importFile: spy(async (_json: unknown) => ({ imported: 0, skipped: 0, tagsAdded: 0 })),
  exportJson: spy(async () => ({ ...emptyExport(), entries: entries.get().entries })),
  wipeDevice: spy(async () => { entries.set((s) => ({ ...s, entries: [] })); }),

  setPrefs: spy((patch: Partial<Prefs>) => { prefs.set((p) => ({ ...p, ...patch })); }),

  requestCode: spy(async (_email: string) => {}),
  verifyCode: spy(async (_email: string, _code: string) => {}),
  signInWithGoogle: spy(async () => {}),
  signInWithPassword: spy(async (_email: string, _password: string) => {}),
  registerWithPassword: spy(async (_email: string, _password: string) => {}),
  changePassword: spy(async (_current: string, _next: string) => {}),
  requestEmailChange: spy(async (_email: string) => {}),
  giveConsent: spy(async (_o: { locale: string; ageConfirmed: boolean }) => {}),
  localDataCount: spy(async () => 0),
  uploadLocalData: spy(async () => ({ queued: 0 })),
  discardLocalData: spy(async () => {}),
  forgetServerData: spy(async () => {}),
  signOut: spy(async (_o: { wipeDevice: boolean; discardPending: boolean }) => {}),
  deleteAccount: spy(async () => {}),

  syncNow: spy(async () => sync.get()),
  setSyncPaused: spy(async (p: boolean) => { sync.set((s) => ({ ...s, paused: p, state: p ? "disabled" : "idle" })); }),

  pushState: spy(async () => push.get()),
  enablePush: spy(async () => {}),
  disablePush: spy(async () => {}),
  testPush: spy(async () => {}),
};

export const fake = {
  entries, prefs, auth, sync, push, platform,
  setEntries(list: Entry[]) { entries.set({ ready: true, entries: [...list].sort((a, b) => a.ts - b.ts) }); },
  signIn(over: Partial<AuthState> = {}) {
    auth.set({ status: "signed-in", userId: "u1", email: "ada@example.com", consent: "given", localDecision: "none", passwordAccount: false, ...over });
  },
  reset() {
    [entries, prefs, auth, sync, push, platform].forEach((c) => c.reset());
    resets.forEach((r) => r());
  },
};

export async function dataModule() {
  const actual = await vi.importActual<typeof import("../../../src/lib/data")>("../../../src/lib/data");
  return {
    ...actual,
    useEntries: () => useSyncExternalStore(entries.subscribe, entries.get),
    saveEntry: fn.saveEntry, deleteEntry: fn.deleteEntry, importFile: fn.importFile, exportJson: fn.exportJson, wipeDevice: fn.wipeDevice,
  };
}

export async function prefsModule() {
  const actual = await vi.importActual<typeof import("../../../src/lib/prefs")>("../../../src/lib/prefs");
  return {
    ...actual,
    usePrefs: () => [useSyncExternalStore(prefs.subscribe, prefs.get), fn.setPrefs] as const,
    getPrefs: prefs.get,
    setPrefs: fn.setPrefs,
  };
}

export async function authModule() {
  const actual = await vi.importActual<typeof import("../../../src/lib/auth")>("../../../src/lib/auth");
  return {
    ...actual,
    useAuth: () => useSyncExternalStore(auth.subscribe, auth.get),
    getAuthState: auth.get,
    syncAllowed: () => auth.get().status === "signed-in",
    requestCode: fn.requestCode, verifyCode: fn.verifyCode, signInWithGoogle: fn.signInWithGoogle, requestEmailChange: fn.requestEmailChange,
    signInWithPassword: fn.signInWithPassword, registerWithPassword: fn.registerWithPassword, changePassword: fn.changePassword,
    completeLinkSignIn: async () => "none" as const,
    giveConsent: fn.giveConsent, localDataCount: fn.localDataCount, uploadLocalData: fn.uploadLocalData,
    discardLocalData: fn.discardLocalData, forgetServerData: fn.forgetServerData, signOut: fn.signOut, deleteAccount: fn.deleteAccount,
  };
}

export async function syncModule() {
  const actual = await vi.importActual<typeof import("../../../src/lib/sync")>("../../../src/lib/sync");
  return {
    ...actual,
    useSyncStatus: () => useSyncExternalStore(sync.subscribe, sync.get),
    startSync: () => () => {}, requestSync: () => {},
    syncNow: fn.syncNow, setSyncPaused: fn.setSyncPaused,
  };
}

export async function pushModule() {
  const actual = await vi.importActual<typeof import("../../../src/lib/push")>("../../../src/lib/push");
  return {
    ...actual,
    isIos: () => platform.get().ios, isStandalone: () => platform.get().standalone, registerSW: async () => null,
    pushState: fn.pushState, enablePush: fn.enablePush, disablePush: fn.disablePush, testPush: fn.testPush,
  };
}
