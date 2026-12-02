// Contract stub (ARCHITECTURE.md §7.8). t06 replaces the bodies; signatures are frozen.
export type PushState = "unsupported" | "ios-needs-install" | "needs-account" | "denied" | "off" | "on";
export type PushErrorCode = "denied" | "needs-account" | "consent_required" | "endpoint_not_allowed"
  | "subscription_limit" | "rate_limited" | "offline" | "server";
export class PushError extends Error {
  constructor(public code: PushErrorCode) { super(code); }
}

const todo = (): never => { throw new Error("not implemented"); };

export const isIos = (): boolean => todo();
export const isStandalone = (): boolean => todo();
export function registerSW(): Promise<ServiceWorkerRegistration | null> { return todo(); }
export function pushState(): Promise<PushState> { return todo(); }
/** Must be called from a click handler (iOS). Reminder times/zone/language come from user_settings, not arguments. */
export function enablePush(): Promise<void> { return todo(); }
export function disablePush(): Promise<void> { return todo(); }
export function testPush(): Promise<void> { return todo(); }
