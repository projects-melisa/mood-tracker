import { eventually, idbRows, openApp, openTab, serverCounts, setUpAccount } from "../lib/app.mjs";
import { admin, footprint, userIdByEmail } from "../lib/env.mjs";

export const id = "s06-delete-account";
export const title = "Delete account: every row of the user is gone (service-role check), the device is cleared";

export async function run(s, ctx) {
  let dev;
  try {
    await s.step("account with 2 entries, settings, consent, a push subscription row and a reminder log row", async () => {
      dev = await setUpAccount(ctx, { seedLocal: 2, how: "link", notePrefix: "e2e-delete" });
      // Fixture rows written with the service role, as the API would (no push service is contacted).
      const sub = await admin.from("push_subscriptions").insert({ user_id: dev.userId, endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`, p256dh: "A".repeat(87), auth: "A".repeat(22) });
      if (sub.error) throw sub.error;
      const log = await admin.from("reminder_log").insert({ user_id: dev.userId, local_date: "2026-12-02", slot: "08:00", status: "claimed" });
      if (log.error) throw log.error;
      const before = await footprint(dev.userId);
      s.json("footprint-before.json", before);
      s.check("before: rows exist in entries, settings, consents, push, log, and auth", before.entries === 2 && before.user_settings === 1 && before.consents === 1 && before.push_subscriptions === 1 && before.reminder_log === 1 && before.auth_users === 1, JSON.stringify(before));
    });

    await s.step("Settings → Delete account → the typed word DELETE is required → confirm", async () => {
      const page = dev.page;
      await openTab(page, "Settings");
      await page.waitForText("Up to date");
      await page.click("button", "Delete account");
      await page.waitForRole("alertdialog", "Delete your Rasa account?");
      s.check("dialog warns it is permanent and offers an export first", /permanently erases/.test(await page.text()) && (await page.exists("button", "Export a copy first")));
      s.check("confirm is disabled until DELETE is typed", (await page.isDisabled("button", "Delete account")) === true);
      await page.type(/^Type DELETE to confirm$/, "delete");
      s.check("typing is case-insensitive and enables the button", (await page.isDisabled("button", "Delete account")) === false);
      await s.shot(page, "01-delete-dialog");
      await page.click("button", "Delete account");
    });

    await s.step("server: the user and every row are gone; no row is left under the id", async () => {
      const after = await eventually(async () => { const f = await footprint(dev.userId); return f.auth_users === 0 ? f : null; }, { timeout: 30_000, message: "auth user deleted" });
      s.json("footprint-after.json", after);
      s.check("every counter is 0 (entries, settings, consents, push, log, quotas, auth users, sessions, identities, tokens, audit log)", Object.values(after).every((v) => v === 0), JSON.stringify(after));
      s.check("the email no longer resolves to a user", (await userIdByEmail(dev.email)) === null);
    });

    await s.step("device: signed out and Rasa's data cleared; the app still opens in local mode", async () => {
      const page = dev.page;
      await page.waitFor(`!document.body.innerText.includes("Signed in as")`, { message: "signed out" });
      await page.waitFor(`localStorage.getItem("rasa.auth") === null`, { message: "session removed" });
      const rows = (await idbRows(page)).rows.filter((r) => r.deletedAt == null);
      s.check("0 check-ins left on the device", rows.length === 0, `n=${rows.length}`);
      await openApp(page, ctx.origin);
      s.check("the app opens signed-out and empty", await page.exists("radio", "good"));
      await openTab(page, "Settings");
      s.check("the sign-in form is back", await page.exists("textbox", "Email address"));
      await s.shot(page, "02-after-delete");
    });
  } finally {
    if (dev) { s.check("0 uncaught exceptions", dev.page.pageErrors.length === 0, dev.page.pageErrors.join(" | ")); await dev.page.close(); }
  }
}
