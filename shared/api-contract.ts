// Shared request/response types for the Vercel API (api/index.ts) and the client (src/lib).
// Frozen contract: ARCHITECTURE.md §7.1. Import with `import type` only.
export type ApiErrorCode =
  | "bad_request" | "unauthorized" | "consent_required" | "not_found" | "payload_too_large"
  | "endpoint_not_allowed" | "subscription_limit" | "rate_limited" | "push_failed" | "forbidden"
  | "server_misconfigured" | "delete_incomplete" | "internal"
  | "invalid_credentials" | "email_taken" | "weak_password";
export type ApiError = { error: { code: ApiErrorCode } };
export type OkResponse = { ok: true };

export type PushKeyResponse = { publicKey: string };
export type PushSubscriptionJSONBody = { endpoint: string; keys: { p256dh: string; auth: string } };
/**
 * Registers this browser for reminders, or updates its settings. No account: the device is the unit (D26).
 * `lastCheckin` is the local date (YYYY-MM-DD) of the newest check-in, sent only while `skipIfLogged` is on.
 */
export type SubscribeRequest = {
  subscription: PushSubscriptionJSONBody;
  tz: string;
  times: string[];
  skipIfLogged: boolean;
  lastCheckin: string | null;
};
export type SubscribeResponse = { id: string; created: boolean };
/** The browser proves it owns the registration with the subscription's `auth` secret. */
export type UnsubscribeRequest = { endpoint: string; auth: string };
export type TestPushRequest = { endpoint: string; auth: string };
export type AccountDeleteRequest = { confirm: "DELETE" };
export type CronSummary = { claimed: number; sent: number; removed: number; failed: number };
/** What a push carries. `sentAt` (ms since epoch) is stamped by the server at send time; older servers leave it out. */
export type PushPayload = { title: string; body: string; url: string; tag: "checkin" | "test"; sentAt?: number };
/**
 * Service worker to the open, focused Rasa window when a push arrives (public/sw.js, src/views/PushBanner.tsx). The window
 * answers `{ shown: boolean }` on the transferred port within 1 s; only `shown: true` keeps the system notification quiet.
 * `respondBy` (ms since epoch, this device's clock) is when the page must have decided: a page that gets to it later shows
 * nothing and answers `shown: false`, because the worker has stopped waiting and alerts on its own.
 */
export type InAppPushMessage = {
  type: "rasa:push"; v: 1; title: string; body: string; url: string; tag: PushPayload["tag"]; sentAt: number; respondBy: number;
};

/**
 * Email and password sign-in, checked by the API against Rasa's own table (D29). The answer is an ordinary Supabase session,
 * which the client stores with auth.setSession().
 */
export type PasswordAuthRequest = { email: string; password: string };
export type PasswordSessionResponse = { access_token: string; refresh_token: string };
/** Signed in with a password account: replaces the password and signs out every other device. */
export type PasswordChangeRequest = { current: string; next: string };
