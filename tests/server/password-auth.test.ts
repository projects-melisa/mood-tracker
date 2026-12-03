// Email and password sign-in kept in Rasa's own table (D29): register, sign in, change the password.
import { describe, expect, it, vi } from "vitest";
import type { ApiError, PasswordSessionResponse } from "../../shared/api-contract.ts";
import { LOGIN_EMAIL_LIMIT, LOGIN_IP_LIMIT, REGISTER_IP_LIMIT, hashPassword, verifyPassword } from "../../api/index.ts";
import { ENV, setup } from "./helpers.ts";

const code = async (res: Response) => ((await res.json()) as ApiError).error.code;
const PW = "kain tenun biru";
const ip = (n: number | string) => ({ "x-forwarded-for": `203.0.113.${n}, 10.0.0.1` });

async function registered(email = "Sari@Example.com", password = PW) {
  const t = setup();
  const res = await t.call("POST", "/api/auth/register", { body: { email, password }, headers: ip(1) });
  expect(res.status).toBe(201);
  return t;
}

describe("password hashing", () => {
  it("stores scrypt with its cost and a random salt, and verifies only the same password", async () => {
    const a = await hashPassword(PW, 16), b = await hashPassword(PW, 16);
    expect(a).toMatch(/^scrypt\$16\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword(PW, a)).toBe(true);
    expect(await verifyPassword("kain tenun merah", a)).toBe(false);
  });

  it("treats the same text typed differently (Unicode forms) as the same password", async () => {
    const h = await hashPassword("café pagi", 16);
    expect(await verifyPassword("café pagi", h)).toBe(true);
  });

  it.each(["", "bcrypt$x", "scrypt$1048576$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "scrypt$15$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"])(
    "refuses a malformed or too costly stored hash without running it: %s", async (stored) => {
      expect(await verifyPassword(PW, stored)).toBe(false);
    });
});

describe("POST /api/auth/register", () => {
  it("makes the account under a placeholder address, keeps the real one in Rasa's table, and signs in", async () => {
    const t = setup();
    const res = await t.call("POST", "/api/auth/register", { body: { email: "  Sari@Example.com ", password: PW }, headers: ip(1) });
    expect(res.status).toBe(201);
    const body = (await res.json()) as PasswordSessionResponse;
    expect(Object.keys(body).sort()).toEqual(["access_token", "refresh_token"]);
    const [row] = t.db.passwordAccounts;
    expect(row.email).toBe("sari@example.com");
    expect(row.auth_email).toMatch(/^pw-[0-9a-f-]{36}@users\.rasa\.invalid$/);
    expect(row.password_hash).toMatch(/^scrypt\$/);
    expect(row.password_hash).not.toContain(PW);
    expect(t.auth.users.get(row.auth_email)).toEqual({ id: row.user_id, loginEmail: "sari@example.com" });
    expect(body.access_token).toBe(`access-for-${row.auth_email}`);
  });

  it("refuses an address that already has an account, whatever its case, without making another user", async () => {
    const t = await registered();
    const res = await t.call("POST", "/api/auth/register", { body: { email: "SARI@example.com", password: "something else" }, headers: ip(2) });
    expect(res.status).toBe(409);
    expect(await code(res)).toBe("email_taken");
    expect(t.auth.users.size).toBe(1);
  });

  it("removes the new Auth user again when a parallel registration took the address first", async () => {
    const t = setup();
    t.db.rpcs.password_account_create = () => ({ data: "email_taken", error: null });
    const res = await t.call("POST", "/api/auth/register", { body: { email: "a@b.co", password: PW }, headers: ip(1) });
    expect(await code(res)).toBe("email_taken");
    expect(t.auth.users.size).toBe(0);
  });

  it.each([
    ["no body", undefined, "bad_request"],
    ["not an address", { email: "sari", password: PW }, "bad_request"],
    ["Rasa's placeholder domain", { email: "x@users.rasa.invalid", password: PW }, "bad_request"],
    ["seven characters", { email: "a@b.co", password: "1234567" }, "weak_password"],
    ["only spaces", { email: "a@b.co", password: "          " }, "weak_password"],
    ["129 characters", { email: "a@b.co", password: "x".repeat(129) }, "weak_password"],
    ["a number", { email: "a@b.co", password: 12345678 }, "weak_password"],
  ])("refuses %s", async (_name, body, expected) => {
    const t = setup();
    const res = await t.call("POST", "/api/auth/register", { body, headers: ip(1) });
    expect(res.status).toBe(400);
    expect(await code(res)).toBe(expected);
    expect(t.auth.users.size).toBe(0);
  });

  it("counts registrations per network address and stops them after the limit", async () => {
    const t = setup();
    for (let i = 0; i < REGISTER_IP_LIMIT; i++) {
      expect((await t.call("POST", "/api/auth/register", { body: { email: `u${i}@b.co`, password: PW }, headers: ip(7) })).status).toBe(201);
    }
    const res = await t.call("POST", "/api/auth/register", { body: { email: "late@b.co", password: PW }, headers: ip(7) });
    expect(res.status).toBe(429);
    expect((await t.call("POST", "/api/auth/register", { body: { email: "late@b.co", password: PW }, headers: ip(8) })).status).toBe(201);
    // A quarter of an hour later the address may register again.
    t.state.clock = new Date(t.state.clock.getTime() + 15 * 60_000);
    expect((await t.call("POST", "/api/auth/register", { body: { email: "later@b.co", password: PW }, headers: ip(7) })).status).toBe(201);
  });

  it("never stores an email or network address in the throttle, only keyed hashes", async () => {
    const t = setup();
    await t.call("POST", "/api/auth/register", { body: { email: "a@b.co", password: PW }, headers: ip(9) });
    await t.call("POST", "/api/auth/login", { body: { email: "a@b.co", password: "wrong password" }, headers: ip(9) });
    const keys = [...t.db.throttle.keys()];
    expect(keys.length).toBeGreaterThan(1);
    for (const k of keys) {
      expect(k).toMatch(/^[eir]:[A-Za-z0-9_-]{43}$/);
      expect(k).not.toMatch(/203|a@b/);
    }
  });

  it("answers server_misconfigured without the throttle secret, before touching anything", async () => {
    const t = setup({ env: { ...ENV, CRON_SECRET: "" } });
    const res = await t.call("POST", "/api/auth/register", { body: { email: "a@b.co", password: PW }, headers: ip(1) });
    expect(await code(res)).toBe("server_misconfigured");
    expect(t.db.rpcCalls).toEqual([]);
  });

  it("answers internal, and logs no address, when Supabase Auth cannot make the user", async () => {
    const t = setup();
    t.auth.failCreate = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await t.call("POST", "/api/auth/register", { body: { email: "a@b.co", password: PW }, headers: ip(1) });
    expect(await code(res)).toBe("internal");
    expect(t.db.passwordAccounts).toEqual([]);
    expect(JSON.stringify(log.mock.calls)).not.toContain("a@b.co");
  });
});

describe("POST /api/auth/login", () => {
  it("signs in with the address in any case and the right password", async () => {
    const t = await registered();
    const res = await t.call("POST", "/api/auth/login", { body: { email: " SARI@example.COM", password: PW }, headers: ip(2) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as PasswordSessionResponse;
    expect(body.access_token).toBe(`access-for-${t.db.passwordAccounts[0].auth_email}`);
  });

  it("gives the same answer for a wrong password and an unknown address", async () => {
    const t = await registered();
    const wrong = await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: "not the one" }, headers: ip(2) });
    const unknown = await t.call("POST", "/api/auth/login", { body: { email: "nobody@example.com", password: PW }, headers: ip(2) });
    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(await code(res)).toBe("invalid_credentials");
    }
  });

  it(`locks one address after ${LOGIN_EMAIL_LIMIT} wrong passwords for a quarter of an hour, even with the right one`, async () => {
    const t = await registered();
    for (let i = 0; i < LOGIN_EMAIL_LIMIT; i++) {
      expect((await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: `guess ${i}xx` }, headers: ip(i + 10) })).status).toBe(401);
    }
    const locked = await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW }, headers: ip(99) });
    expect(locked.status).toBe(429);
    expect(await code(locked)).toBe("rate_limited");
    t.state.clock = new Date(t.state.clock.getTime() + 15 * 60_000);
    expect((await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW }, headers: ip(99) })).status).toBe(200);
  });

  it("a successful sign-in clears the address's failures", async () => {
    const t = await registered();
    for (let i = 0; i < LOGIN_EMAIL_LIMIT - 1; i++) {
      await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: "wrong one" }, headers: ip(3) });
    }
    expect((await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW }, headers: ip(3) })).status).toBe(200);
    for (let i = 0; i < LOGIN_EMAIL_LIMIT - 1; i++) {
      await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: "wrong one" }, headers: ip(4) });
    }
    expect((await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW }, headers: ip(4) })).status).toBe(200);
  });

  it(`stops one network address after ${LOGIN_IP_LIMIT} failures across many addresses`, async () => {
    const t = await registered();
    for (let i = 0; i < LOGIN_IP_LIMIT; i++) {
      await t.call("POST", "/api/auth/login", { body: { email: `spray${i}@example.com`, password: PW }, headers: ip(5) });
    }
    expect((await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW }, headers: ip(5) })).status).toBe(429);
    expect((await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW }, headers: ip(6) })).status).toBe(200);
  });

  it("does the same password work for an unknown address as for a known one (no shortcut that timing would show)", async () => {
    const t = await registered();
    const spy = vi.fn();
    t.db.rpcs.password_account_get = (a) => { spy(a); return { data: [], error: null }; };
    const res = await t.call("POST", "/api/auth/login", { body: { email: "nobody@example.com", password: PW }, headers: ip(2) });
    expect(await code(res)).toBe("invalid_credentials");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("refuses a body without strings, and a password too long to be one, without a session", async () => {
    const t = await registered();
    expect(await code(await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com" }, headers: ip(2) }))).toBe("bad_request");
    const long = await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW + "x".repeat(200) }, headers: ip(2) });
    expect(await code(long)).toBe("invalid_credentials");
    expect(t.auth.sessions).toHaveLength(1); // the one from registering
  });

  it("answers internal when the session cannot be issued", async () => {
    const t = await registered();
    t.auth.failSession = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await code(await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW }, headers: ip(2) }))).toBe("internal");
  });
});

