import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint } from "../../api/index.ts";
import { ALLOWED, REJECTED } from "./push-endpoint-matrix.ts";

describe("isAllowedPushEndpoint (SSRF allowlist)", () => {
  it.each(ALLOWED)("allows %s", (u) => expect(isAllowedPushEndpoint(u)).toBe(true));
  it.each(REJECTED)("rejects %s", (u) => expect(isAllowedPushEndpoint(u)).toBe(false));
  it("rejects endpoints longer than 1024 characters", () => {
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/" + "a".repeat(1024))).toBe(false);
  });
  it("accepts an endpoint of exactly 1024 characters", () => {
    const u = "https://fcm.googleapis.com/" + "a".repeat(1024 - "https://fcm.googleapis.com/".length);
    expect(u.length).toBe(1024);
    expect(isAllowedPushEndpoint(u)).toBe(true);
  });
});
