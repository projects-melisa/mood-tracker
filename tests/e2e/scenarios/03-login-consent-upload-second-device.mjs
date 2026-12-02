import { agreeToSync, eventually, liveEntries, openApp, openTab, serverCounts, serverEntries, signInOnNewDevice, checkIn } from "../lib/app.mjs";
import { consentActive, rowsOf } from "../lib/env.mjs";
import { entriesRequests } from "../lib/harness.mjs";

export const id = "s03-login-consent-upload";
export const title = "Sign in with the 8-digit code and with the link; 18+ consent; upload question; data appears on a second device";

export async function run(s, ctx) {
  let a, b, userId;
  try {
    await s.step("device A: 3 check-ins in local mode, then sign in with a wrong code (refused) and the right 8-digit code", async () => {
      const { page: pa } = await (async () => {
        // Built by hand instead of signInOnNewDevice: the wrong code has to be tried first.
        const page = await ctx.browser.newContext({ origin: ctx.origin });
        await page.mockOtpRequests();
        await openApp(page, ctx.origin);
        for (let i = 1; i <= 3; i++) await checkIn(page, { mood: i === 1 ? "good" : "okay", note: `e2e-a-local-${i}` });
        return { page };
      })();
      a = pa;
      const { signInMaterial, randomEmail } = await import("../lib/env.mjs");
      const email = randomEmail("a");
      const mat = await signInMaterial(email);
      userId = mat.userId;
      s.email = email;
      await openTab(a, "Settings");
      await a.type("Email address", email);
      await a.click("button", "Send me a code");
      await a.waitForRole("button", "Sign in");
      s.check("the sign-in email request was answered locally, so no real email was sent", a.otpMocked === 1, `mocked=${a.otpMocked}`);
      s.check("code field asks for 8 digits", await a.exists("textbox", /^8-digit code$/));
      s.check("'Sign in' stays disabled until 8 digits are typed", (await a.isDisabled("button", "Sign in")) === true);
      await a.type(/^8-digit code$/, "00000000");
      await a.click("button", "Sign in");
      await a.waitFor(`document.querySelector(".form-error")?.innerText.length > 0`, { message: "an error message" });
      const wrongMsg = await a.eval(`document.querySelector(".form-error").innerText`);
      s.check("a wrong code gets an error in a role=alert", await a.exists("alert", wrongMsg), wrongMsg);
      // Supabase answers a wrong code with otp_expired for a typo and for a real expiry; the app must not tell a typo "expired" (QA-01, fixed in integration 921b299).
      s.check("a mistyped code is not called 'expired' only: the message also says the code may simply be wrong", /isn't right/i.test(wrongMsg), wrongMsg);
      if (/expired/i.test(wrongMsg) && !/isn't right/i.test(wrongMsg)) s.bug("QA-01", "low", `A mistyped 8-digit code is reported as "${wrongMsg}": the Auth server uses otp_expired for a wrong and an expired code, so the user is told to ask for a new code instead of re-checking the digits.`);
      s.check("the expected 403 of the wrong code is the only console error", a.consoleErrors.length === 1 && /403/.test(a.consoleErrors[0]), a.consoleErrors.join(" | "));
      a.consoleErrors.length = 0;
      await s.shot(a, "01-wrong-code");
      await a.type(/^8-digit code$/, mat.code);
      await a.click("button", "Sign in");
      await a.waitForRole("heading", "Sync your check-ins?", { timeout: 20_000 });
    });

    await s.step("consent gate: texts, 18+ and agreement boxes both required, and nothing is on the server before 'Agree and sync'", async () => {
      s.check("Agree and sync is disabled at first", (await a.isDisabled("button", "Agree and sync")) === true);
      await a.click("checkbox", "I'm 18 or older.");
      s.check("still disabled with only the age box ticked", (await a.isDisabled("button", "Agree and sync")) === true);
      const text = await a.text();
      for (const part of ["What", "Why", "Where", "How long", "Your control", "not a medical device"]) s.check(`consent text covers "${part}"`, text.includes(part));
      s.check("'Keep on this device only' is offered", await a.exists("button", "Keep on this device only"));
      await s.shot(a, "02-consent");
      const counts = await serverCounts(userId);
      s.check("server holds 0 entries, 0 settings, 0 consents before agreeing", counts.entries === 0 && counts.user_settings === 0 && counts.consents === 0, JSON.stringify(counts));
      s.check("no request touched /rest/v1/entries or sync_entries before consent", entriesRequests(a.requests).length === 0, entriesRequests(a.requests).map((r) => r.path).join(","));
      await a.click("checkbox", /^I agree that Rasa stores and syncs/);
      s.check("enabled once both boxes are ticked", (await a.isDisabled("button", "Agree and sync")) === false);
    });

    await s.step("agree → the upload question names the 3 check-ins and uploads nothing until 'Upload'", async () => {
      await a.click("button", "Agree and sync");
      await a.waitForRole("dialog", /^Upload 3 check-ins from this device to your account\?$/);
      await s.shot(a, "03-upload-question");
      const counts = await serverCounts(userId);
      s.check("consent is stored, entries still 0 while the question is open", counts.consents === 1 && counts.entries === 0, JSON.stringify(counts));
      s.check("consent counts as active on the server", await consentActive(userId));
      const rows = await rowsOf("consents", userId, "age_confirmed, locale, consent_version, withdrawn_at");
      s.check("consent row records age_confirmed=true, version 1, not withdrawn", rows.length === 1 && rows[0].age_confirmed === true && rows[0].consent_version === 1 && rows[0].withdrawn_at === null, JSON.stringify(rows));
      s.check("both choices besides Upload are offered", (await a.exists("button", "Don't upload")) && (await a.exists("button", "Not now")));
      s.check("entries still 0 and no sync request while the question is open", (await serverCounts(userId)).entries === 0 && entriesRequests(a.requests).length === 0);
    });

    await s.step("Upload → the 3 check-ins reach the server (notes match), status says Up to date", async () => {
      await a.click("button", "Upload");
      const rows = await eventually(async () => { const r = await serverEntries(userId); return r.length === 3 ? r : null; }, { message: "3 entries on the server" });
      const notes = rows.map((r) => r.note).sort();
      s.check("server notes are the three local ones", JSON.stringify(notes) === JSON.stringify(["e2e-a-local-1", "e2e-a-local-2", "e2e-a-local-3"]), notes.join(" | "));
      s.check("all three are live (not tombstones)", rows.every((r) => r.deleted_at === null));
      await openTab(a, "Settings");
      await a.waitForText("Up to date");
      s.check("Settings says 'Signed in as' the test address", (await a.text()).includes(`Signed in as ${s.email}`));
      await s.shot(a, "04-synced");
      const settings = await rowsOf("user_settings", userId, "lang, tz, reminder_times, skip_if_logged");
      s.check("device settings were uploaded with the data (one settings row, a time zone, reminder times)", settings.length === 1 && !!settings[0].tz && settings[0].reminder_times.length >= 1, JSON.stringify(settings));
    });

    await s.step("device B (empty browser profile) signs in with the link token: URL is cleaned, consent already on file, the 3 check-ins arrive, no upload question", async () => {
      const dev = await signInOnNewDevice(ctx, { how: "link", email: s.email, notePrefix: "e2e-b" });
      b = dev.page;
      s.check("token_hash is removed from the address bar", !(await b.eval("location.href")).includes("token_hash")); // never show the address: while the token is still in it, it is a sign-in link
      const hasConsentScreen = await b.hasText("Sync your check-ins?");
      s.check("device B does not ask for consent again (same account, current version)", !hasConsentScreen);
      await eventually(async () => (await liveEntries(b)).length === 3, { message: "3 entries on device B" });
      const notes = (await liveEntries(b)).map((r) => r.note).sort();
      s.check("device B holds the same notes", JSON.stringify(notes) === JSON.stringify(["e2e-a-local-1", "e2e-a-local-2", "e2e-a-local-3"]), notes.join(" | "));
      await openTab(b, "History");
      await b.waitFor(`document.querySelectorAll("ul.entries li").length === 3`, { message: "History lists 3" });
      s.check("History on device B lists 3 check-ins", true);
      s.check("no upload question on a device with nothing local", !(await b.hasText("from this device to your account")));
      await s.shot(b, "05-device-b-history");
    });

    await s.step("a check-in on B reaches A, and a delete on A reaches B (two-way sync)", async () => {
      await openTab(b, "Today");
      await checkIn(b, { mood: "great", note: "e2e-from-b" });
      await eventually(async () => (await serverEntries(userId)).some((r) => r.note === "e2e-from-b"), { message: "B's entry on the server" });
      await openTab(a, "Settings");
      await a.click("button", "Sync now");
      await eventually(async () => (await liveEntries(a)).some((r) => r.note === "e2e-from-b"), { message: "B's entry on A" });
      s.check("A received B's check-in", true);
      await openTab(a, "History");
      await a.waitFor(`document.querySelectorAll("ul.entries li").length >= 4`);
      await a.click("button", "Delete", { index: 0 });
      await a.waitForRole("alertdialog", /Delete this check-in\?/).catch(() => a.waitForRole("dialog", /Delete this check-in\?/));
      await a.click("button", "Delete", { index: 0 });
      await eventually(async () => (await serverEntries(userId)).filter((r) => r.deleted_at !== null).length === 1, { message: "tombstone on the server" });
      await openTab(b, "Settings");
      await b.click("button", "Sync now");
      await eventually(async () => (await liveEntries(b)).length === 3, { message: "delete reaches B" });
      s.check("the delete reached B (3 live entries left), server keeps one tombstone", true);
    });

    await s.step("token_hash link path for an existing account also works on a third device", async () => {
      const dev = await signInOnNewDevice(ctx, { how: "link", email: s.email, notePrefix: "e2e-c" });
      const c = dev.page;
      await eventually(async () => (await liveEntries(c)).length === 3, { message: "3 entries on device C" });
      s.check("device C signed in with a fresh link token and synced", true);
      await c.close();
    });
  } finally {
    s.json("network-device-a.json", a ? { dataRequests: entriesRequests(a.requests).length, errors: a.consoleErrors, pageErrors: a.pageErrors, csp: await a.cspSeen().catch(() => []) } : {});
    if (a) { s.check("device A: 0 console errors / exceptions / CSP violations", a.consoleErrors.length === 0 && a.pageErrors.length === 0, [...a.consoleErrors, ...a.pageErrors].join(" | ")); await a.close(); }
    if (b) { s.check("device B: 0 console errors / exceptions / CSP violations", b.consoleErrors.length === 0 && b.pageErrors.length === 0, [...b.consoleErrors, ...b.pageErrors].join(" | ")); await b.close(); }
  }
}