describe("POST /api/auth/password", () => {
  async function signedIn() {
    const t = await registered();
    const [row] = t.db.passwordAccounts;
    t.db.signIn("tok", { sub: row.user_id });
    return { ...t, row };
  }

  it("replaces the password when the current one is right, and signs out every other device", async () => {
    const t = await signedIn();
    const res = await t.call("POST", "/api/auth/password", { token: "tok", body: { current: PW, next: "benang emas baru" } });
    expect(res.status).toBe(200);
    expect(t.auth.signedOutOthers).toEqual(["tok"]);
    expect((await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: PW }, headers: ip(2) })).status).toBe(401);
    expect((await t.call("POST", "/api/auth/login", { body: { email: "sari@example.com", password: "benang emas baru" }, headers: ip(2) })).status).toBe(200);
  });

  it("refuses a wrong current password and counts it against the address", async () => {
    const t = await signedIn();
    for (let i = 0; i < LOGIN_EMAIL_LIMIT; i++) {
      expect(await code(await t.call("POST", "/api/auth/password", { token: "tok", body: { current: "wrong one", next: "benang emas baru" } }))).toBe("invalid_credentials");
    }
    expect(await code(await t.call("POST", "/api/auth/password", { token: "tok", body: { current: PW, next: "benang emas baru" } }))).toBe("rate_limited");
    expect(t.auth.signedOutOthers).toEqual([]);
  });

  it("refuses a weak new password, a missing token, and an account without a password (Google)", async () => {
    const t = await signedIn();
    expect(await code(await t.call("POST", "/api/auth/password", { token: "tok", body: { current: PW, next: "short" } }))).toBe("weak_password");
    expect(await code(await t.call("POST", "/api/auth/password", { body: { current: PW, next: "benang emas baru" } }))).toBe("unauthorized");
    t.db.signIn("google");
    const res = await t.call("POST", "/api/auth/password", { token: "google", body: { current: PW, next: "benang emas baru" } });
    expect(res.status).toBe(403);
    expect(await code(res)).toBe("forbidden");
  });
});
