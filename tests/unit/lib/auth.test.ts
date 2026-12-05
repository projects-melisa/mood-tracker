import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeServer, createFakeSupabase, trackWindowListeners, type FakeServer, type FakeSupabase } from "./fakes";

const h = vi.hoisted(() => ({ sb: null as unknown, configured: true, disablePush: vi.fn(async () => undefined) }));
vi.mock("../../../src/lib/supabase", () => ({
  getSupabase: () => (h.sb as { client: unknown } | null)?.client ?? null,
  get isServerConfigured() { return h.configured; },
}));
vi.mock("../../../src/lib/push", () => ({ disablePush: h.disablePush }));

type Auth = typeof import("../../../src/lib/auth");
type Db = typeof import("../../../src/lib/db");
type Sync = typeof import("../../../src/lib/sync");
let auth: Auth, db: Db, sync: Sync;
let server: FakeServer;
let sb: FakeSupabase;
let releaseListeners: () => void;

const T = Date.UTC(2026, 10, 20, 3);
const input = (over: Partial<import("../../../src/lib/db").EntryInput> = {}) => ({ ts: T, mood: 4 as const, energy: 2 as const, emotions: [], tags: [], note: "", ...over });
const ME = { id: "user-1", email: "me@example.com" };
const OTHER = { id: "user-2", email: "other@example.com" };
const online = (value: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(value);
const consentRow = (version: number, withdrawn: string | null = null) =>
  ({ id: server.state.consents.length + 1, consent_version: version, notice_version: "2026-12-02", locale: "en", granted_at: "2026-12-02T00:00:00.000Z", withdrawn_at: withdrawn });
const databases = async () => (await indexedDB.databases()).map((d) => d.name);

/** Signs in and waits until the state has been computed. */
async function signedIn(user = ME) {
  sb.signIn(user);
  auth.getAuthState();
  await vi.waitFor(() => expect(auth.getAuthState()).toMatchObject({ status: "signed-in", userId: user.id }));
}

beforeEach(async () => {
  releaseListeners?.();
  releaseListeners = trackWindowListeners();
  // The debounced sync that sign-in requests must not fire in a later test; IndexedDB keeps its real scheduling.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.resetModules();
  h.configured = true;
  h.disablePush.mockClear();
  server = createFakeServer();
  server.seedSettings({ lang: "en", tz: "UTC", reminder_times: ["20:00"], skip_if_logged: true, tags: [], client_updated_at: "2026-01-01T00:00:00.000Z" });
  sb = createFakeSupabase(server);
  h.sb = sb;
  db = await import("../../../src/lib/db");
  await db.wipeLocal();
  sync = await import("../../../src/lib/sync");
  auth = await import("../../../src/lib/auth");
  history.replaceState(null, "", "/");
});
afterEach(() => {
  releaseListeners();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("constants", () => {
  it("CONSENT_VERSION matches private.min_consent_version() and the notice version is the one from t02", () => {
    expect(auth.CONSENT_VERSION).toBe(1);
    expect(auth.NOTICE_VERSION).toBe("2026-12-05");
  });
});

describe("local-only mode (VITE_SUPABASE_* empty)", () => {
  beforeEach(() => { h.sb = null; h.configured = false; });

  it("reports unconfigured, never allows sync, and every flow fails with a code instead of throwing from the network", async () => {
    expect(auth.getAuthState()).toEqual({ status: "unconfigured", userId: null, email: null, consent: "unknown", localDecision: "none", passwordAccount: false });
    expect(auth.syncAllowed()).toBe(false);
    await expect(auth.requestCode("a@b.co")).rejects.toMatchObject({ code: "unconfigured" });
    await expect(auth.verifyCode("a@b.co", "12345678")).rejects.toMatchObject({ code: "unconfigured" });
    await expect(auth.signInWithPassword("a@b.co", "benang biru tua")).rejects.toMatchObject({ code: "unconfigured" });
    await expect(auth.registerWithPassword("a@b.co", "benang biru tua")).rejects.toMatchObject({ code: "unconfigured" });
    await expect(auth.giveConsent({ locale: "en", ageConfirmed: true })).rejects.toMatchObject({ code: "server" });
    expect(await auth.completeLinkSignIn()).toBe("none");
  });

  it("the app keeps working: entries save locally and the sync service makes no request", async () => {
    await db.putLocal(input());
    expect((await sync.syncNow()).state).toBe("disabled");
    expect((await db.listEntries())).toHaveLength(1);
    expect(sb.calls.rest).toEqual([]);
  });

  it("signOut with wipeDevice still clears this device", async () => {
    await db.putLocal(input());
    await auth.signOut({ wipeDevice: true, discardPending: true });
    expect(await db.listEntries()).toEqual([]);
  });
});

describe("state", () => {
  it("starts as loading and becomes signed-out when there is no session", async () => {
    expect(auth.getAuthState().status).toBe("loading");
    await vi.waitFor(() => expect(auth.getAuthState().status).toBe("signed-out"));
    expect(auth.getAuthState()).toEqual({ status: "signed-out", userId: null, email: null, consent: "unknown", localDecision: "none", passwordAccount: false });
    expect(auth.syncAllowed()).toBe(false);
  });

  it("reads an existing session and the consent record", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await signedIn();
    expect(auth.getAuthState()).toEqual({ status: "signed-in", userId: ME.id, email: ME.email, consent: "given", localDecision: "none", passwordAccount: false });
    expect(auth.syncAllowed()).toBe(true);
  });

  // Signing in is required (D30): the app waits for "signed-in", so a returning account must not wait on the network for it.
  it("opens at once for the account that owns this device's data, even when the network never answers (D30)", async () => {
    await db.setMeta("ownerId", ME.id);
    server.state.silent = "deaf";
    sb.signIn(ME);
    auth.getAuthState();
    await vi.waitFor(() => expect(auth.getAuthState()).toMatchObject({ status: "signed-in", userId: ME.id, consent: "unknown", localDecision: "none" }));
    expect(auth.syncAllowed()).toBe(false); // nothing syncs until consent has been read
  });

  it("does not open early for an account that does not own this device's data, so it never sees another account's data (D30)", async () => {
    await db.setMeta("ownerId", OTHER.id);
    server.state.silent = "deaf";
    const reads = () => sb.calls.rest.filter((c) => c === "select:consents").length;
    sb.signIn(ME);
    auth.getAuthState();
    await vi.waitFor(() => expect(reads()).toBe(1)); // past the ownership check, waiting on the network
    expect(auth.getAuthState().status).not.toBe("signed-in");
  });

  it("follows sign-in and sign-out events", async () => {
    await vi.waitFor(() => expect(auth.getAuthState().status).toBe("signed-out"));
    sb.signIn(ME);
    await vi.waitFor(() => expect(auth.getAuthState().status).toBe("signed-in"));
    sb.setUserQuietly(null); sb.emit("SIGNED_OUT");
    await vi.waitFor(() => expect(auth.getAuthState().status).toBe("signed-out"));
  });

  it("useAuth re-renders when the state changes", async () => {
    const { result } = renderHook(() => auth.useAuth());
    await vi.waitFor(() => expect(result.current.status).toBe("signed-out"));
    await act(async () => { sb.signIn(ME); });
    await vi.waitFor(() => expect(result.current.status).toBe("signed-in"));
    expect(result.current.email).toBe(ME.email);
  });

  it.each([
    ["no record", [] as ReturnType<typeof consentRow>[], "none"],
    ["a withdrawn record only", [{ ...{ id: 1, consent_version: 1, notice_version: "x", locale: "en", granted_at: "x" }, withdrawn_at: "2026-12-01T00:00:00Z" }], "none"],
    ["an older consent version (PR-07)", [{ id: 1, consent_version: 0, notice_version: "x", locale: "en", granted_at: "x", withdrawn_at: null }], "outdated"],
    ["the current version", [{ id: 1, consent_version: 1, notice_version: "x", locale: "en", granted_at: "x", withdrawn_at: null }], "given"],
    ["a newer version", [{ id: 1, consent_version: 2, notice_version: "x", locale: "en", granted_at: "x", withdrawn_at: null }], "given"],
  ])("consent from %s is %s", async (_n, rows, expected) => {
    server.state.consents.push(...rows);
    await signedIn();
    expect(auth.getAuthState().consent).toBe(expected);
  });

  it("while offline it uses the consent it saw last time, and is unknown if it never saw one", async () => {
    server.state.consents.push(consentRow(1));
    await signedIn();
    expect(auth.getAuthState().consent).toBe("given");
    vi.resetModules();
    online(false);
    server.state.failure = { status: 0, message: "Failed to fetch" };
    auth = await import("../../../src/lib/auth");
    auth.getAuthState();
    await vi.waitFor(() => expect(auth.getAuthState().status).toBe("signed-in"));
    expect(auth.getAuthState().consent).toBe("given");

    localStorage.clear();
    vi.resetModules();
    auth = await import("../../../src/lib/auth");
    auth.getAuthState();
    await vi.waitFor(() => expect(auth.getAuthState().status).toBe("signed-in"));
    expect(auth.getAuthState().consent).toBe("unknown");
  });

  it("re-reads consent when sync reports it is gone (rasa:consent-check)", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await signedIn();
    expect(auth.syncAllowed()).toBe(true);
    server.state.consents[0].withdrawn_at = "2026-12-03T00:00:00Z";
    dispatchEvent(new Event("rasa:consent-check"));
    await vi.waitFor(() => expect(auth.getAuthState().consent).toBe("none"));
    expect(auth.syncAllowed()).toBe(false);
  });
});

describe("syncAllowed (§7.6)", () => {
  async function setup(consent: "given" | "none" | "outdated", owner: string | null, paused = false) {
    if (consent !== "none") server.state.consents.push(consentRow(consent === "given" ? 1 : 0));
    if (owner) await db.setMeta("ownerId", owner);
    await db.setMeta("paused", paused);
    await signedIn();
  }
  it("is true only for signed-in + consent given + decision none + not paused", async () => {
    await setup("given", ME.id);
    expect(auth.syncAllowed()).toBe(true);
  });
  it.each([
    ["consent none", "none", ME.id, false],
    ["consent outdated", "outdated", ME.id, false],
    ["decision pending (device data waiting)", "given", null, false],
    ["decision foreign", "given", OTHER.id, false],
    ["paused (PR-28)", "given", ME.id, true],
  ] as const)("is false with %s", async (_n, consent, owner, paused) => {
    if (owner === null) await db.putLocal(input());
    await setup(consent, owner, paused);
    expect(auth.syncAllowed()).toBe(false);
  });
  it("follows the pause switch as it changes", async () => {
    await setup("given", ME.id);
    dispatchEvent(new CustomEvent("rasa:sync-paused", { detail: true }));
    expect(auth.syncAllowed()).toBe(false);
    dispatchEvent(new CustomEvent("rasa:sync-paused", { detail: false }));
    expect(auth.syncAllowed()).toBe(true);
  });
});

describe("requestCode", () => {
  it("asks Supabase for a code and a link, creating the user if needed, redirecting to the app origin", async () => {
    await auth.requestCode("  me@example.com ");
    expect(sb.client.auth.signInWithOtp).toHaveBeenCalledWith({ email: "me@example.com", options: { emailRedirectTo: `${location.origin}/`, shouldCreateUser: true } });
  });
  it.each(["", "nope", "a@b", "a b@c.de", "@c.de"])("rejects %j as invalid_email without any request", async (email) => {
    await expect(auth.requestCode(email)).rejects.toMatchObject({ code: "invalid_email" });
    expect(sb.client.auth.signInWithOtp).not.toHaveBeenCalled();
  });
  it("reports offline without a request when the browser is offline", async () => {
    online(false);
    await expect(auth.requestCode("me@example.com")).rejects.toMatchObject({ code: "offline" });
    expect(sb.client.auth.signInWithOtp).not.toHaveBeenCalled();
  });
  it.each([
    ["429", { status: 429 }, "rate_limited"],
    ["over_email_send_rate_limit", { code: "over_email_send_rate_limit", status: 429 }, "rate_limited"],
    ["email_address_invalid", { code: "email_address_invalid", status: 400 }, "invalid_email"],
    ["a network failure", { status: 0, message: "Failed to fetch" }, "offline"],
    ["anything else", { status: 500 }, "unknown"],
  ])("maps %s to %s", async (_n, failure, code) => {
    server.state.failure = failure;
    await expect(auth.requestCode("me@example.com")).rejects.toMatchObject({ code });
  });
  it("the error is an AuthFlowError", async () => {
    await expect(auth.requestCode("x")).rejects.toBeInstanceOf(auth.AuthFlowError);
  });
});

describe("verifyCode", () => {
  it("verifies the 8 digits (otp_length = 8, D19) with type email, and the state is ready when it resolves", async () => {
    await auth.verifyCode("me@example.com", " 1234 5678 ");
    expect(sb.client.auth.verifyOtp).toHaveBeenCalledWith({ email: "me@example.com", token: "12345678", type: "email" });
    expect(auth.getAuthState()).toMatchObject({ status: "signed-in", email: "me@example.com" });
  });
  it.each(["", "123456", "1234567", "123456789", "abcdefgh", "1234 567a"])("rejects %j as invalid_code without a request", async (code) => {
    await expect(auth.verifyCode("me@example.com", code)).rejects.toMatchObject({ code: "invalid_code" });
    expect(sb.client.auth.verifyOtp).not.toHaveBeenCalled();
  });
  it.each([
    ["otp_expired", { code: "otp_expired", status: 403 }, "expired"],
    ["a wrong code", { code: "validation_failed", status: 400 }, "invalid_code"],
    ["429", { status: 429 }, "rate_limited"],
    ["a network failure", { status: 0 }, "offline"],
    ["a server error", { status: 500 }, "unknown"],
  ])("maps %s to %s", async (_n, failure, code) => {
    server.state.failure = failure;
    await expect(auth.verifyCode("me@example.com", "12345678")).rejects.toMatchObject({ code });
    expect(auth.getAuthState().status).not.toBe("signed-in");
  });
});

describe("completeLinkSignIn", () => {
  const open = (qs: string) => history.replaceState(null, "", `/${qs}`);

  it("does nothing when the URL has no sign-in link", async () => {
    open("?checkin=1");
    expect(await auth.completeLinkSignIn()).toBe("none");
    expect(sb.client.auth.verifyOtp).not.toHaveBeenCalled();
    expect(location.search).toBe("?checkin=1");
  });

  it("signs in with the token hash (type email) and removes the token from the URL", async () => {
    open("?auth=link&token_hash=abc123&type=email");
    expect(await auth.completeLinkSignIn()).toBe("signed-in");
    expect(sb.client.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "abc123", type: "email" });
    expect(location.pathname + location.search + location.hash).toBe("/");
    expect(auth.getAuthState().status).toBe("signed-in");
  });

  it("accepts type email_change and reports email-changed", async () => {
    sb.setUserQuietly(ME);
    open("?auth=link&token_hash=zzz&type=email_change");
    expect(await auth.completeLinkSignIn()).toBe("email-changed");
    expect(sb.client.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "zzz", type: "email_change" });
    expect(location.search).toBe("");
  });

  it("removes the token from the URL even when verification fails, and reports error", async () => {
    server.state.failure = { status: 403, code: "otp_expired" };
    open("?auth=link&token_hash=used&type=email");
    expect(await auth.completeLinkSignIn()).toBe("error");
    expect(location.search).toBe("");
  });

  it.each([
    ["an unknown type", "?auth=link&token_hash=abc&type=recovery"],
    ["a missing hash", "?auth=link&type=email"],
    ["an oversized hash", `?auth=link&token_hash=${"a".repeat(300)}&type=email`],
  ])("reports error for %s without calling Supabase, and cleans the URL", async (_n, qs) => {
    open(qs);
    expect(await auth.completeLinkSignIn()).toBe("error");
    expect(sb.client.auth.verifyOtp).not.toHaveBeenCalled();
    expect(location.search).toBe("");
  });

  describe("Supabase default template (session in the fragment)", () => {
    const tokens = (type: string) => `#access_token=at.jwt.sig&expires_in=3600&refresh_token=rt123&token_type=bearer&type=${type}`;

    it.each(["magiclink", "signup"])("signs in with the session from #… (type %s) and removes it from the URL", async (type) => {
      open(tokens(type));
      expect(await auth.completeLinkSignIn()).toBe("signed-in");
      expect(sb.client.auth.setSession).toHaveBeenCalledWith({ access_token: "at.jwt.sig", refresh_token: "rt123" });
      expect(location.pathname + location.search + location.hash).toBe("/");
      expect(auth.getAuthState().status).toBe("signed-in");
    });

    it("reports email-changed for type email_change", async () => {
      sb.setUserQuietly(ME);
      open(tokens("email_change"));
      expect(await auth.completeLinkSignIn()).toBe("email-changed");
      expect(location.hash).toBe("");
    });

    it("reports error for an expired link (#error_code=otp_expired) without calling Supabase, and cleans the URL", async () => {
      open("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
      expect(await auth.completeLinkSignIn()).toBe("error");
      expect(sb.client.auth.setSession).not.toHaveBeenCalled();
      expect(location.hash).toBe("");
    });

    it("reports error when Supabase rejects the session, and still cleans the URL", async () => {
      server.state.failure = { status: 403, code: "bad_jwt" };
      open(tokens("magiclink"));
      expect(await auth.completeLinkSignIn()).toBe("error");
      expect(location.hash).toBe("");
    });

    it.each([
      ["an unknown type", tokens("recovery")],
      ["a missing refresh token", "#access_token=at.jwt.sig&type=magiclink"],
      ["an oversized refresh token", `#access_token=at.jwt.sig&refresh_token=${"r".repeat(600)}&type=magiclink`],
    ])("reports error for %s without calling Supabase, and cleans the URL", async (_n, frag) => {
      open(frag);
      expect(await auth.completeLinkSignIn()).toBe("error");
      expect(sb.client.auth.setSession).not.toHaveBeenCalled();
      expect(location.hash).toBe("");
    });

    it("treats the first email-change step (#message=… only) as nothing to do, and cleans the URL", async () => {
      open("#message=Confirmation+link+accepted.+Please+proceed+to+confirm+link+sent+to+the+other+email");
      expect(await auth.completeLinkSignIn()).toBe("none");
      expect(sb.client.auth.setSession).not.toHaveBeenCalled();
      expect(location.hash).toBe("");
    });

    it("leaves unrelated fragments alone", async () => {
      open("#insights");
      expect(await auth.completeLinkSignIn()).toBe("none");
      expect(location.hash).toBe("#insights");
    });
  });
});

