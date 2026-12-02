// Contract stub (ARCHITECTURE.md §7.6). t06 replaces the bodies; signatures are frozen.
import type { Lang } from "../i18n";

export type AuthStatus = "unconfigured" | "loading" | "signed-out" | "signed-in";
export type ConsentStatus = "unknown" | "none" | "outdated" | "given";
/** none = no device data waiting; pending = device data waiting for the "Upload?" answer; foreign = data belongs to another account. */
export type LocalDecision = "none" | "pending" | "foreign";
export type AuthState = {
  status: AuthStatus; userId: string | null; email: string | null;
  consent: ConsentStatus; localDecision: LocalDecision;
};
/** Same as private.min_consent_version() in SQL. Bump both together (PR-07). */
export const CONSENT_VERSION = 1;
/** Version of the privacy notice text shown to the user. */
export const NOTICE_VERSION = "2026-12-02";

export type AuthErrorCode = "invalid_email" | "rate_limited" | "invalid_code" | "expired" | "offline" | "unconfigured" | "unknown";
export class AuthFlowError extends Error {
  constructor(public code: AuthErrorCode) { super(code); }
}
export type AccountErrorCode = "offline" | "pending_changes" | "age_not_confirmed" | "server" | "delete_incomplete";
export class AccountError extends Error {
  constructor(public code: AccountErrorCode) { super(code); }
}

const todo = (): never => { throw new Error("not implemented"); };

export function useAuth(): AuthState { return todo(); }
export function getAuthState(): AuthState { return todo(); }
/** true only when signed-in, consent "given", localDecision "none", and sync is not paused. */
export function syncAllowed(): boolean { return todo(); }

export function requestCode(_email: string): Promise<void> { return todo(); } // AuthFlowError
export function verifyCode(_email: string, _code: string): Promise<void> { return todo(); } // AuthFlowError
/** Called once by main.tsx. Handles ?auth=link&token_hash=…&type=email|email_change, then removes it from the URL. */
export function completeLinkSignIn(): Promise<"signed-in" | "email-changed" | "none" | "error"> { return todo(); }
export function requestEmailChange(_newEmail: string): Promise<void> { return todo(); } // PR-26; AuthFlowError

/** rpc give_consent with local prefs as settings. Does not upload entries (PR-06). */
export function giveConsent(_opts: { locale: Lang; ageConfirmed: boolean }): Promise<void> { return todo(); }
export function localDataCount(): Promise<number> { return todo(); } // live entries owned by the device (ownerId null)
export function uploadLocalData(): Promise<{ queued: number }> { return todo(); } // §2.6 "Upload"
export function discardLocalData(): Promise<void> { return todo(); } // §2.6 "Don't upload" / foreign
export function forgetServerData(): Promise<void> { return todo(); } // withdraw consent (§6.3)
export function signOut(_opts: { wipeDevice: boolean; discardPending: boolean }): Promise<void> { return todo(); } // AccountError("pending_changes")
export function deleteAccount(): Promise<void> { return todo(); } // AccountError (§6.1)
