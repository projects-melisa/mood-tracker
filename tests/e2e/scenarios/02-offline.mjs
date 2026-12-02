import { eventually, checkIn, liveEntries, openTab, serverEntries, setUpAccount, statusText } from "../lib/app.mjs";
import { sleep } from "../lib/cdp.mjs";

export const id = "s02-offline";
export const title = "Offline: the shell opens from the service worker precache; an offline check-in is kept, then synced when back online";

export async function run(s, ctx) {
  let dev;
  try {
    await s.step("first visit installs the service worker and fills the precache (all files listed in sw.js)", async () => {
      dev = await setUpAccount(ctx, { how: "link" });
      const page = dev.page;
      await page.reload(); // the first load is not yet controlled by the worker
      await page.waitFor(`navigator.serviceWorker.controller !== null`, { timeout: 15_000, message: "page controlled by the service worker" });
      const info = await page.eval(`(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        const names = await caches.keys();
        const out = { scope: reg.scope, state: reg.active?.state, caches: names, cached: [] };
        for (const n of names) out.cached.push(...(await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname));
        const sw = await (await fetch("/sw.js", { cache: "no-store" })).text();
        out.version = /const VERSION = "([^"]*)"/.exec(sw)?.[1];
        out.precache = JSON.parse(/const PRECACHE = (\\[[^\\]]*\\]);/.exec(sw)?.[1] ?? "[]");
        return out;
      })()`);
      s.json("precache.json", info);
      s.check("worker is active at scope /", info.state === "activated" && info.scope.endsWith("/"), `${info.state} ${info.scope}`);
      s.check("build stamped a content version (not 'dev')", /^[0-9a-f]{12}$/.test(info.version), info.version);
      s.check("cache name carries that version", info.caches.includes(`rasa-${info.version}`), info.caches.join(","));
      const missing = info.precache.filter((u) => !info.cached.includes(u));
      s.check(`all ${info.precache.length} precached URLs are in the cache`, missing.length === 0, `missing: ${missing.join(", ")}`);
      s.check("index.html, manifest, icons and the app bundle are precached", ["/index.html", "/manifest.webmanifest"].every((u) => info.cached.includes(u)) && info.cached.some((u) => u.startsWith("/assets/index-") && u.endsWith(".js")) && info.cached.some((u) => u.startsWith("/icons/")));
      s.check("the API is not cached", !info.cached.some((u) => u.startsWith("/api/")));
    });

    await s.step("go offline for real (web server stopped + network emulation) and reload: the app opens from the cache", async () => {
      const page = dev.page;
      await ctx.stopWeb();
      await page.setOffline(true);
      const reachable = await fetch(ctx.origin + "/", { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
      s.check("the origin really is unreachable (a plain fetch from Node fails)", reachable === false);
      await page.reload();
      await page.waitFor(`document.querySelector("main.page")?.innerText.length > 0`, { message: "app shell offline" });
      s.check("navigator.onLine is false", (await page.eval("navigator.onLine")) === false);
      s.check("the offline notice is announced in a status region", /offline/i.test(await statusText(page)), await statusText(page));
      s.check("the check-in form is usable", await page.exists("radio", "baik"));
      await page.goto(`${ctx.origin}/?tab=history`).catch(() => undefined);
      await page.waitFor(`document.title.startsWith("Riwayat")`, { message: "deep link offline" });
      s.check("a deep link (?tab=history) also opens offline", true);
      await s.shot(page, "01-offline-shell");
    });

    await s.step("offline check-in: stored on the device, shown as waiting to sync, not on the server; signing out warns about it", async () => {
      const page = dev.page;
      await openTab(page, "Hari ini");
      await checkIn(page, { mood: "good", note: "e2e-offline-note" });
      s.check("saved locally", (await liveEntries(page)).some((r) => r.note === "e2e-offline-note"));
      await page.waitFor(`/\\b1 check-in menunggu disinkronkan/.test(document.body.innerText)`, { message: "pending pill" });
      s.check("'1 check-in menunggu disinkronkan' (1 waiting to sync) is shown", true);
      await sleep(1500);
      s.check("the server does not have it yet", (await serverEntries(dev.userId)).length === 0);
      await s.shot(page, "02-offline-pending");
      await openTab(page, "Pengaturan");
      await page.click("button", "Keluar");
      await page.waitForRole("dialog", "Keluar dari Rasa?");
      await page.click("button", "Keluar", { index: 0 });
      await page.waitForRole("alertdialog", "Sebagian check-in belum tersimpan");
      s.check("signing out with an unsynced check-in warns instead of losing it", true);
      s.check("the warning offers to export first", await page.exists("button", "Ekspor dulu"));
      await s.shot(page, "03-signout-warning");
      await page.click("button", "Batal");
      await page.waitForNoRole("alertdialog", "Sebagian check-in belum tersimpan");
      s.check("still signed in after cancelling", (await page.text()).includes("Masuk sebagai"));
    });

    await s.step("back online: the check-in syncs by itself and the waiting count disappears", async () => {
      const page = dev.page;
      await ctx.startWeb();
      const t0 = Date.now();
      await page.setOffline(false);
      await eventually(async () => (await serverEntries(dev.userId)).some((r) => r.note === "e2e-offline-note"), { timeout: 60_000, message: "the offline check-in on the server" });
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      s.check(`reached the server ${secs} s after reconnecting`, true);
      await page.waitFor(`!/menunggu disinkronkan/.test(document.body.innerText)`, { message: "pending pill gone" });
      s.check("waiting count cleared", true);
      await openTab(page, "Pengaturan");
      await page.waitForText("Sudah terbaru");
      s.check("Settings reads 'Sudah terbaru' (up to date)", true);
      await s.shot(page, "04-back-online-synced");
    });
  } finally {
    if (dev) {
      s.check("0 uncaught exceptions on the device", dev.page.pageErrors.length === 0, dev.page.pageErrors.join(" | "));
      s.json("console-errors.json", { consoleErrors: dev.page.consoleErrors });
      await dev.page.close();
    }
    await ctx.startWeb().catch(() => undefined);
  }
}