describe("requestEmailChange (PR-26)", () => {
  it("asks Supabase to change the email, with the app as redirect", async () => {
    await signedIn();
    await auth.requestEmailChange(" new@example.com ");
    expect(sb.client.auth.updateUser).toHaveBeenCalledWith({ email: "new@example.com" }, { emailRedirectTo: `${location.origin}/` });
  });
  it("validates the address first", async () => {
    await expect(auth.requestEmailChange("nope")).rejects.toMatchObject({ code: "invalid_email" });
    expect(sb.client.auth.updateUser).not.toHaveBeenCalled();
  });
  it("maps rate limits", async () => {
    server.state.failure = { status: 429 };
    await expect(auth.requestEmailChange("new@example.com")).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("local data decision (§2.6, PR-06)", () => {
  beforeEach(() => { server.state.consents.push(consentRow(1)); });

  it("device data and no owner: decision is pending and nothing is sent until the user answers", async () => {
    await db.putLocal(input());
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("pending");
    expect(await auth.localDataCount()).toBe(1);
    expect((await sync.syncNow()).state).toBe("disabled");
    expect(sb.entriesRequests()).toEqual([]);
  });

  it("no owner and an empty device: the account takes the device without a question", async () => {
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("none");
    expect(await db.getMeta("ownerId")).toBe(ME.id);
  });

  it("no owner, empty device, but consent not given yet: ownership is not claimed", async () => {
    server.state.consents.length = 0;
    await signedIn();
    expect(auth.getAuthState()).toMatchObject({ consent: "none", localDecision: "none", passwordAccount: false });
    expect(await db.getMeta("ownerId")).toBeNull();
  });

  it("Upload: queues every live entry, takes ownership, and syncs", async () => {
    const a = await db.putLocal(input()), b = await db.putLocal(input({ ts: T + 1 }));
    await signedIn();
    expect(await auth.uploadLocalData()).toEqual({ queued: 2 });
    expect(await db.getMeta("ownerId")).toBe(ME.id);
    expect(auth.getAuthState().localDecision).toBe("none");
    await vi.waitFor(() => expect(server.live().map((r) => r.id).sort()).toEqual([a.id, b.id].sort()));
  });

  it("Upload twice is safe (interrupted run): the second finds ownership already set", async () => {
    await db.putLocal(input());
    await signedIn();
    await auth.uploadLocalData();
    expect(await auth.uploadLocalData()).toEqual({ queued: 0 });
    await vi.waitFor(() => expect(server.live()).toHaveLength(1));
  });

  it("Don't upload: wipes the device data, takes ownership, and pulls the account's data", async () => {
    await db.putLocal(input({ note: "device only" }));
    const id = crypto.randomUUID();
    server.edit(id, { note: "from the account" }, Date.now());
    await signedIn();
    await auth.discardLocalData();
    expect(await db.getMeta("ownerId")).toBe(ME.id);
    await vi.waitFor(async () => expect((await db.listEntries()).map((e) => e.note)).toEqual(["from the account"]));
    expect(server.live().map((r) => r.note)).toEqual(["from the account"]);
  });

  it("owner is this user: nothing to decide, sync runs", async () => {
    await db.setMeta("ownerId", ME.id);
    await db.putLocal(input());
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("none");
    expect((await sync.syncNow()).state).toBe("idle");
    expect(server.live()).toHaveLength(1);
  });

  it("owner is another account: foreign, no sync, no merge, and the data is untouched until the user decides", async () => {
    await db.setMeta("ownerId", OTHER.id);
    const mine = await db.putLocal(input({ note: "other account's data" }));
    server.edit(crypto.randomUUID(), { note: "this account's data" }, Date.now());
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("foreign");
    expect((await sync.syncNow()).state).toBe("disabled");
    expect(sb.entriesRequests()).toEqual([]);
    expect((await db.listEntries()).map((e) => e.id)).toEqual([mine.id]);
    await expect(auth.uploadLocalData()).rejects.toBeInstanceOf(auth.AccountError);
    expect(await db.getMeta("ownerId")).toBe(OTHER.id);
  });

  it("foreign: discarding clears the device and adopts the account", async () => {
    await db.setMeta("ownerId", OTHER.id);
    await db.putLocal(input());
    await signedIn();
    await auth.discardLocalData();
    await vi.waitFor(() => expect(auth.getAuthState().localDecision).toBe("none"));
    expect(await db.getMeta("ownerId")).toBe(ME.id);
    expect(await db.listEntries()).toEqual([]);
  });

  it("localDataCount is 0 once the device belongs to an account", async () => {
    await db.setMeta("ownerId", ME.id);
    await db.putLocal(input());
    expect(await auth.localDataCount()).toBe(0);
  });
});

describe("no request to the entries table without active consent (PR-01, PR-03, PR-07)", () => {
  it.each([
    ["consent none (the user chose to keep data on this device)", null],
    ["consent outdated (version raised)", 0],
  ])("%s: the outbox is not sent, however much is waiting", async (_n, version) => {
    if (version !== null) server.state.consents.push(consentRow(version));
    await db.setMeta("ownerId", ME.id);
    for (let i = 0; i < 3; i++) await db.putLocal(input({ ts: T + i }));
    await signedIn();
    expect(auth.syncAllowed()).toBe(false);
    for (let i = 0; i < 2; i++) await sync.syncNow();
    sync.requestSync();
    expect(sb.entriesRequests()).toEqual([]);
    expect(await db.outboxSize()).toBe(3);
    expect(server.rows.size).toBe(0);
  });

  it("not signed in: nothing is sent either", async () => {
    await db.putLocal(input());
    await sync.syncNow();
    expect(sb.calls.rest).toEqual([]);
  });
});

describe("giveConsent", () => {
  beforeEach(async () => { await signedIn(); });

  it("calls give_consent with the versions, the locale, the age statement and the local prefs, and uploads no entry", async () => {
    server.state.settings = null; // a new account has no settings row yet
    await db.putLocal(input());
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id", reminderTimes: ["07:00"], skipIfLogged: false }));
    localStorage.setItem("rasa.prefs.fields", JSON.stringify({ lang: T, reminderTimes: T, skipIfLogged: T }));
    await auth.giveConsent({ locale: "id", ageConfirmed: true });
    const call = sb.calls.rpc.find((c) => c.fn === "give_consent")!;
    expect(call.args).toMatchObject({
      p_consent_version: 1, p_notice_version: "2026-12-05", p_locale: "id", p_age_confirmed: true,
      p_settings: { lang: "id", reminder_times: ["07:00"], skip_if_logged: false, client_updated_at: new Date(T).toISOString() },
    });
    expect((call.args as { p_settings: { tz: string } }).p_settings.tz).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(sb.entriesRequests()).toEqual([]);
    expect(server.rows.size).toBe(0);
    expect(auth.getAuthState().consent).toBe("given");
    expect(await db.getMeta("settingsDirty")).toBe(false);
  });

  it("refuses without the age statement and sends nothing", async () => {
    await expect(auth.giveConsent({ locale: "en", ageConfirmed: false })).rejects.toMatchObject({ code: "age_not_confirmed" });
    expect(sb.calls.rpc.filter((c) => c.fn === "give_consent")).toEqual([]);
    expect(auth.getAuthState().consent).toBe("none");
  });

  it("reports offline without a request", async () => {
    online(false);
    await expect(auth.giveConsent({ locale: "en", ageConfirmed: true })).rejects.toMatchObject({ code: "offline" });
    expect(sb.calls.rpc).toEqual([]);
  });

  it("reports server when the RPC fails, and consent stays none", async () => {
    server.state.failure = { status: 500 };
    await expect(auth.giveConsent({ locale: "en", ageConfirmed: true })).rejects.toMatchObject({ code: "server" });
    expect(auth.getAuthState().consent).toBe("none");
  });

  it("re-consent after a version bump replaces the outdated state (PR-07)", async () => {
    server.state.consents.push(consentRow(0));
    dispatchEvent(new Event("rasa:consent-check"));
    await vi.waitFor(() => expect(auth.getAuthState().consent).toBe("outdated"));
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(auth.getAuthState().consent).toBe("given");
  });
});

describe("forgetServerData stops sync first (appsec F11.8)", () => {
  it("waits for a running sync to end, and that run reads nothing after the withdrawal started", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await db.putLocal(input());
    await signedIn();
    await vi.waitFor(() => expect(sb.calls.rest).toContain("select:entries")); // the first sync after sign-in is done
    await db.putLocal(input({ ts: T + 1 }));
    sb.calls.rest.length = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    server.state.afterPush = () => gate;
    const running = sync.syncNow();
    await vi.waitFor(() => expect(sb.calls.rest).toContain("rpc:sync_entries"));

    const forgetting = auth.forgetServerData();
    await Promise.resolve();
    expect(sb.calls.rest).not.toContain("rpc:forget_my_data"); // still waiting for the run
    release();
    await forgetting;
    await running;
    expect(sb.calls.rest.filter((c) => c === "select:entries")).toEqual([]);
    expect(sb.calls.rest.indexOf("rpc:sync_entries")).toBeLessThan(sb.calls.rest.indexOf("rpc:forget_my_data"));
  });

  it("no new sync starts while the withdrawal is under way", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await signedIn();
    await vi.waitFor(() => expect(sb.calls.rest).toContain("select:entries"));
    sb.calls.rest.length = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const real = sb.client.rpc.getMockImplementation()!;
    let reached = false;
    sb.client.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => { if (fn === "forget_my_data") { reached = true; await gate; } return real(fn, args); });
    const forgetting = auth.forgetServerData();
    await vi.waitFor(() => expect(reached).toBe(true));
    expect((await sync.syncNow()).state).toBe("disabled");
    expect(sb.calls.rest.filter((c) => c === "select:entries" || c === "rpc:sync_entries")).toEqual([]);
    release();
    await forgetting;
  });

  it("a failed withdrawal lets sync run again", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await signedIn();
    await vi.waitFor(() => expect(sb.calls.rest).toContain("select:entries"));
    const real = sb.client.rpc.getMockImplementation()!;
    sb.client.rpc.mockImplementationOnce(async () => ({ data: null, error: { message: "boom", code: "XX000" }, status: 500 }));
    await expect(auth.forgetServerData()).rejects.toMatchObject({ code: "server" });
    sb.client.rpc.mockImplementation(real);
    expect((await sync.syncNow()).state).toBe("idle");
  });
});

