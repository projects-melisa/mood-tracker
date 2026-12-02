import { openApp, openTab } from "../lib/app.mjs";
import { sleep } from "../lib/cdp.mjs";

export const id = "s09-pwa";
export const title = "PWA: installable manifest, icons, headers, standalone display, deep links, iOS rules, phone layout";

const IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
// Chrome cannot emulate display-mode (Emulation.setEmulatedMedia ignores it) and a headless Chrome cannot install an app, so what an
// installed app reports is injected before the page's scripts run: Chrome/Android answer matchMedia("(display-mode: standalone)"),
// Safari/iOS sets navigator.standalone. This tests Rasa's reaction; it does not prove the browsers set them (see the checklist).
const ANDROID_STANDALONE = `(() => { const orig = window.matchMedia.bind(window);
  window.matchMedia = (q) => /display-mode:\\s*standalone/.test(q) ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } : orig(q); })();`;
const IOS_STANDALONE = `Object.defineProperty(navigator, "standalone", { value: true, configurable: true });`;

export async function run(s, ctx) {
  // Chrome's own profile, not an isolated context: in an incognito-like context getInstallabilityErrors answers "in-incognito".
  const page = await ctx.browser.newContext({ origin: ctx.origin, defaultContext: true });
  let manifest;
  try {
    await s.step("Chrome's own installability check (Page.getAppManifest, Page.getInstallabilityErrors) reports no problem", async () => {
      await openApp(page, ctx.origin);
      const m = await page.send("Page.getAppManifest", {});
      const inst = await page.send("Page.getInstallabilityErrors", {});
      s.json("cdp-installability.json", { manifestUrl: m.url, manifestErrors: m.errors, installabilityErrors: inst.installabilityErrors });
      s.check("the manifest is found at /manifest.webmanifest", new URL(m.url).pathname === "/manifest.webmanifest", m.url);
      s.check("0 manifest parse errors or warnings", (m.errors ?? []).length === 0, JSON.stringify(m.errors));
      s.check("0 installability errors (Chrome would offer 'Install')", (inst.installabilityErrors ?? []).length === 0, JSON.stringify(inst.installabilityErrors));
      manifest = JSON.parse(m.data);
    });

    await s.step("manifest content: identity, standalone display, scope, colours, icons incl. maskable, shortcuts", async () => {
      s.check("id '/' and start_url '/?source=pwa' inside scope '/'", manifest.id === "/" && manifest.start_url === "/?source=pwa" && manifest.scope === "/");
      s.check("display 'standalone'", manifest.display === "standalone");
      s.check("name and short_name set (short_name ≤ 12 characters)", !!manifest.name && !!manifest.short_name && manifest.short_name.length <= 12, `${manifest.name} / ${manifest.short_name}`);
      s.check("theme_color and background_color are hex colours", /^#[0-9a-f]{6}$/i.test(manifest.theme_color) && /^#[0-9a-f]{6}$/i.test(manifest.background_color));
      const sizes = manifest.icons.map((i) => `${i.sizes}/${i.purpose}`);
      s.check("has 192×192 and 512×512 icons of purpose 'any'", ["192x192/any", "512x512/any"].every((x) => sizes.includes(x)), sizes.join(", "));
      s.check("has a 512×512 'maskable' icon", sizes.includes("512x512/maskable"), sizes.join(", "));
      s.check("2 shortcuts (check-in now, Insights)", manifest.shortcuts?.length === 2);
      const parsed = await page.send("Page.getAppManifest", {});
      s.json("manifest.json", manifest);
      void parsed;
    });

    await s.step("every icon loads as a PNG of exactly the declared size (manifest icons, shortcut icons, apple-touch-icon, notification badge)", async () => {
      const list = [
        ...manifest.icons.map((i) => [i.src, i.sizes]),
        ["/icons/apple-touch-icon.png", "180x180"],
        ["/icons/badge-96.png", "96x96"],
      ];
      const unique = [...new Map(list.map(([src, size]) => [src, size])).entries()];
      const res = await page.eval(`(async () => {
        const out = [];
        for (const [src, size] of ${JSON.stringify(unique)}) {
          const r = await fetch(src); const blob = await r.blob(); const bmp = await createImageBitmap(blob);
          out.push({ src, status: r.status, type: r.headers.get("content-type"), declared: size, actual: bmp.width + "x" + bmp.height, bytes: blob.size });
        }
        const svg = await fetch("/icons/icon.svg"); out.push({ src: "/icons/icon.svg", status: svg.status, type: svg.headers.get("content-type"), declared: "any", actual: "svg", bytes: (await svg.text()).length });
        return out;
      })()`);
      s.json("icons.json", res);
      for (const r of res) s.check(`${r.src}: ${r.status} ${r.type}, ${r.actual}`, r.status === 200 && /^image\//.test(r.type ?? "") && (r.declared === "any" || r.declared === r.actual), `declared ${r.declared}`);
      // Android draws a notification badge as a mask: only its alpha channel counts. A fully opaque square becomes a solid block in the status bar.
      const alpha = await page.eval(`(async () => { const b = await createImageBitmap(await (await fetch("/icons/badge-96.png")).blob());
        const c = new OffscreenCanvas(b.width, b.height); const g = c.getContext("2d"); g.drawImage(b, 0, 0);
        const d = g.getImageData(0, 0, b.width, b.height).data; let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 255) clear++; return { clear, total: d.length / 4 }; })()`);
      s.json("badge-alpha.json", alpha);
      if (alpha.clear === 0) s.bug("QA-02", "low", `public/icons/badge-96.png has no transparent pixel (${alpha.total} of ${alpha.total} are opaque: a dark-blue square with the smiley). Android uses a notification badge only as an alpha mask, so the reminder's status-bar icon will be a plain solid square instead of the smiley. Make the badge a white smiley on a transparent background. Needs an Android phone to see it; the file content proves the cause.`);
      // A contact sheet to look at: the "maskable" icon on a circular mask shows whether the artwork survives the crop (safe zone = inner 80%).
      await page.goto(`${ctx.origin}/__e2e/blank.html`);
      await page.eval(`(async () => { document.body.style.cssText = "margin:0;padding:16px;background:#888;display:flex;gap:16px;flex-wrap:wrap;font:12px sans-serif;color:#fff";
        for (const [src, label, mask] of [["/icons/icon-192.png", "192 any"], ["/icons/icon-512.png", "512 any"], ["/icons/icon-512.png", "512 maskable on a circle (Android crop)", true], ["/icons/apple-touch-icon.png", "180 apple-touch"], ["/icons/badge-96.png", "96 badge"]]) {
          const d = document.createElement("div"); d.innerHTML = '<img src="' + src + '" width="160" height="160" style="display:block;background:#fff;' + (mask ? 'border-radius:50%;' : '') + '"><div>' + label + '</div>'; document.body.append(d); }
        await Promise.all([...document.images].map((i) => i.decode())); })()`);
      await s.shot(page, "01-icon-contact-sheet");
    });

    await s.step("served like production: manifest type, service worker not cached, assets immutable, security headers present", async () => {
      const head = async (p) => { const r = await fetch(`${ctx.origin}${p}`); const h = Object.fromEntries(r.headers); await r.arrayBuffer(); return { status: r.status, h }; };
      const html = await (await fetch(`${ctx.origin}/`)).text();
      const asset = /\/assets\/index-[^"']+\.js/.exec(html)?.[0];
      const [man, sw, as, root] = await Promise.all([head("/manifest.webmanifest"), head("/sw.js"), head(asset ?? "/assets/none.js"), head("/")]);
      s.json("headers.json", { manifest: man.h["content-type"], sw: { type: sw.h["content-type"], cache: sw.h["cache-control"] }, asset: { path: asset, cache: as.h["cache-control"] }, root: { csp: !!root.h["content-security-policy"], hsts: root.h["strict-transport-security"], xcto: root.h["x-content-type-options"], xfo: root.h["x-frame-options"], referrer: root.h["referrer-policy"] } });
      s.check("manifest content type is a JSON manifest type", /manifest\+json|application\/json/.test(man.h["content-type"] ?? ""), man.h["content-type"]);
      s.check("sw.js is JavaScript and 'Cache-Control: no-cache' (updates are noticed)", /javascript/.test(sw.h["content-type"] ?? "") && /no-cache/.test(sw.h["cache-control"] ?? ""), `${sw.h["content-type"]}; ${sw.h["cache-control"]}`);
      s.check("hashed assets are 'immutable' for a year", !!asset && /max-age=31536000/.test(as.h["cache-control"] ?? "") && /immutable/.test(as.h["cache-control"] ?? ""), `${asset}: ${as.h["cache-control"]}`);
      s.check("CSP, HSTS, nosniff, X-Frame-Options DENY and Referrer-Policy no-referrer on the page", !!root.h["content-security-policy"] && /max-age=\d+/.test(root.h["strict-transport-security"] ?? "") && root.h["x-content-type-options"] === "nosniff" && root.h["x-frame-options"] === "DENY" && root.h["referrer-policy"] === "no-referrer");
      const swText = await (await fetch(`${ctx.origin}/sw.js`)).text();
      s.check("the build stamped the service worker (VERSION is a content hash, PRECACHE is not empty)", /const VERSION = "[0-9a-f]{12}";/.test(swText) && !/const PRECACHE = \[\];/.test(swText));
      const ind = await (await fetch(`${ctx.origin}/index.html`)).text();
      const metas = {
        manifest: /<link rel="manifest" href="\/manifest\.webmanifest"/.test(ind),
        themeLight: /name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: light\)"/i.test(ind),
        themeDark: /name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: dark\)"/i.test(ind),
        viewportFit: /viewport-fit=cover/.test(ind),
        appleTouch: /rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/.test(ind),
        appleCapable: /name="apple-mobile-web-app-capable" content="yes"/.test(ind),
        appleTitle: /name="apple-mobile-web-app-title" content="Rasa"/.test(ind),
        lang: /<html lang="id"/.test(ind),
      };
      s.json("index-meta.json", metas);
      for (const [k, v] of Object.entries(metas)) s.check(`index.html has ${k}`, v);
    });

    await s.step("deep links used by the manifest shortcuts and by notifications", async () => {
      await page.goto(`${ctx.origin}/?source=pwa`);
      await page.waitFor(`/^Selamat (pagi|siang|malam)$/.test(document.querySelector("main h1")?.innerText ?? "")`, { message: "start_url opens Today" });
      s.check("start_url /?source=pwa opens the Today screen", true);
      await page.goto(`${ctx.origin}/?checkin=1`);
      await page.waitFor(`document.activeElement?.closest?.("section.checkin") !== null && document.activeElement?.tagName === "INPUT"`, { message: "check-in focused" });
      s.check("shortcut /?checkin=1 puts focus on the first mood in the form", true);
      await page.goto(`${ctx.origin}/?tab=insights`);
      await page.waitFor(`document.title.startsWith("Wawasan")`, { message: "insights tab" });
      s.check("shortcut /?tab=insights opens Insights", true);
      await openTab(page, "Pengaturan");
      await page.eval(`navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "open", url: location.origin + "/?checkin=1" } }))`);
      await page.waitFor(`document.title.startsWith("Hari ini")`, { timeout: 5000, message: "notification click message" });
      s.check("a notification click (service worker message 'open' → /?checkin=1) brings an open Settings screen back to Today", true);
    });

    await s.step("phone layout: no sideways scrolling on any tab at 360 px and 390 px wide", async () => {
      for (const w of [360, 390]) {
        await page.setViewport(w, 740, true);
        await page.goto(`${ctx.origin}/`);
        await page.waitFor(`document.querySelector("main.page")?.innerText.length > 0`);
        for (const tab of ["Hari ini", "Riwayat", "Wawasan", "Pengaturan"]) {
          await openTab(page, tab);
          await sleep(200);
          const over = await page.eval(`({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })`);
          s.check(`${tab} at ${w} px: scrollWidth ${over.sw} ≤ ${over.cw}`, over.sw <= over.cw);
        }
        if (w === 360) await s.shot(page, "02-settings-360px");
      }
    });
  } finally { await page.close(); }

  const installed = await ctx.browser.newContext({ origin: ctx.origin });
  try {
    await s.step("simulated installed app (display-mode: standalone reported to the page): Settings says 'Terpasang' (installed) and offers no install button", async () => {
      await installed.send("Page.addScriptToEvaluateOnNewDocument", { source: ANDROID_STANDALONE });
      await openApp(installed, ctx.origin);
      s.check("the page sees (display-mode: standalone)", await installed.eval(`matchMedia("(display-mode: standalone)").matches`));
      await openTab(installed, "Pengaturan");
      await installed.waitForText("Terpasang");
      s.check("'Terpasang' (installed) is shown", (await installed.text()).includes("Terpasang"));
      s.check("no 'Pasang aplikasi' (install app) button and no 'Tambahkan Rasa ke Layar Utama' (add to home screen) hint", !(await installed.exists("button", "Pasang aplikasi")) && !(await installed.hasText("Tambahkan Rasa ke Layar Utama")));
      await s.shot(installed, "03-settings-standalone");
    });
  } finally { await installed.close(); }

  const tab = await ctx.browser.newContext({ origin: ctx.origin });
  try {
    await s.step("in a normal browser tab (not installed) Settings explains how to install", async () => {
      await openApp(tab, ctx.origin);
      await openTab(tab, "Pengaturan");
      s.check("'Pasang aplikasi' (install app) card with the 'Tambahkan Rasa ke Layar Utama' hint", (await tab.hasText("Tambahkan Rasa ke Layar Utama")) && !(await tab.hasText("Terpasang")));
    });
  } finally { await tab.close(); }

  const ios = await ctx.browser.newContext({ origin: ctx.origin });
  try {
    await s.step("iOS Safari simulation (iPhone user agent, no PushManager in a Safari tab): Settings shows the Add to Home Screen steps and says reminders need the installed app", async () => {
      await ios.send("Emulation.setUserAgentOverride", { userAgent: IOS_UA, platform: "iPhone" });
      await ios.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      await ios.send("Page.addScriptToEvaluateOnNewDocument", { source: "delete window.PushManager;" });
      await ios.setViewport(390, 844, true);
      await openApp(ios, ctx.origin);
      s.check("the simulation holds: PushManager is absent and the UA is an iPhone", (await ios.eval(`typeof window.PushManager === "undefined" && /iPhone/.test(navigator.userAgent)`)) === true);
      await openTab(ios, "Pengaturan");
      await ios.waitForText("Di iPhone dan iPad, tambahkan Rasa ke Layar Utama dulu, lalu buka dari sana untuk menyalakan pengingat.");
      s.check("reminders: 'Di iPhone dan iPad, tambahkan Rasa ke Layar Utama dulu…'", true);
      s.check("install card: 'Di Safari, ketuk Bagikan, lalu \"Tambahkan ke Layar Utama\".'", await ios.hasText("Di Safari, ketuk Bagikan, lalu \"Tambahkan ke Layar Utama\"."));
      s.check("no 'Nyalakan pengingat' (turn on reminders) button while not installed", !(await ios.exists("button", "Nyalakan pengingat")));
      await s.shot(ios, "04-ios-safari-tab");
    });
    await s.step("iOS installed simulation (navigator.standalone = true, PushManager present): no iOS warnings, 'Terpasang' (installed) is shown", async () => {
      const p2 = await ctx.browser.newContext({ origin: ctx.origin });
      try {
        await p2.send("Emulation.setUserAgentOverride", { userAgent: IOS_UA, platform: "iPhone" });
        await p2.send("Page.addScriptToEvaluateOnNewDocument", { source: IOS_STANDALONE });
        await p2.setViewport(390, 844, true);
        await openApp(p2, ctx.origin);
        await openTab(p2, "Pengaturan");
        await p2.waitForText("Terpasang");
        s.check("'Terpasang' (installed) and no 'Tambahkan ke Layar Utama' (add to home screen) instructions", (await p2.hasText("Terpasang")) && !(await p2.hasText("Tambahkan ke Layar Utama")));
        s.check("reminders show the sign-in requirement instead of the iOS install note", !(await p2.hasText("tambahkan Rasa ke Layar Utama dulu")));
        await s.shot(p2, "05-ios-standalone");
      } finally { await p2.close(); }
    });
  } finally { await ios.close(); }
}
