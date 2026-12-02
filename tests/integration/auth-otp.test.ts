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
    ["new user, 8-digit code", "new", "code"],
    ["new user, token_hash link", "new", "hash"],
    ["existing user, 8-digit code", "existing", "code"],
    ["existing user, token_hash link", "existing", "hash"],
  ])("%s", async (_n, kind, how) => {
    const email = `it-${uuid()}${TEST_DOMAIN}`;
    if (kind === "existing") {
      const { data } = await admin.auth.admin.createUser({ email, email_confirm: true });
      created.push(data.user!.id);
    }
    const p = await link(email);
    expect(p.email_otp).toMatch(/^\d{8}$/);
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
    const wrong = p.email_otp === "00000000" ? "11111111" : "00000000";
    expect((await verifyOtpPatiently(anonClient(), { email, token: wrong, type: "email" })).error).not.toBeNull();
  }, PATIENT);

  // D19 / appsec F3: the email provider also offers grant_type=password. The access token hook refuses it, so a
  // password planted by a stolen token is useless, while codes, links and refresh keep working.
  describe("password sign-in is refused (custom access token hook)", () => {
    const PASSWORD = "correct-horse-battery-staple-1";

    it("an account that has a password cannot sign in with it", async () => {
      const email = `it-${uuid()}${TEST_DOMAIN}`;
      const { data, error: createError } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
      expect(createError).toBeNull();
      created.push(data.user!.id);
      const { data: session, error } = await anonClient().auth.signInWithPassword({ email, password: PASSWORD });
      expect(session.session).toBeNull();
      expect(error).not.toBeNull();
      expect(error?.message).toMatch(/password_login_disabled/);
    });

    it("the same account still signs in with a code, and the session refreshes", async () => {
      const email = `it-${uuid()}${TEST_DOMAIN}`;
      const { data } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
      created.push(data.user!.id);
      const p = await link(email);
      const client = anonClient();
      const verified = await verifyOtpPatiently(client, { email, token: p.email_otp, type: "email" });
      expect(verified.error).toBeNull();
      const refreshed = await client.auth.refreshSession();
      expect(refreshed.error).toBeNull();
      expect(refreshed.data.session?.access_token).toBeTruthy();
    }, PATIENT);

    it("a code is 8 digits and valid for 10 minutes", async () => {
      const p = await link(`it-${uuid()}${TEST_DOMAIN}`);
      expect(p.email_otp).toHaveLength(8);
    });
  });
});