describe("forgetServerData (§6.3, PR-05)", () => {
  it("withdraws consent on the server, keeps this device's reminders (D26) and its data", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    const e = await db.putLocal(input());
    await signedIn();
    await auth.forgetServerData();
    expect(sb.calls.rpc.map((c) => c.fn)).toContain("forget_my_data");
    expect(h.disablePush).not.toHaveBeenCalled();
    expect(auth.getAuthState().consent).toBe("none");
    expect(auth.syncAllowed()).toBe(false);
    expect((await db.listEntries()).map((x) => x.id)).toEqual([e.id]);
    // The entries are the device's own again (D21): no owner, no cursor, nothing confirmed by a server that no longer has it.
    expect(await db.getMeta("ownerId")).toBeNull();
    expect(await db.getMeta("pullCursor")).toBeNull();
    expect(await db.getMeta("lastFullPullAt")).toBeNull();
    expect(await db.getMeta("grantId")).toBeNull();
  });
  it("needs the network and reports server errors", async () => {
    await signedIn();
    online(false);
    await expect(auth.forgetServerData()).rejects.toMatchObject({ code: "offline" });
    online(true);
    server.state.failure = { status: 500 };
    await expect(auth.forgetServerData()).rejects.toMatchObject({ code: "server" });
    expect(h.disablePush).not.toHaveBeenCalled();
  });
});

