// Contract stub (ARCHITECTURE.md §7.3). t06 replaces the bodies; signatures are frozen.
import type { IDBPDatabase } from "idb";
import type { Energy, Mood, Tag } from "../moods";
import type { Lang } from "../i18n";

export type Entry = {
  id: string; ts: number; mood: Mood; energy: Energy | null;
  emotions: string[]; tags: string[]; note: string;
  updatedAt: number;
};
export type EntryInput = Omit<Entry, "updatedAt" | "id"> & { id?: string };
export type StoredEntry = Entry & { deletedAt: number | null };

export type Meta = {
  ownerId: string | null;
  pullCursor: string | null;
  lastFullPullAt: number | null;
  settingsDirty: boolean;
  v1ImportedAt: number | null;
  persistAsked: boolean;
  paused: boolean; // PR-28 sync paused
};

export type ExportV1 = { app: "rasa"; version: 1; tags?: Tag[]; entries: unknown[] } | unknown[];
export type ExportV2 = {
  app: "rasa"; version: 2; exportedAt: string; source: "server" | "device";
  settings: { lang: Lang; tags: Tag[]; reminderTimes: string[]; skipIfLogged: boolean };
  entries: (Entry & { createdAt?: string; serverUpdatedAt?: string })[];
  consents: { consentVersion: number; noticeVersion: string; locale: Lang; grantedAt: string; withdrawnAt: string | null }[];
  pushDevices: { id: string; createdAt: string; lastSuccessAt: string | null }[];
};

const todo = (): never => { throw new Error("not implemented"); };

export const DB_NAME = "rasa";
export const DB_VERSION = 2;
export function openDb(_name?: string): Promise<IDBPDatabase<unknown>> { return todo(); }

export function listEntries(): Promise<Entry[]> { return todo(); }
export function putLocal(_input: EntryInput): Promise<Entry> { return todo(); }
export function tombstoneLocal(_id: string): Promise<void> { return todo(); }
export function readOutbox(_limit: number): Promise<StoredEntry[]> { return todo(); }
export function ackOutbox(_acks: { id: string; updatedAt: number }[]): Promise<void> { return todo(); }
export function applyRemote(_rows: StoredEntry[], _opts?: { force?: boolean }): Promise<{ changed: number }> { return todo(); }
export function markAllDirty(): Promise<number> { return todo(); }
export function outboxSize(): Promise<number> { return todo(); }
export function getMeta<K extends keyof Meta>(_key: K): Promise<Meta[K] | undefined> { return todo(); }
export function setMeta<K extends keyof Meta>(_key: K, _value: Meta[K]): Promise<void> { return todo(); }
export function wipeLocal(): Promise<void> { return todo(); }

export function parseExport(_data: unknown): { entries: EntryInput[]; tags: Tag[]; skipped: number; version: 1 | 2 } { return todo(); }
export function toUuid(_id: string): Promise<string> { return todo(); }
export const newId = (): string => crypto.randomUUID();
/** Local calendar day, YYYY-MM-DD (same behavior as the old src/db.ts). */
export function dayKey(ts: number | Date): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
