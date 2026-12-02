import { eventually, openTab, serverCounts, setUpAccount } from "../lib/app.mjs";
import { sleep } from "../lib/cdp.mjs";
import { cronSecret, othersCount, rowsOf } from "../lib/env.mjs";

export const id = "s08-reminders";
export const title = "Reminders: cron refuses without the secret; a real Web Push subscription in Chrome receives the test push and the cron push";

const cron = (origin, authorization) => fetch(`${origin}/api/cron/reminders`, { method: "POST", headers: authorization ? { Authorization: authorization } : {} });
const pad = (n) => String(n).padStart(2, "0");

export async function run(s, ctx) {
  let dev;
  try {
    await s.step("cron endpoint: no secret, wrong secret and a malformed header are refused with 401; the secret never appears in a response", async () => {
      const none = await cron(ctx.origin);
      const wrong = await cron(ctx.origin, `Bearer ${"x".repeat(40)}`);
      const basic = await cron(ctx.origin, "Basic abc");
      const empty = await cron(ctx.origin, "Bearer ");
      const bodies = await Promise.all([none, wrong, basic, empty].map((r) => r.clone().text()));
      s.check("no Authorization header → 401", none.status === 401, String(none.status));
      s.check("wrong secret → 401", wrong.status === 401, String(wrong.status));
      s.check("'Basic' scheme → 401", basic.status === 401, String(basic.status));
      s.check("empty bearer → 401", empty.status === 401, String(empty.status));
      s.check("refusals say {error:{code:'unauthorized'}} and nothing else", bodies.every((b) => { try { return JSON.parse(b)?.error?.code === "unauthorized"; } catch { return false; } }), bodies[0].slice(0, 80));
      s.check("no response contains the secret", bodies.every((b) => !b.includes(cronSecret())));
      const get = await fetch(`${ctx.origin}/api/cron/reminders`, { headers: { Authorization: `Bearer ${cronSecret()}` } });
      s.check("GET is not accepted even with the secret (POST only)", get.status >= 400 && get.status < 500, String(get.status));
      const key = await (await fetch(`${ctx.origin}/api/push/key`)).json();
      s.check("/api/push/key returns a VAPID public key (65-byte P-256 point, base64url)", /^[A-Za-z0-9_-]{86,88}$/.test(key.publicKey ?? ""), `len=${key.publicKey?.length}`);
      for (const path of ["/api/push/subscribe", "/api/push/test", "/api/push/unsubscribe", "/api/account/delete"]) {
        const r = await fetch(`${ctx.origin}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        s.check(`${path} without a user token → 401`, r.status === 401, String(r.status));
      }
    });

    await s.step("signed-in device in Chrome's own profile (push does not work in isolated contexts); notifications granted over CDP as a tap on Allow would", async () => {
      dev = await setUpAccount(ctx, { how: "link", grant: ["notifications"], defaultContext: true });
      await openTab(dev.page, "Pengaturan");
      await dev.page.waitForText("Sudah terbaru");
      s.check("'Nyalakan pengingat' (turn on reminders) is offered", await dev.page.exists("button", "Nyalakan pengingat"));
      s.check("the notification permission is 'granted'", (await dev.page.eval("Notification.permission")) === "granted");
      await s.shot(dev.page, "01-reminders-off");
    });

    await s.step("Turn on reminders → a real push subscription is created (the first one in a fresh profile can take ~30 s) and registered on the server", async () => {
      const page = dev.page;
      const t0 = Date.now();
      await page.click("button", "Nyalakan pengingat");
      await page.waitFor(`document.body.innerText.includes("Pengingat aktif")`, { timeout: 120_000, message: "push subscription established" });
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      s.note(`Subscribing took ${secs} s.`);
      const sub = await page.eval(`(async () => { const r = await navigator.serviceWorker.getRegistration(); const x = await r.pushManager.getSubscription(); return x ? { host: new URL(x.endpoint).hostname, keys: Object.keys(x.toJSON().keys ?? {}) } : null; })()`);
      s.json("subscription-shape.json", { host: sub?.host, keys: sub?.keys });
      s.check("the browser holds a subscription at a known push service host", !!sub && /(googleapis\.com|mozilla\.com|push\.apple\.com|windows\.com)$/.test(sub.host), sub?.host);
      const rows = await eventually(async () => { const r = await rowsOf("push_subscriptions", dev.userId, "id, endpoint, failure_count"); return r.length === 1 ? r : null; }, { message: "one subscription row on the server" });
      s.check("the server stores exactly one subscription for this user, failure_count 0", rows.length === 1 && rows[0].failure_count === 0);
      s.check("the 'Matikan' (turn off) and 'Kirim uji coba' (send a test) buttons are shown", (await page.exists("button", "Matikan")) && (await page.exists("button", "Kirim uji coba")));
      await s.shot(page, "02-reminders-on");
    });

    await s.step("an endpoint that is not a real push service is refused by the server (SSRF guard)", async () => {
      const r = await dev.page.eval(`(async () => {
        const raw = JSON.parse(localStorage.getItem("rasa.auth") ?? "null");
        const token = raw?.access_token;
        const sub = { endpoint: "https://attacker.example/push/abc", keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } };
        const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ subscription: sub }) });
        return { status: res.status, code: (await res.json().catch(() => null))?.error?.code ?? null };
      })()`);
      s.check("POST /api/push/subscribe with https://attacker.example/… → 4xx endpoint_not_allowed", r.status >= 400 && r.status < 500 && r.code === "endpoint_not_allowed", `${r.status} ${r.code}`);
      s.check("nothing was added on the server", (await serverCounts(dev.userId)).push_subscriptions === 1);
    });

    await s.step("Send a test → the server pushes through the real push service and the service worker shows the notification", async () => {
      const page = dev.page;
      await page.click("button", "Kirim uji coba");
      const shown = await eventually(async () => {
        const list = await page.eval(`(async () => (await (await navigator.serviceWorker.getRegistration()).getNotifications()).map((n) => ({ title: n.title, tag: n.tag, body: n.body, url: n.data?.url })))()`);
        return list.find((n) => n.tag === "test") ?? null;
      }, { timeout: 60_000, interval: 1000, message: "the test notification" }).catch(() => null);
      s.check("a notification with tag 'test' is displayed by the service worker", !!shown, "none within 60 s");
      if (shown) {
        s.json("test-notification.json", shown);
        s.check("it has the fixed title 'Lagi merasa apa?' and contains no mood data", shown.title === "Lagi merasa apa?" && !/e2e/i.test(shown.body));
        s.check("it opens the check-in screen (url /?checkin=1)", shown.url === "/?checkin=1", String(shown.url));
      }
      const quick = await page.eval(`(async () => { const r = await fetch("/api/push/test", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + JSON.parse(localStorage.getItem("rasa.auth")).access_token }, body: JSON.stringify({ endpoint: (await (await navigator.serviceWorker.getRegistration()).pushManager.getSubscription()).endpoint }) }); return { status: r.status, code: (await r.json().catch(() => null))?.error?.code ?? null }; })()`);
      s.check("a second test within 60 s is rate-limited (429 rate_limited)", quick.status === 429 && quick.code === "rate_limited", `${quick.status} ${quick.code}`);
    });

    await s.step("set a reminder time that was due 3 minutes ago (UI time field) → it reaches user_settings; the cron claims and sends it", async () => {
      const page = dev.page;
      const d = new Date(Date.now() - 3 * 60_000);
      const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      await page.setValue(/^Pengingat 1$/, hhmm);
      const row = await eventually(async () => { const r = await rowsOf("user_settings", dev.userId, "reminder_times, tz, skip_if_logged"); return r[0]?.reminder_times?.includes(hhmm) ? r[0] : null; }, { timeout: 30_000, message: "reminder time synced to the server" });
      s.check("the new time is stored on the server with the device's time zone", /\//.test(row.tz) || row.tz === "UTC", row.tz);
      s.check("skip-if-logged is on and this user has no check-in today, so the slot is not skipped", row.skip_if_logged === true);

      // The cron claims the due reminders of EVERY user in the project, so it only runs when this run's user is the only one:
      // no real account, and no other @rasa.test user (another run, `npm run test:it`), would get a push or lose its reminder_log slot.
      const others = await othersCount();
      s.note(`Other users in the project before the cron call: ${others.realUsers} real, ${others.otherTestUsers} other @rasa.test.`);
      if (others.realUsers > 0 || others.otherTestUsers > 0) throw new Error("refusing to run the cron: the project has other users (real accounts, or @rasa.test users of another run such as test:it); a cron run would push to them and use their reminder slots");
      const before = await page.eval(`(async () => (await (await navigator.serviceWorker.getRegistration()).getNotifications()).filter((n) => n.tag === "checkin").length)()`);

      const res = await cron(ctx.origin, `Bearer ${cronSecret()}`);
      const summary = await res.json();
      s.json("cron-summary.json", summary);
      s.check("with the secret the cron answers 200", res.status === 200, String(res.status));
      s.check("it claimed our reminder and sent it (claimed ≥ 1, sent ≥ 1, failed 0)", summary.claimed >= 1 && summary.sent >= 1 && summary.failed === 0, JSON.stringify(summary));
      const log = await rowsOf("reminder_log", dev.userId, "slot, status");
      s.check("a reminder_log row was written (claimed) for the slot", log.some((r) => r.slot === hhmm && r.status === "claimed"), JSON.stringify(log.map((r) => r.status)));
      const subs = await rowsOf("push_subscriptions", dev.userId, "last_success_at, failure_count");
      s.check("last_success_at is set on the subscription", !!subs[0]?.last_success_at && subs[0].failure_count === 0);

      const arrived = await eventually(async () => {
        const n = await page.eval(`(async () => (await (await navigator.serviceWorker.getRegistration()).getNotifications()).filter((n) => n.tag === "checkin").map((n) => ({ title: n.title, body: n.body })))()`);
        return n.length > before ? n : null;
      }, { timeout: 60_000, interval: 1000, message: "the reminder notification" }).catch(() => null);
      s.check("the reminder (tag 'checkin') is displayed on the device", !!arrived, "none within 60 s");
      if (arrived) s.check("its title is 'Lagi merasa apa?'", arrived[0].title === "Lagi merasa apa?");
      await s.shot(page, "03-after-cron");

      const again = await (await cron(ctx.origin, `Bearer ${cronSecret()}`)).json();
      s.check("running the cron again claims nothing for the same slot (at-most-once)", again.claimed === 0 && again.sent === 0, JSON.stringify(again));
    });

    await s.step("Turn off → the browser subscription and the server row are removed; the cron no longer has a target", async () => {
      const page = dev.page;
      await page.click("button", "Matikan");
      await page.waitFor(`document.body.innerText.includes("Nyalakan pengingat")`, { timeout: 30_000 });
      await eventually(async () => (await serverCounts(dev.userId)).push_subscriptions === 0, { message: "subscription row removed" });
      s.check("0 subscription rows on the server", true);
      s.check("the browser has no subscription", (await page.eval(`(async () => (await (await navigator.serviceWorker.getRegistration()).pushManager.getSubscription()) === null)()`)) === true);
      await s.shot(page, "04-reminders-off-again");
    });
  } finally {
    if (dev) {
      s.check("0 uncaught exceptions", dev.page.pageErrors.length === 0, dev.page.pageErrors.join(" | "));
      await dev.page.close();
    }
  }
}