describe("signOut (§2.7, PR-24)", () => {
  beforeEach(async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
  });

  it("syncs first when online, then signs out locally and keeps the device data when wipeDevice is false", async () => {
    const e = await db.putLocal(input());
    await signedIn();
    await auth.signOut({ wipeDevice: false, discardPending: false });
    expect(server.live().map((r) => r.id)).toEqual([e.id]);
    expect(sb.client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(h.disablePush).not.toHaveBeenCalled(); // reminders belong to the device (D26)
    expect((await db.listEntries()).map((x) => x.id)).toEqual([e.id]);
    expect(await db.getMeta("ownerId")).toBe(ME.id);
    expect(auth.getAuthState().status).toBe("signed-out");
  });

  it("with wipeDevice wipes the database, keeps only lang and theme, and forgets the consent cache", async () => {
    await db.putLocal(input());
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id", theme: "dark", reminderTimes: ["06:00"], skipIfLogged: false, tags: [{ id: "x", label: "X", icon: "i", group: "g" }] }));
    localStorage.setItem("rasa.prefs.updatedAt", String(Date.now() + 1000));
    await signedIn();
    await auth.signOut({ wipeDevice: true, discardPending: false });
    expect(await db.listEntries()).toEqual([]);
    const prefs = JSON.parse(localStorage.getItem("rasa.prefs")!);
    expect(prefs).toMatchObject({ lang: "id", theme: "dark", reminderTimes: ["20:00"], skipIfLogged: true });
    expect(prefs.tags.some((t: { id: string }) => t.id === "x")).toBe(false);
    expect(localStorage.getItem("rasa.prefs.updatedAt")).toBeNull();
    expect(localStorage.getItem("rasa.consent")).toBeNull();
    expect(h.disablePush).toHaveBeenCalledTimes(1); // a cleared device stops its reminders too
  });

  it("with wipeDevice and unsent changes throws pending_changes and changes nothing", async () => {
    await signedIn();
    await sync.syncNow(); // the first sync after sign-in is done, so what is written next is unsent
    await db.putLocal(input());
    online(false);
    await expect(auth.signOut({ wipeDevice: true, discardPending: false })).rejects.toMatchObject({ code: "pending_changes" });
    expect(sb.client.auth.signOut).not.toHaveBeenCalled();
    expect(h.disablePush).not.toHaveBeenCalled();
    expect(await db.listEntries()).toHaveLength(1);
    expect(auth.getAuthState().status).toBe("signed-in");
  });

  it("discardPending lets the wipe go ahead with unsent changes", async () => {
    await signedIn();
    await sync.syncNow();
    await db.putLocal(input());
    online(false);
    await auth.signOut({ wipeDevice: true, discardPending: true });
    expect(await db.listEntries()).toEqual([]);
    expect(sb.client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("local mode (consent none): every entry counts as pending, so a wipe needs the user's say", async () => {
    server.state.consents.length = 0;
    await db.wipeLocal();
    await db.putLocal(input()); await db.putLocal(input({ ts: T + 1 }));
    await signedIn();
    expect(auth.getAuthState().consent).toBe("none");
    await expect(auth.signOut({ wipeDevice: true, discardPending: false })).rejects.toMatchObject({ code: "pending_changes" });
    expect(await db.outboxSize()).toBe(2);
  });

  it("an offline sign-out without wipe still works", async () => {
    await db.putLocal(input());
    await signedIn();
    online(false);
    await auth.signOut({ wipeDevice: false, discardPending: false });
    expect(auth.getAuthState().status).toBe("signed-out");
  });

  it("does not wipe the device when the local sign-out itself fails", async () => {
    await db.putLocal(input());
    await signedIn();
    sb.client.auth.signOut.mockRejectedValueOnce(new Error("boom"));
    await expect(auth.signOut({ wipeDevice: true, discardPending: true })).rejects.toMatchObject({ code: "server" });
    expect(await db.listEntries()).toHaveLength(1);
  });

  it("the next login by another account takes the foreign path", async () => {
    await db.putLocal(input());
    await signedIn();
    await auth.signOut({ wipeDevice: false, discardPending: false });
    await signedIn(OTHER);
    expect(auth.getAuthState().localDecision).toBe("foreign");
  });
});

describe("email and password (D29)", () => {
  const fetchMock = vi.fn();
  const PW_USER = { id: "user-pw", email: "pw-0b7d3c3e-8f3a-4c55-9a51-2f0c4b8e7a10@users.rasa.invalid", user_metadata: { login_email: "sari@example.com" } };
  const tokens = { access_token: "at.pw.sig", refresh_token: "rt-pw" };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    sb.client.auth.setSession.mockImplementation(async () => {
      sb.signIn(PW_USER);
      return { data: { session: { access_token: "jwt-user-pw", user: PW_USER }, user: PW_USER }, error: null } as never;
    });
  });

  it.each([
    ["signInWithPassword", "/api/auth/login"],
    ["registerWithPassword", "/api/auth/register"],
  ] as const)("%s posts to %s, stores the session it gets, and shows the address the person signs in with", async (fnName, path) => {
    fetchMock.mockResolvedValue(json(fnName === "registerWithPassword" ? 201 : 200, tokens));
    await auth[fnName](" sari@example.com ", "benang biru tua");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(path);
    expect(JSON.parse(init.body)).toEqual({ email: "sari@example.com", password: "benang biru tua" });
    expect(sb.client.auth.setSession).toHaveBeenCalledWith(tokens);
    expect(auth.getAuthState()).toMatchObject({ status: "signed-in", userId: "user-pw", email: "sari@example.com", passwordAccount: true });
  });

  it("a Google or email-code account is not a password account and keeps its own address", async () => {
    await signedIn();
    expect(auth.getAuthState()).toMatchObject({ email: ME.email, passwordAccount: false });
  });

  it.each([
    ["invalid_credentials", 401, "invalid_credentials"],
    ["email_taken", 409, "email_taken"],
    ["weak_password", 400, "weak_password"],
    ["rate_limited", 429, "rate_limited"],
    ["bad_request", 400, "invalid_email"],
    ["internal", 500, "unknown"],
  ])("maps the API's %s to a code, and stores no session", async (apiCode, status, expected) => {
    fetchMock.mockResolvedValue(json(status, { error: { code: apiCode } }));
    await expect(auth.signInWithPassword("sari@example.com", "benang biru tua")).rejects.toMatchObject({ code: expected });
    expect(sb.client.auth.setSession).not.toHaveBeenCalled();
  });

  it("checks the address, and a new password's length, before asking the server", async () => {
    await expect(auth.signInWithPassword("sari", "benang biru tua")).rejects.toMatchObject({ code: "invalid_email" });
    await expect(auth.registerWithPassword("sari@example.com", "pendek")).rejects.toMatchObject({ code: "weak_password" });
    await expect(auth.registerWithPassword("sari@example.com", "         ")).rejects.toMatchObject({ code: "weak_password" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offline, or a request that never arrives, is offline", async () => {
    online(false);
    await expect(auth.signInWithPassword("sari@example.com", "benang biru tua")).rejects.toMatchObject({ code: "offline" });
    online(true);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(auth.signInWithPassword("sari@example.com", "benang biru tua")).rejects.toMatchObject({ code: "offline" });
  });

  it("changePassword sends the current and new password with the session's token; a wrong current one is wrong_password", async () => {
    await signedIn();
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }));
    await auth.changePassword("benang lama", "benang baru sekali");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/auth/password");
    expect(init.headers).toMatchObject({ Authorization: "Bearer jwt-user-1" });
    expect(JSON.parse(init.body)).toEqual({ current: "benang lama", next: "benang baru sekali" });
    fetchMock.mockResolvedValueOnce(json(401, { error: { code: "invalid_credentials" } }));
    await expect(auth.changePassword("salah", "benang baru sekali")).rejects.toMatchObject({ code: "wrong_password" });
    await expect(auth.changePassword("benang lama", "pendek")).rejects.toMatchObject({ code: "weak_password" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("deleteAccount (§6.1, PR-24, PR-27)", () => {
  const fetchMock = vi.fn();
  beforeEach(async () => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await db.putLocal(input());
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id" }));
    localStorage.setItem("rasa.auth", "token");
    localStorage.setItem("rasa.anything", "x");
    localStorage.setItem("unrelated", "keep me");
    await signedIn();
  });

  it("a paused sync is no longer reported as paused once the account is gone", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await signedIn();
    await sync.setSyncPaused(true);
    expect(sync.useSyncStatus).toBeDefined();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    await auth.deleteAccount();
    const { renderHook } = await import("@testing-library/react");
    expect(renderHook(() => sync.useSyncStatus()).result.current.paused).toBe(false);
  });

  it("posts to the API with the JWT, then signs out, deletes the database, and removes every rasa.* key", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await auth.deleteAccount();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/account/delete");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({ confirm: "DELETE" });
    expect(h.disablePush).toHaveBeenCalledTimes(1);
    expect(sb.client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(await databases()).not.toContain("rasa");
    const left = Object.keys(localStorage);
    expect(left.filter((k) => k.startsWith("rasa."))).toEqual([]);
    expect(localStorage.getItem("unrelated")).toBe("keep me");
    expect(auth.getAuthState().status).toBe("signed-out");
  });

  it("needs the network: offline throws offline and touches nothing", async () => {
    online(false);
    await expect(auth.deleteAccount()).rejects.toMatchObject({ code: "offline" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(h.disablePush).not.toHaveBeenCalled();
    expect(await db.listEntries()).toHaveLength(1);
  });

  it.each([
    ["delete_incomplete", 500, { error: { code: "delete_incomplete" } }, "delete_incomplete"],
    ["unauthorized", 401, { error: { code: "unauthorized" } }, "server"],
    ["a body that is not JSON", 502, null, "server"],
  ])("%s: throws %s and keeps the data so the user can retry", async (_n, status, body, code) => {
    fetchMock.mockResolvedValue(new Response(body ? JSON.stringify(body) : "<html>", { status }));
    await expect(auth.deleteAccount()).rejects.toMatchObject({ code });
    expect(sb.client.auth.signOut).not.toHaveBeenCalled();
    expect(await db.listEntries()).toHaveLength(1);
    expect(localStorage.getItem("rasa.auth")).toBe("token");
  });

  it("a network failure during the request is offline, and nothing is wiped", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(auth.deleteAccount()).rejects.toMatchObject({ code: "offline" });
    expect(await db.listEntries()).toHaveLength(1);
  });
});

// ---- round 1 review: data that only exists on this device, prefs that belong to an account, pause, first sync ----

const PRIVATE_TAG = { id: "private-therapy", label: "Private therapy", icon: "", group: "health" };
const prefsJson = () => JSON.parse(localStorage.getItem("rasa.prefs") ?? "{}") as { lang?: string; theme?: string; tags?: { id: string }[] };

/** A database exactly as the v1 app left it: entries only, no outbox, no meta. */
async function seedV1(count = 2) {
  const { openDB } = await import("idb");
  const v1 = await openDB("rasa", 1, { upgrade(d) { d.createObjectStore("entries", { keyPath: "id" }).createIndex("ts", "ts"); } });
  for (let i = 0; i < count; i++) await v1.put("entries", { id: crypto.randomUUID(), ts: T + i * 60_000, mood: 3, emotions: [], tags: [] });
  v1.close();
}

describe("signOut: what counts as unsent (§2.7, PR-24)", () => {
  it("v1 data, consent none: every entry is unsent although the outbox is empty", async () => {
    await seedV1();
    await signedIn();
    expect(await db.outboxSize()).toBe(0);
    await expect(auth.signOut({ wipeDevice: true, discardPending: false })).rejects.toMatchObject({ code: "pending_changes" });
    expect(await db.listEntries()).toHaveLength(2);
    expect(sb.client.auth.signOut).not.toHaveBeenCalled();
  });

  it("v1 data, consent given but the upload question unanswered (localDecision pending)", async () => {
    await seedV1();
    server.state.consents.push(consentRow(1));
    await signedIn();
    expect(auth.getAuthState()).toMatchObject({ consent: "given", localDecision: "pending" });
    await expect(auth.signOut({ wipeDevice: true, discardPending: false })).rejects.toMatchObject({ code: "pending_changes" });
    expect(await db.listEntries()).toHaveLength(2);
  });

  it("another account's data on this device (foreign), even with an empty outbox", async () => {
    await seedV1();
    await db.listEntries(); // opens and upgrades
    await db.setMeta("ownerId", "someone-else");
    server.state.consents.push(consentRow(1));
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("foreign");
    await expect(auth.signOut({ wipeDevice: true, discardPending: false })).rejects.toMatchObject({ code: "pending_changes" });
    expect(await db.listEntries()).toHaveLength(2);
  });

  it("after consent is withdrawn the server copy is gone, so all local entries count again", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await db.putLocal(input());
    await signedIn();
    await sync.syncNow(); // uploaded: the outbox is empty and the server has the entry
    expect(await db.outboxSize()).toBe(0);
    expect(server.live()).toHaveLength(1);
    await auth.forgetServerData();
    expect(auth.getAuthState().consent).toBe("none");
    await expect(auth.signOut({ wipeDevice: true, discardPending: false })).rejects.toMatchObject({ code: "pending_changes" });
  });

  it("an account's own synced data with an empty outbox wipes without a question", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await db.putLocal(input());
    await signedIn();
    await sync.syncNow(); // the server now holds it and the queue is empty
    await expect(auth.signOut({ wipeDevice: true, discardPending: false })).resolves.toBeUndefined();
    expect(await databases()).not.toContain("rasa");
  });

  it("discardPending lets a device-only wipe go ahead", async () => {
    await seedV1();
    await signedIn();
    await expect(auth.signOut({ wipeDevice: true, discardPending: true })).resolves.toBeUndefined();
  });
});

describe("synced settings belong to an account (PR-01)", () => {
  async function accountAOnDevice() {
    await seedV1(0);
    await db.listEntries();
    await db.setMeta("ownerId", "user-a");
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id", theme: "dark", tags: [PRIVATE_TAG], reminderTimes: ["06:30"], skipIfLogged: false }));
    localStorage.setItem("rasa.prefs.updatedAt", "123");
  }

  it("a foreign device: the previous account's tags and times are cleared at sign-in, language and theme stay", async () => {
    await accountAOnDevice();
    server.state.consents.push(consentRow(1));
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("foreign");
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(false);
    expect(prefsJson()).toMatchObject({ lang: "id", theme: "dark", reminderTimes: ["20:00"], skipIfLogged: true });
    expect(localStorage.getItem("rasa.prefs.updatedAt")).toBeNull();
  });

  it("consent by the new account on a foreign device sends no tag of the old one", async () => {
    await accountAOnDevice();
    await signedIn();
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(JSON.stringify(sb.calls.rpc.filter((c) => c.fn === "give_consent"))).not.toContain("Private therapy");
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(false);
  });

  it("settings stamped for another account are cleared even when the data is gone (owner key mismatch)", async () => {
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [PRIVATE_TAG] }));
    localStorage.setItem("rasa.prefs.owner", "user-a");
    await signedIn();
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(false);
    expect(localStorage.getItem("rasa.prefs.owner")).toBeNull();
  });

  it("the same account signing back in keeps its settings", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [PRIVATE_TAG] }));
    localStorage.setItem("rasa.prefs.owner", ME.id);
    localStorage.setItem("rasa.prefs.updatedAt", String(Date.now() + 60_000)); // newer than the server's copy: it is not replaced
    await signedIn();
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(true);
  });

  it("device settings made before any account are the device's own: consent uploads them and binds them to the account", async () => {
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [PRIVATE_TAG] }));
    await signedIn();
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(true);
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(JSON.stringify(sb.calls.rpc.filter((c) => c.fn === "give_consent"))).toContain("Private therapy");
    expect(localStorage.getItem("rasa.prefs.owner")).toBe(ME.id);
  });

  it("signing out with a wipe removes the binding along with the settings", async () => {
    server.state.consents.push(consentRow(1));
    await signedIn();
    expect(localStorage.getItem("rasa.prefs.owner")).toBe(ME.id);
    await auth.signOut({ wipeDevice: true, discardPending: true });
    expect(localStorage.getItem("rasa.prefs.owner")).toBeNull();
  });

  it("signing out without a wipe keeps the binding, so the next account cannot read them", async () => {
    server.state.consents.push(consentRow(1));
    await signedIn();
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [PRIVATE_TAG] }));
    await auth.signOut({ wipeDevice: false, discardPending: false });
    expect(localStorage.getItem("rasa.prefs.owner")).toBe(ME.id);
    sb.signIn(OTHER);
    await vi.waitFor(() => expect(auth.getAuthState()).toMatchObject({ status: "signed-in", userId: OTHER.id }));
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(false);
  });
});

