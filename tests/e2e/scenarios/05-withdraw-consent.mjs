import { agreeToSync, eventually, liveEntries, openTab, serverCounts, serverEntries, setUpAccount } from "../lib/app.mjs";
import { consentActive, rowsOf } from "../lib/env.mjs";

export const id = "s05-withdraw-consent";
export const title = "Withdraw consent: server data erased, device data kept; consenting again asks what to upload (D21)";

export async function run(s, ctx) {
  let dev;
  try {
    await s.step("signed-in device with 2 synced check-ins", async () => {
      dev = await setUpAccount(ctx, { seedLocal: 2, how: "link", notePrefix: "e2e-withdraw" });
      const c = await serverCounts(dev.userId);
      s.check("server holds 2 entries, 1 settings row, 1 consent", c.entries === 2 && c.user_settings === 1 && c.consents === 1, JSON.stringify(c));
    });

    await s.step("Settings → 'Stop syncing and delete my mood data from the server' → confirm dialog explains what happens", async () => {
      const page = dev.page;
      await openTab(page, "Pengaturan");
      await page.waitForText("Sudah terbaru");
      await page.click("button", "Berhenti sinkron dan hapus data mood saya dari server");
      await page.waitForRole("alertdialog", "Berhenti sinkron dan hapus data mood dari server?");
      const text = await page.text();
      s.check("the dialog says the data stays on this device and the account stays", /tetap ada di perangkat ini/.test(text) && /Akunmu tetap ada/.test(text));
      await s.shot(page, "01-withdraw-dialog");
      await page.click("button", "Berhenti dan hapus");
      await page.waitForNoRole("alertdialog", "Berhenti sinkron dan hapus data mood dari server?");
    });

    await s.step("server: all mood data gone and consent no longer active; device: both check-ins still there", async () => {
      const page = dev.page;
      const c = await eventually(async () => { const x = await serverCounts(dev.userId); return x.entries === 0 ? x : null; }, { message: "entries erased on the server" });
      s.check("0 entries, 0 settings, 0 push subscriptions, 0 reminder log rows", c.entries === 0 && c.user_settings === 0 && c.push_subscriptions === 0 && c.reminder_log === 0, JSON.stringify(c));
      s.check("the account itself still exists", c.auth_users === 1);
      s.check("consent is not active", (await consentActive(dev.userId)) === false);
      const rows = await rowsOf("consents", dev.userId, "withdrawn_at");
      s.check("the consent record is kept as withdrawn (proof of the decision)", rows.length >= 1 && rows.every((r) => r.withdrawn_at !== null), JSON.stringify(rows.map((r) => r.withdrawn_at !== null)));
      const mine = await liveEntries(page);
      s.check("the device still holds both check-ins", mine.length === 2, `n=${mine.length}`);
      await page.waitForText("Sinkron mati, jadi check-in-mu tetap di perangkat ini.");
      s.check("Settings explains sync is off and offers 'Nyalakan sinkron' (turn on sync)", await page.exists("button", "Nyalakan sinkron"));
      await s.shot(page, "02-after-withdraw");
      await openTab(page, "Riwayat");
      await page.waitFor(`document.querySelectorAll("ul.entries li").length === 2`);
      s.check("History still lists both", true);
      await page.reload();
      await page.waitFor(`document.querySelector("main.page")?.innerText.length > 0`);
      s.check("after a reload the device data is still there and nothing came back to the server", (await liveEntries(page)).length === 2 && (await serverEntries(dev.userId)).length === 0);
    });

    await s.step("'Turn on sync' → consent screen again → agree → upload question for the 2 device check-ins → Upload restores them", async () => {
      const page = dev.page;
      await openTab(page, "Pengaturan");
      await page.click("button", "Nyalakan sinkron");
      await agreeToSync(page);
      await page.waitForRole("dialog", /^Unggah 2 check-in dari perangkat ini ke akunmu\?$/);
      s.check("the upload question comes back (D21), nothing uploaded yet", (await serverEntries(dev.userId)).length === 0);
      await s.shot(page, "03-upload-question-again");
      await page.click("button", "Unggah");
      await eventually(async () => (await serverEntries(dev.userId)).length === 2, { message: "entries back on the server" });
      s.check("consent is active again and both entries are on the server", (await consentActive(dev.userId)) === true);
    });
  } finally {
    if (dev) { s.check("0 uncaught exceptions", dev.page.pageErrors.length === 0, dev.page.pageErrors.join(" | ")); await dev.page.close(); }
  }
}
