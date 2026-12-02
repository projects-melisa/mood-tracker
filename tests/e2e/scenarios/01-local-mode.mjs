import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { checkIn, downloadDir, GREETING, idbRows, liveEntries, localInput, openApp, openTab, waitForDownload } from "../lib/app.mjs";
import { sleep } from "../lib/cdp.mjs";

export const id = "s01-local-mode";
export const title = "Local mode without an account: check-in, history, insights, summary, help, tips, definitions, past check-ins";

export async function run(s, ctx) {
  const page = await ctx.browser.newContext({ origin: ctx.origin });
  const dl = ctx.scratch(downloadDir());
  await page.allowDownloads(dl);
  try {
    await s.step("open the app: greeting, 5 moods, tab bar, no account needed", async () => {
      await openApp(page, ctx.origin);
      const h1 = await page.eval(`document.querySelector("main h1").innerText`);
      if (!GREETING.test(h1)) throw new Error(`unexpected greeting "${h1}"`);
      const moods = await page.count("radio", /.*/);
      if (moods !== 5) throw new Error(`expected 5 mood radios, got ${moods}`);
      for (const tab of ["Today", "History", "Insights", "Settings"]) if (!(await page.exists("button", tab))) throw new Error(`tab ${tab} missing`);
      s.check("document title names the screen", (await page.eval("document.title")) === "Today · Rasa", await page.eval("document.title"));
      await s.shot(page, "01-today-empty");
    });

    await s.step("check-in with mood, energy, emotion, activity and note → Saved toast, entry listed, no tips for a good mood", async () => {
      await checkIn(page, { mood: "good", energy: "Medium", emotions: ["calm"], tags: ["exercise"], note: "e2e: went for a run" });
      const list = await page.eval(`document.querySelector("ul.entries")?.innerText ?? ""`);
      if (!/good/i.test(list) || !/calm/i.test(list) || !/e2e: went for a run/.test(list)) throw new Error(`entry not listed: ${list}`);
      s.check("no strategy tips after a good check-in", !(await page.hasText("Something small to try")));
      const rows = await liveEntries(page);
      s.check("stored once in IndexedDB with mood 4, energy 2", rows.length === 1 && rows[0].mood === 4 && rows[0].energy === 2, JSON.stringify(rows.map((r) => [r.mood, r.energy])));
      await s.shot(page, "02-after-checkin");
    });

    await s.step("hard check-in (bad, high energy, anxious) → strategy tips appear, take focus, can be dismissed", async () => {
      await checkIn(page, { mood: "bad", energy: "High", emotions: ["anxious"] });
      await page.waitForText("Something small to try");
      const focused = await page.eval(`document.activeElement?.innerText ?? ""`);
      s.check("focus moves to the tips heading", focused === "Something small to try", focused);
      s.check("three red-quadrant ideas listed", (await page.eval(`document.querySelectorAll(".tips li").length`)) === 3);
      s.check("tips link to the help panel", await page.exists("button", "Need help now?", { index: 0 }));
      await s.shot(page, "03-tips");
      await page.click("button", "Dismiss suggestions");
      await page.waitForNoText("Something small to try");
    });

    await s.step("emotion definition opens next to the word (ⓘ, aria-expanded)", async () => {
      await page.click("radio", "great");
      await page.click("radio", "High");
      const before = await page.attr("button", "Meaning of excited", "aria-expanded");
      await page.click("button", "Meaning of excited");
      const after = await page.attr("button", "Meaning of excited", "aria-expanded");
      const def = await page.eval(`document.querySelector(".def")?.innerText ?? ""`);
      if (before !== "false" || after !== "true" || def.length < 15) throw new Error(`expanded ${before}→${after}, definition "${def}"`);
      s.check("definition text starts with the word", /^excited/i.test(def), def.slice(0, 60));
      await s.shot(page, "04-definition");
    });

    await s.step("past check-in: yesterday 09:00 is saved on yesterday, not in today's list", async () => {
      const y = await page.eval(localInput(-1, 9, 0));
      await page.setValue("When", y);
      await page.click("button", /^Save check-in$/);
      await page.waitForText("✓ Saved");
      const rows = await liveEntries(page);
      const yesterday = rows.find((r) => new Date(r.ts).getHours() === 9);
      if (!yesterday) throw new Error("no entry at 09:00");
      const dayDiff = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(yesterday.ts).setHours(0, 0, 0, 0)) / 86_400_000);
      s.check("entry is dated yesterday", dayDiff === 1, `dayDiff=${dayDiff}`);
      s.check("it is not listed under Today's check-ins", !/great/i.test(await page.eval(`document.querySelector("ul.entries")?.innerText ?? ""`)));
    });

    await s.step("future time is refused: alert text, nothing saved", async () => {
      const before = (await liveEntries(page)).length;
      await page.click("radio", "okay");
      const max = await page.eval(`document.querySelector('input[type=datetime-local]').max`);
      s.check("the date field has a max of now (picker blocks the future)", /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(max), max);
      await page.setValue("When", await page.eval(localInput(1, 10, 0)));
      await page.click("button", /^Save check-in$/);
      await page.waitForText("Pick a time that isn't in the future.");
      s.check("role=alert carries the message", await page.exists("alert", "Pick a time that isn't in the future."));
      await sleep(300);
      const after = (await liveEntries(page)).length;
      if (after !== before) throw new Error(`entries went from ${before} to ${after}`);
      await s.shot(page, "05-future-refused");
      await page.click("button", "Set to now");
      await page.click("button", /^Save check-in$/);
      await page.waitForText("✓ Saved");
      s.check("after 'Set to now' the same form saves", (await liveEntries(page)).length === before + 1);
    });

    await s.step("History: pixel for yesterday, pick the day, list shows that day's check-in", async () => {
      await openTab(page, "History");
      await page.waitFor(`[...document.querySelectorAll('[role=gridcell]')].some((c) => /: (awful|bad|okay|good|great)$/.test(c.getAttribute("aria-label") || ""))`, { message: "filled pixels" });
      const names = await page.names("gridcell");
      const filled = names.filter((n) => /: (awful|bad|okay|good|great)$/.test(n));
      s.check("2 days are filled in the year grid (today and yesterday)", filled.length === 2, filled.join(" | "));
      const yesterdayLabel = await page.eval(`(() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toLocaleDateString("en", { day: "numeric", month: "long" }) + ": great"; })()`);
      await page.click("gridcell", yesterdayLabel);
      const shown = await page.eval(`document.querySelector("ul.entries")?.innerText ?? ""`);
      s.check("the list narrows to that day", /great/i.test(shown) && !/anxious/i.test(shown), shown.replace(/\s+/g, " ").slice(0, 80));
      await s.shot(page, "06-history");
    });

    await s.step("Insights → summary (?tab=summary): period, counts, print layout hides the app chrome, PDF renders", async () => {
      await openTab(page, "Insights");
      await page.waitFor(`/7-day average/i.test(document.body.innerText)`, { message: "7-day average card" });
      const body = await page.text();
      s.check("7-day average and 30-day average cards are shown", /7-day average/i.test(body) && /30-day average/i.test(body));
      s.check("insights lists the top emotion words", /anxious|calm/i.test(body));
      await page.click("button", "Print or share a summary");
      await page.waitFor(`document.title.startsWith("Summary")`);
      s.check("URL is ?tab=summary", (await page.eval("location.search")) === "?tab=summary");
      await page.waitFor(`/Check-ins\\s+4\\b/.test(document.body.innerText)`, { message: "summary shows 4 check-ins" });
      const summary = await page.text();
      s.check("summary counts 4 check-ins on 2 days", /Check-ins\s+4\b/.test(summary) && /Days with a check-in\s+2\b/.test(summary));
      s.check("notes are left out unless ticked", !summary.includes("e2e: went for a run"));
      await s.shot(page, "07-summary");
      await page.emulateMedia("print");
      const printState = await page.eval(`(() => ({ tabbar: getComputedStyle(document.querySelector(".tabbar")).display, controls: getComputedStyle(document.querySelector(".no-print")).display }))()`);
      s.check("print: tab bar and controls are hidden", printState.tabbar === "none" && printState.controls === "none", JSON.stringify(printState));
      const bytes = await page.pdf(s.file("summary.pdf"));
      s.evidence.push(`${s.id}/summary.pdf`);
      s.check("print to PDF produced a document", bytes > 5_000, `${bytes} bytes`);
      await page.emulateMedia("", []);
      // deep link
      await openApp(page, ctx.origin, "/?tab=summary");
      s.check("deep link /?tab=summary opens the summary", (await page.eval("document.title")).startsWith("Summary"));
      await page.click("button", "← Back");
      await page.waitFor(`document.title.startsWith("Today") || document.title.startsWith("Insights")`);
    });

    await s.step("Need help now? panel: tel links, Escape closes, focus returns, works with no account", async () => {
      await openApp(page, ctx.origin);
      await page.click("button", "Need help now?", { index: 0 });
      await page.waitForRole("dialog", "Need help now?");
      s.check("Healing119 link dials 119 ext. 8", (await page.attr("link", "Call 119 ext. 8", "href")) === "tel:119,8");
      s.check("112 link", (await page.attr("link", "Call 112", "href")) === "tel:112");
      s.check("external links open safely (noopener)", (await page.eval(`[...document.querySelectorAll('.dialog a[target=_blank]')].every((a) => /noopener/.test(a.rel))`)));
      await s.shot(page, "08-help");
      await page.press("Escape");
      await page.waitForNoRole("dialog", "Need help now?");
      const back = await page.eval(`document.activeElement?.innerText ?? ""`);
      s.check("focus returns to the opener", back === "Need help now?", back);
    });

    await s.step("persistence and export: reload keeps entries; JSON export is a v2 device export; delete all, import it back", async () => {
      await page.reload();
      await page.waitFor(`document.querySelector("main.page")?.innerText.length > 0`);
      const n = (await liveEntries(page)).length;
      s.check("4 check-ins survive a reload", n === 4, `n=${n}`);
      await openTab(page, "Settings");
      s.check("signed-out account card offers an email field", (await page.exists("textbox", "Email address")));
      await page.click("button", "Export JSON");
      const file = await waitForDownload(dl);
      const data = JSON.parse(file.text);
      s.check("export is Rasa v2 from the device", data.app === "rasa" && data.version === 2 && data.source === "device", `${data.app} v${data.version} ${data.source}`);
      s.check("export holds all 4 check-ins", data.entries.length === 4, `entries=${data.entries.length}`);
      writeFileSync(s.file("export-sample-shape.json"), JSON.stringify({ app: data.app, version: data.version, source: data.source, entryKeys: Object.keys(data.entries[0]), count: data.entries.length }, null, 2));
      await page.click("button", "Delete all data");
      await page.type(/^Type DELETE to confirm$/, "DELETE");
      await page.click("button", "Delete all data"); // the page behind the dialog is inert, so this is the dialog's own button
      await page.waitFor(`document.body.innerText.includes("0 check-ins")`);
      s.check("wipe leaves 0 live entries", (await liveEntries(page)).length === 0);
      await page.uploadFile("Import JSON", join(dl, file.name));
      await page.waitForText("Imported 4, skipped 0.");
      s.check("import restores 4", (await liveEntries(page)).length === 4);
      await s.shot(page, "09-settings-after-import");
    });

    await s.step("nothing left the device: no request touched the Supabase project, no CSP violation, no console errors", async () => {
      const supa = page.requests.filter((r) => r.origin.endsWith(".supabase.co"));
      const api = page.requests.filter((r) => r.path.startsWith("/api/"));
      s.check("0 requests to supabase.co while signed out", supa.length === 0, supa.map((r) => `${r.method} ${r.path}`).join(", "));
      s.check("0 requests to /api while signed out", api.length === 0, api.map((r) => r.path).join(", "));
      s.check("0 CSP violations (production headers served)", (await page.cspSeen()).length === 0, JSON.stringify(await page.cspSeen()));
      s.check("0 console errors and 0 uncaught exceptions", page.consoleErrors.length === 0 && page.pageErrors.length === 0, [...page.consoleErrors, ...page.pageErrors].join(" | "));
    });
  } finally {
    s.json("network-summary.json", { total: page.requests.length, origins: [...new Set(page.requests.map((r) => r.origin))] });
    await page.close();
  }
}