describe("device settings while the device-data question is open (review N2, PR-01)", () => {
  const consentSent = () => JSON.stringify(sb.calls.rpc.filter((c) => c.fn === "give_consent"));
  async function pendingDeviceWithTag() {
    server.state.settings = null; // a new account has no settings row yet
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id", theme: "dark", tags: [PRIVATE_TAG], reminderTimes: ["06:30"] }));
    await db.putLocal(input({ note: "someone's check-in" }));
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("pending");
  }

  it("consent while the question is open sends the default tags and times, and keeps the device's language", async () => {
    await pendingDeviceWithTag();
    await auth.giveConsent({ locale: "id", ageConfirmed: true });
    const sent = sb.calls.rpc.find((c) => c.fn === "give_consent")!.args as { p_settings: { lang: string; tags: { id: string }[]; reminder_times: string[] } };
    expect(consentSent()).not.toContain("Private therapy");
    expect(sent.p_settings.reminder_times).toEqual(["20:00"]);
    expect(sent.p_settings.lang).toBe("id");
    expect(sent.p_settings.tags.length).toBeGreaterThan(0);
  });

  it("the device's own tags stay on the device while the question is open", async () => {
    await pendingDeviceWithTag();
    await auth.giveConsent({ locale: "id", ageConfirmed: true });
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(true);
    expect(auth.getAuthState().localDecision).toBe("pending");
  });

  it("discarding the device data discards the device's tags and times too; language and theme stay", async () => {
    await pendingDeviceWithTag();
    await auth.giveConsent({ locale: "id", ageConfirmed: true });
    await auth.discardLocalData();
    expect(await db.listEntries()).toEqual([]);
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(false);
    expect(prefsJson()).toMatchObject({ lang: "id", theme: "dark", reminderTimes: ["20:00"] });
    expect(localStorage.getItem("rasa.prefs.owner")).toBe(ME.id);
  });

  it("uploading carries the device's tags and times to the account", async () => {
    await pendingDeviceWithTag();
    await auth.giveConsent({ locale: "id", ageConfirmed: true });
    await auth.uploadLocalData();
    await vi.waitFor(() => expect(JSON.stringify(server.state.settings)).toContain("Private therapy"));
    expect(server.state.settings!.reminder_times).toEqual(["06:30"]);
    expect(prefsJson().tags?.some((t) => t.id === PRIVATE_TAG.id)).toBe(true);
    expect(localStorage.getItem("rasa.prefs.owner")).toBe(ME.id);
  });

  it("an empty device with tags and no question to ask: consent carries the tags (they are the account holder's own device settings)", async () => {
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [PRIVATE_TAG] }));
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("none");
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(consentSent()).toContain("Private therapy");
  });
});

