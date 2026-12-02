import { checkIn, eventually, liveEntries, openTab, serverEntries, setUpAccount, statusText } from "../lib/app.mjs";
import { sleep } from "../lib/cdp.mjs";
import { dataRequests, entriesRequests } from "../lib/harness.mjs";

export const id = "s04-pause-sync";
export const title = "Paused sync makes no request to /rest/v1/entries, whatever triggers it; resuming sends what waited";

export async function run(s, ctx) {
  let dev;
  try {
    await s.step("signed-in device with one synced check-in", async () => {
      dev = await setUpAccount(ctx, { seedLocal: 1, how: "link", notePrefix: "e2e-pause" });
      await openTab(dev.page, "Pengaturan");
      await dev.page.waitForText("Sudah terbaru");
    });

    await s.step("Pause sync → status and hint change, 'Sync now' goes away", async () => {
      const page = dev.page;
      await page.click("button", "Jeda sinkron");
      await page.waitForText("Sinkron dijeda.");
      s.check("hint explains that nothing is uploaded or downloaded", (await page.text()).includes("Selama dijeda, tidak ada yang diunggah atau diunduh."));
      s.check("'Sinkronkan sekarang' (sync now) is not offered while paused", !(await page.exists("button", "Sinkronkan sekarang")));
      s.check("button now reads 'Lanjutkan sinkron' (resume sync)", await page.exists("button", "Lanjutkan sinkron"));
      await s.shot(page, "01-paused");
    });

    let mark;
    await s.step("while paused: new check-in, reload, 'online' event, tab becoming visible, edit; wait 8 s", async () => {
      const page = dev.page;
      await sleep(3000); // anything already under way when the button was pressed
      mark = page.mark();
      await openTab(page, "Hari ini");
      await checkIn(page, { mood: "bad", note: "e2e-pause-while-paused" });
      await page.reload();
      await page.waitFor(`document.querySelector("main.page")?.innerText.length > 0`);
      await page.eval(`window.dispatchEvent(new Event("online")); document.dispatchEvent(new Event("visibilitychange"));`);
      await openTab(page, "Pengaturan");
      await page.waitForText("Sinkron dijeda.");
      await sleep(8000);
      const since = page.requestsSince(mark);
      const entries = entriesRequests(since);
      s.json("requests-while-paused.json", since.filter((r) => r.origin.endsWith(".supabase.co") || r.path.startsWith("/api/")).map((r) => ({ method: r.method, host: new URL(r.origin).hostname.split(".")[0] === dev.page.currentOrigin ? "" : r.origin.replace("https://", ""), path: r.path, status: r.status })));
      s.check("0 requests to /rest/v1/entries or rpc/sync_entries while paused", entries.length === 0, entries.map((r) => `${r.method} ${r.path}`).join(", "));
      const other = dataRequests(since).filter((r) => !entries.includes(r));
      s.note(`Other /rest/v1/ requests while paused: ${other.length === 0 ? "none" : other.map((r) => `${r.method} ${r.path}`).join(", ")}.`);
      const mood = dataRequests(since).filter((r) => /\/rest\/v1\/(entries|user_settings|push_subscriptions|reminder_log)|rpc\/sync_entries/.test(r.path));
      s.check("0 requests that read or write mood data (entries, user_settings, sync_entries) while paused", mood.length === 0, mood.map((r) => `${r.method} ${r.path}`).join(", "));
      const consentReads = other.filter((r) => r.method === "GET" && r.path.endsWith("/rest/v1/consents"));
      s.check("the only other project requests are read-only consent status checks", other.every((r) => consentReads.includes(r)), other.map((r) => `${r.method} ${r.path}`).join(", "));
      s.check("the server still has only the first check-in", (await serverEntries(dev.userId)).length === 1);
      s.check("the device has both", (await liveEntries(page)).length === 2);
      s.check("the waiting count shows 1", /\b1 check-in menunggu disinkronkan/.test(await page.text()), (await page.text()).match(/\d+ check-in menunggu disinkronkan/)?.[0]);
      s.check("the paused state survives the reload (stored on the device)", (await statusText(page)).includes("dijeda"));
      await s.shot(page, "02-paused-with-pending");
    });

    await s.step("Resume sync → the waiting check-in goes up, count clears", async () => {
      const page = dev.page;
      await page.click("button", "Lanjutkan sinkron");
      await eventually(async () => (await serverEntries(dev.userId)).length === 2, { message: "second entry on the server" });
      await page.waitForText("Sudah terbaru");
      s.check("both check-ins are on the server", true);
      s.check("sync requests resumed after Resume", entriesRequests(page.requestsSince(mark)).length > 0);
      await s.shot(page, "03-resumed");
    });
  } finally {
    if (dev) { s.check("0 uncaught exceptions", dev.page.pageErrors.length === 0, dev.page.pageErrors.join(" | ")); await dev.page.close(); }
  }
}
