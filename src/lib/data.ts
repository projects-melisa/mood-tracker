// Contract stub (ARCHITECTURE.md §7.4). t06 replaces the bodies; signatures are frozen.
import type { Entry, EntryInput, ExportV2 } from "./db";

export type EntriesSnapshot = { ready: boolean; entries: Entry[] };
export type ImportResult = { imported: number; skipped: number; tagsAdded: number };
export type DataErrorCode = "invalid_file" | "storage_full" | "foreign_data";
export class DataError extends Error {
  constructor(public code: DataErrorCode) { super(code); }
}

const todo = (): never => { throw new Error("not implemented"); };

/** Hook (useSyncExternalStore). Updates after local writes, sync, and changes in other tabs. */
export function useEntries(): EntriesSnapshot { return todo(); }
export function saveEntry(_input: EntryInput): Promise<Entry> { return todo(); } // triggers requestSync()
export function deleteEntry(_id: string): Promise<void> { return todo(); } // tombstone + requestSync()
export function importFile(_json: unknown): Promise<ImportResult> { return todo(); } // v1 or v2; merges tags into prefs
export function exportJson(): Promise<ExportV2> { return todo(); } // §6.2
export function wipeDevice(): Promise<void> { return todo(); } // replaces the old local "delete all data"
