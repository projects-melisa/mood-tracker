import { afterEach, describe, expect, it, vi } from "vitest";
import { announceAuthLink, EVENTS, takeAuthLinkResult } from "../../../src/lib/internal";

afterEach(() => { takeAuthLinkResult(); });

describe("the result of a sign-in link", () => {
  it("is nothing until a link has been completed", () => {
    expect(takeAuthLinkResult()).toBeNull();
  });

  it("reaches a listener that is already there, as an event with the result", () => {
    const seen = vi.fn();
    const on = (e: Event) => seen((e as CustomEvent).detail);
    addEventListener(EVENTS.authLink, on);
    announceAuthLink("signed-in");
    removeEventListener(EVENTS.authLink, on);
    expect(seen).toHaveBeenCalledWith("signed-in");
  });

  it("is kept for a reader that arrives late, and can be read only once", () => {
    announceAuthLink("error"); // nobody is listening yet
    expect(takeAuthLinkResult()).toBe("error");
    expect(takeAuthLinkResult()).toBeNull();
  });

  it("the latest result wins", () => {
    announceAuthLink("error");
    announceAuthLink("email-changed");
    expect(takeAuthLinkResult()).toBe("email-changed");
  });

  it("each of the three results survives the round trip", () => {
    for (const result of ["signed-in", "email-changed", "error"] as const) {
      announceAuthLink(result);
      expect(takeAuthLinkResult()).toBe(result);
    }
  });
});