describe("uploading the device's data to an account that already has settings (review G1)", () => {
  const SERVER_TAG = { id: "server-tag", label: "Server tag", icon: "", group: "health" };
  const seedAccount = (over: { at?: string; times?: string[] } = {}) => {
    server.seedSettings({ lang: "en", tz: "UTC", reminder_times: over.times ?? ["21:00"], skip_if_logged: true, tags: [SERVER_TAG], client_updated_at: over.at ?? "2026-11-01T00:00:00.000Z" });
    server.state.consents.push(consentRow(1));
  };
  const serverTagIds = () => server.state.settings!.tags.map((t) => t.id);
  const localPrefs = () => JSON.parse(localStorage.getItem("rasa.prefs") ?? "{}") as { tags?: { id: string }[]; reminderTimes?: string[] };
  async function upload() {
    await db.putLocal(input({ note: "made on this device before signing in" }));
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("pending");
    await auth.uploadLocalData();
    await sync.syncNow();
  }

  it("a device that never changed its settings leaves the account's settings alone, and takes them (P10)", async () => {
    seedAccount();
    await upload();
    expect(serverTagIds()).toEqual(["server-tag"]);
    expect(server.state.settings!.reminder_times).toEqual(["21:00"]);
    expect(localPrefs().tags?.map((t) => t.id)).toEqual(["server-tag"]);
    expect(localPrefs().reminderTimes).toEqual(["21:00"]);
  });

  it("a tag made on the device is added to the account's tags, never replacing them", async () => {
    seedAccount();
    const mine = { id: "my-tag", label: "Mine", icon: "", group: "health" };
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [mine], reminderTimes: ["06:30"] }));
    localStorage.setItem("rasa.prefs.fields", JSON.stringify({ tags: Date.parse("2026-12-01T00:00:00.000Z"), reminderTimes: Date.parse("2026-12-01T00:00:00.000Z") }));
    await upload();
    expect(serverTagIds().sort()).toEqual(["my-tag", "server-tag"]);
    expect(localPrefs().tags?.map((t) => t.id).sort()).toEqual(["my-tag", "server-tag"]);
    expect(server.state.settings!.reminder_times).toEqual(["06:30"]); // the device changed them later than the account did
  });

  it("times the account changed after the device did stay as the account has them, and the device's tag still arrives", async () => {
    seedAccount({ at: "2026-11-01T00:00:00.000Z", times: ["21:00"] });
    const mine = { id: "my-tag", label: "Mine", icon: "", group: "health" };
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [mine], reminderTimes: ["06:30"] }));
    localStorage.setItem("rasa.prefs.fields", JSON.stringify({ tags: Date.parse("2026-10-15T00:00:00.000Z"), reminderTimes: Date.parse("2026-10-15T00:00:00.000Z") }));
    await upload();
    expect(server.state.settings!.reminder_times).toEqual(["21:00"]);
    expect(serverTagIds().sort()).toEqual(["my-tag", "server-tag"]);
    expect(localPrefs().reminderTimes).toEqual(["21:00"]);
  });

  it("a new account made in this flow gets the device's tags and times even when the device settings are older than the consent", async () => {
    server.state.settings = null; // a new account has no settings row yet
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [PRIVATE_TAG], reminderTimes: ["06:30"] }));
    localStorage.setItem("rasa.prefs.fields", JSON.stringify({ tags: Date.parse("2026-01-05T00:00:00.000Z"), reminderTimes: Date.parse("2026-01-05T00:00:00.000Z") }));
    await db.putLocal(input({ note: "someone's check-in" }));
    await signedIn();
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(server.state.settings!.client_updated_at).toBe("1970-01-01T00:00:00.000Z"); // the defaults sent at consent are older than any device change
    await auth.uploadLocalData();
    await sync.syncNow();
    expect(serverTagIds()).toEqual([PRIVATE_TAG.id]);
    expect(server.state.settings!.reminder_times).toEqual(["06:30"]);
  });
});

