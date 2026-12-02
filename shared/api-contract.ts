// Shared request/response types for the Vercel API (api/index.ts) and the client (src/lib).
// Frozen contract: ARCHITECTURE.md §7.1. Import with `import type` only.
export type ApiErrorCode =
  | "bad_request" | "unauthorized" | "consent_required" | "not_found" | "payload_too_large"
  | "endpoint_not_allowed" | "subscription_limit" | "rate_limited" | "push_failed"
  | "server_misconfigured" | "delete_incomplete" | "internal";
export type ApiError = { error: { code: ApiErrorCode } };
export type OkResponse = { ok: true };

export type PushKeyResponse = { publicKey: string };
export type PushSubscriptionJSONBody = { endpoint: string; keys: { p256dh: string; auth: string } };
export type SubscribeRequest = { subscription: PushSubscriptionJSONBody };
export type SubscribeResponse = { id: string };
export type UnsubscribeRequest = { endpoint: string };
export type TestPushRequest = { endpoint: string };
export type AccountDeleteRequest = { confirm: "DELETE" };
export type CronSummary = { claimed: number; sent: number; removed: number; failed: number };
export type PushPayload = { title: string; body: string; url: string; tag: "checkin" | "test" };
