import { describe, expect, it } from "vitest";
import { STRINGS } from "../../../src/i18n";

// Supabase answers otp_expired for a wrong code and for an expired one alike (QA-01), so the one message must be true for both.
describe("the message for otp_expired", () => {
  it("English says the code is wrong or expired", () => {
    expect(STRINGS.en.authErr.expired).toBe("That code isn't right or has expired. Check it, or ask for a new one.");
  });
  it("Indonesian says the code is wrong or expired", () => {
    expect(STRINGS.id.authErr.expired).toBe("Kode itu salah atau sudah kedaluwarsa. Periksa lagi, atau minta kode baru.");
  });
});