describe("settings are merged field by field (review G2, D21)", () => {
  const SERVER_TAG = { id: "server-tag", label: "Server tag", icon: "", group: "health" };
  const MINE = { id: "my-tag", label: "Mine", icon: "", group: "health" };
  const T_SERVER = "2026-11-01T00:00:00.000Z";
  const seed = (over: Partial<{ lang: "en" | "id"; times: string[]; skip: boolean; tags: unknown[] }> = {}) => {
    server.seedSettings({ lang: over.lang ?? "en", tz: "UTC", reminder_times: over.times ?? ["21:00"], skip_if_logged: over.skip ?? false, tags: (over.tags ?? [SERVER_TAG]) as never, client_updated_at: T_SERVER });
    server.state.consents.push(consentRow(1));
  };
  const settings = () => server.state.settings!;
  const tagIds = () => settings().tags.map((t) => t.id);
  async function upload() {
    await db.putLocal(input({ note: "made on this device before signing in" }));
    await signedIn();
    expect(auth.getAuthState().localDecision).toBe("pending");
    await auth.uploadLocalData();
    await sync.syncNow();
  }
  const prefsModule = () => import("../../../src/lib/prefs");

  it("a device that only changed the language leaves the account's times, skip and tags alone (P11)", async () => {
    seed({ lang: "id" });
    (await prefsModule()).setPrefs({ lang: "en" });
    await upload();
    expect(settings().lang).toBe("en");
    expect(settings().reminder_times).toEqual(["21:00"]);
    expect(settings().skip_if_logged).toBe(false);
    expect(tagIds()).toEqual(["server-tag"]);
  });

  it("a language chosen on the device before the account's last change does not win", async () => {
    seed({ lang: "en" });
    localStorage.setItem("rasa.prefs", JSON.stringify({ lang: "id" }));
    localStorage.setItem("rasa.prefs.fields", JSON.stringify({ lang: Date.parse("2026-10-01T00:00:00.000Z") }));
    await upload();
    expect(settings().lang).toBe("en");
  });

  it("a device that only added a tag adds just that tag, no times or skip, no default tags (P12)", async () => {
    seed();
    const { setPrefs, getPrefs } = await prefsModule();
    setPrefs({ tags: [...getPrefs().tags, MINE] });
    await upload();
    expect(tagIds().sort()).toEqual(["my-tag", "server-tag"]);
    expect(settings().reminder_times).toEqual(["21:00"]);
    expect(settings().skip_if_logged).toBe(false);
  });

  it("a default tag the account removed does not come back", async () => {
    seed({ tags: [SERVER_TAG] });
    (await prefsModule()).setPrefs({ lang: "id" }); // the device still lists every default tag, but never chose them
    await upload();
    expect(tagIds()).toEqual(["server-tag"]);
    const { getPrefs } = await prefsModule();
    expect(getPrefs().tags.map((t) => t.id)).toEqual(["server-tag"]);
  });

  it("a default tag whose label the person changed on the device is carried to the account", async () => {
    seed({ tags: [SERVER_TAG] });
    const { setPrefs, getPrefs } = await prefsModule();
    setPrefs({ tags: getPrefs().tags.map((t) => (t.id === "exercise" ? { ...t, label: "gym" } : t)) });
    await upload();
    expect(settings().tags.find((t) => t.id === "exercise")?.label).toBe("gym");
    expect(tagIds()).not.toContain("sleep-good");
  });

  it("when the account is full, its tags come first and the device's surplus tags are left out", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ id: `s${i}`, label: `S${i}`, icon: "", group: "health" }));
    seed({ tags: full });
    const { setPrefs, getPrefs } = await prefsModule();
    setPrefs({ tags: [...getPrefs().tags, MINE] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await upload();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[rasa\] 1 tag\(s\) from this device did not fit/)); // development builds say how many were left out
    expect(settings().tags).toHaveLength(100);
    expect(tagIds()).toEqual(full.map((t) => t.id));
  });

  it("a device with settings made before per-field stamps adds its custom tag but cannot beat the account's times", async () => {
    seed();
    localStorage.setItem("rasa.prefs", JSON.stringify({ tags: [MINE], reminderTimes: ["06:30"] }));
    localStorage.setItem("rasa.prefs.updatedAt", String(Date.now()));
    await upload();
    expect(tagIds().sort()).toEqual(["my-tag", "server-tag"]);
    expect(settings().reminder_times).toEqual(["21:00"]);
  });
});

