// Contract stub (ARCHITECTURE.md §7.7). t06 replaces the bodies; signatures are frozen.
import type { Tag } from "../moods";

export type SyncState = "disabled" | "idle" | "syncing" | "offline" | "error";
export type SyncErrorCode = "consent_required" | "auth_expired" | "server" | "quota";
export type SyncStatus = { state: SyncState; pending: number; lastSyncedAt: number | null; errorCode: SyncErrorCode | null };

const todo = (): never => { throw new Error("not implemented"); };

export function useSyncStatus(): SyncStatus { return todo(); }
export function startSync(): () => void { return todo(); } // main.tsx; returns a stop function
export function requestSync(): void { todo(); } // debounced 2 s
export function syncNow(): Promise<SyncStatus> { return todo(); }
export function setSyncPaused(_paused: boolean): Promise<void> { return todo(); } // PR-28; state "disabled" while paused

// Wire shape and test seam (§2.2)
export type RemoteEntry = {
  id: string; ts: string | null; mood: number | null; energy: number | null;
  emotions: string[]; tags: string[]; note: string;
  client_updated_at: string; deleted_at: string | null; updated_at?: string;
};
export type RemoteSettings = {
  lang: "en" | "id"; tz: string; reminder_times: string[];
  skip_if_logged: boolean; tags: Tag[]; client_updated_at: string; updated_at?: string;
};
export type SyncTransport = {
  pushEntries(rows: RemoteEntry[]): Promise<RemoteEntry[]>;
  pullEntries(since: string | null, limit: number): Promise<RemoteEntry[]>;
  pushSettings(s: RemoteSettings): Promise<void>;
  pullSettings(): Promise<RemoteSettings | null>;
};
export function createSyncEngine(_transport: SyncTransport, _now?: () => number): { syncNow(): Promise<SyncStatus> } { return todo(); }
