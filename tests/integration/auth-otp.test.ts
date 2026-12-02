import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonClient, assertOnlyTestUsers, cleanup, TEST_DOMAIN, uuid, verifyOtpPatiently } from "./setup.ts";

// t04 verification note 2: verifyOtp accepts type "email" for the code and for the token_hash of the sign-in link,
// for a brand-new user (sign-up template) and an existing one (magic-link template).
const PATIENT = 400_000; // verifyOtpPatiently may wait out a 5-minute rate-limit window

describe.skipIf(!process.env.RASA_IT)("passwordless sign-in", () => {
  const created: string[] = [];
  beforeAll(assertOnlyTestUsers);
  afterAll(async () => {
    for (const id of created) await admin.auth.admin.deleteUser(id);
    await cleanup();
  });

  const link = async (email: string) => {
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    expect(error).toBeNull();
    created.push(data.user!.id);
    return data.properties!;
  };

  it.each([
    ["new user, 6-digit code", "new", "code"],
    ["new user, token_hash link", "new", "hash"],
    ["existing user, 6-digit code", "existing", "code"],
    ["existing user, token_hash link", "existing", "hash"],
  ])("%s", async (_n, kind, how) => {
    const email = `it-${uuid()}${TEST_DOMAIN}`;
    if (kind === "existing") {
      const { data } = await admin.auth.admin.createUser({ email, email_confirm: true });
      created.push(data.user!.id);
    }
    const p = await link(email);
    expect(p.email_otp).toMatch(/^\d{6}$/);
    const client = anonClient();
    const { data, error } = how === "code"
      ? await verifyOtpPatiently(client, { email, token: p.email_otp, type: "email" })
      : await verifyOtpPatiently(client, { token_hash: p.hashed_token, type: "email" });
    expect(error).toBeNull();
    expect(data.session?.access_token).toBeTruthy();
    expect(data.user?.email).toBe(email);
  }, PATIENT);

  it("a one-time code cannot be used twice", async () => {
    const email = `it-${uuid()}${TEST_DOMAIN}`;
    const p = await link(email);
    expect((await verifyOtpPatiently(anonClient(), { email, token: p.email_otp, type: "email" })).error).toBeNull();
    expect((await verifyOtpPatiently(anonClient(), { email, token: p.email_otp, type: "email" })).error).not.toBeNull();
  }, PATIENT);

  it("a wrong code is refused", async () => {
    const email = `it-${uuid()}${TEST_DOMAIN}`;
    const p = await link(email);
    const wrong = p.email_otp === "000000" ? "111111" : "000000";
    expect((await verifyOtpPatiently(anonClient(), { email, token: wrong, type: "email" })).error).not.toBeNull();
  }, PATIENT);
});