describe("consent that does not touch the account's settings (review N-fake, P4c)", () => {
  it("giving consent again while the question is open leaves an existing settings row alone", async () => {
    server.seedSettings({ lang: "en", tz: "UTC", reminder_times: ["21:00"], skip_if_logged: false, tags: [], client_updated_at: "2026-11-01T00:00:00.000Z" });
    await db.putLocal(input({ note: "someone's check-in" }));
    await signedIn();
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(server.state.settings!.reminder_times).toEqual(["21:00"]);
    expect(server.state.settings!.skip_if_logged).toBe(false);
  });

  it("giving consent again after a version bump with unchanged device settings does not replace the account's settings", async () => {
    server.seedSettings({ lang: "en", tz: "UTC", reminder_times: ["21:00"], skip_if_logged: false, tags: [], client_updated_at: "2026-11-01T00:00:00.000Z" });
    server.state.consents.push(consentRow(0)); // an older consent version is active
    await db.setMeta("ownerId", ME.id);
    await signedIn();
    expect(auth.getAuthState().consent).toBe("outdated");
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(server.state.settings!.reminder_times).toEqual(["21:00"]);
    expect(server.state.settings!.skip_if_logged).toBe(false);
    expect(server.state.settings!.client_updated_at).toBe("2026-11-01T00:00:00.000Z");
  });

  it("giving consent again for an account that has settings merges: the field the device chose goes up, the account's others stay", async () => {
    server.seedSettings({ lang: "id", tz: "UTC", reminder_times: ["21:00"], skip_if_logged: false, tags: [{ id: "server-tag", label: "Server tag", icon: "", group: "health" }], client_updated_at: "2026-11-01T00:00:00.000Z" });
    server.state.consents.push(consentRow(0));
    await db.setMeta("ownerId", ME.id);
    (await import("../../../src/lib/prefs")).setPrefs({ lang: "en" });
    await signedIn();
    expect(auth.getAuthState().consent).toBe("outdated");
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    const row = server.state.settings!;
    expect(row.lang).toBe("en");
    expect(row.reminder_times).toEqual(["21:00"]);
    expect(row.skip_if_logged).toBe(false);
    expect(row.tags.map((t) => t.id)).toEqual(["server-tag"]);
    const prefs = JSON.parse(localStorage.getItem("rasa.prefs") ?? "{}") as { lang?: string; reminderTimes?: string[] };
    expect(prefs).toMatchObject({ lang: "en", reminderTimes: ["21:00"] });
  });

  it("a device that changed its settings sends them with their own stamp", async () => {
    server.state.settings = null;
    (await import("../../../src/lib/prefs")).setPrefs({ reminderTimes: ["07:15"] });
    await signedIn();
    await auth.giveConsent({ locale: "en", ageConfirmed: true });
    expect(server.state.settings!.reminder_times).toEqual(["07:15"]);
    expect(Date.parse(server.state.settings!.client_updated_at)).toBeGreaterThan(Date.parse("2026-12-01"));
  });
});

describe("pause survives wiping the device (PR-28)", () => {
  it("discardLocalData, signOut with a wipe", async () => {
    server.state.consents.push(consentRow(1));
    await signedIn();
    await db.setMeta("paused", true);
    await auth.discardLocalData();
    expect(await db.getMeta("paused")).toBe(true);
    await auth.signOut({ wipeDevice: true, discardPending: true });
    expect(await db.getMeta("paused")).toBe(true);
  });
});

describe("the first sync after sign-in does not wait for the debounce", () => {
  it("consent given and nothing to decide: entries are requested right away", async () => {
    server.state.consents.push(consentRow(1));
    await db.setMeta("ownerId", ME.id);
    await signedIn();
    await vi.waitFor(() => expect(sb.calls.rest).toContain("select:entries"));
  });
});
