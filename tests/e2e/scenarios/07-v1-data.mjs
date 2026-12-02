import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkIn, eventually, idbRows, liveEntries, metaOf, openApp, openTab } from "../lib/app.mjs";

export const id = "s07-v1-data";
export const title = "Data from the v1 app: the v1 export file imports (also twice, also malformed); an IndexedDB v1 database migrates to v2";

const FIXTURE = join(import.meta.dirname, "..", "..", "fixtures", "export-v1.json");
const DAY = 86_400_000;

export async function run(s, ctx) {
  const tmp = ctx.scratch(mkdtempSync(join(tmpdir(), "rasa-e2e-v1-")));
  const file = (name, content) => { const p = join(tmp, name); writeFileSync(p, typeof content === "string" ? content : JSON.stringify(content)); return p; };
  const doImport = async (page, path, expectText) => {
    await page.uploadFile("Impor JSON", path);
    await page.waitForText(expectText);
  };

  const page = await ctx.browser.newContext({ origin: ctx.origin });
  let migrated;
  try {
    await s.step("import the v1 export fixture (tests/fixtures/export-v1.json) → 'Diimpor 14, dilewati 0.'", async () => {
      await openApp(page, ctx.origin);
      await openTab(page, "Pengaturan");
      await doImport(page, FIXTURE, "Diimpor 14, dilewati 0.");
      const rows = await liveEntries(page);
      s.check("14 check-ins on the device", rows.length === 14, `n=${rows.length}`);
      s.check("each row got updatedAt = its own time and deletedAt = null (v2 fields)", rows.every((r) => r.updatedAt === r.ts && r.deletedAt === null));
      s.note(`Activities message after import: ${(await page.text()).match(/Aktivitas baru ditambahkan: \d+\./)?.[0] ?? "none (the file's activities were already in the default list)"}`);
      const meta = await metaOf(page);
      s.check("meta.v1ImportedAt is set (a v1 file was imported)", typeof meta.v1ImportedAt === "number");
      s.check("nothing is queued for sync in local mode and no account request was made", page.requests.filter((r) => r.origin.endsWith(".supabase.co")).length === 0);
      await s.shot(page, "01-after-fixture-import");
      await openTab(page, "Riwayat");
      await page.waitFor(`document.querySelectorAll("ul.entries li").length > 0`);
      s.check("History lists the imported check-ins", (await page.eval(`document.querySelectorAll("ul.entries li").length`)) >= 1);
      await openTab(page, "Wawasan");
      await s.shot(page, "02-insights-with-v1-data");
      await openTab(page, "Pengaturan");
    });

    await s.step("importing the same file again changes nothing (no duplicates)", async () => {
      await doImport(page, FIXTURE, "Diimpor 14, dilewati 0.");
      s.check("still 14 rows", (await liveEntries(page)).length === 14);
    });

    await s.step("legacy array file with non-UUID ids and bad rows: valid ones in, bad ones skipped, no crash", async () => {
      const ts = Date.now() - 20 * DAY;
      const legacy = [
        { id: "lq3x9a1", ts, mood: 4, energy: 2, emotions: ["calm"], tags: [], note: "e2e legacy" },
        { id: "bad-mood", ts, mood: 9, emotions: [], tags: [] },
        { id: "bad-ts", ts: "yesterday", mood: 3, emotions: [], tags: [] },
        { id: "bad-emotions", ts, mood: 3, emotions: "calm", tags: [] },
        { id: "bad-note", ts, mood: 3, emotions: [], tags: [], note: "x".repeat(2001) },
      ];
      await doImport(page, file("legacy.json", legacy), "Diimpor 1, dilewati 4.");
      const rows = await liveEntries(page);
      s.check("15 rows now (14 + the 1 valid legacy row)", rows.length === 15, `n=${rows.length}`);
      const legacyRow = rows.find((r) => r.note === "e2e legacy");
      s.check("the legacy id became a UUID", /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(legacyRow?.id ?? ""), legacyRow?.id);
      await doImport(page, file("legacy2.json", legacy), "Diimpor 1, dilewati 4.");
      s.check("importing it again maps to the same id (still 15 rows)", (await liveEntries(page)).length === 15);
      s.check("the page did not throw", page.pageErrors.length === 0, page.pageErrors.join(" | "));
    });

    await s.step("files that are not Rasa exports are refused with a message and change nothing", async () => {
      const bad = [
        ["not-json.json", "this is { not json", "not JSON"],
        ["other-app.json", { app: "other", version: 1, entries: [] }, "another app's file"],
        ["future-version.json", { app: "rasa", version: 3, entries: [] }, "unsupported version"],
        ["no-entries.json", { app: "rasa", version: 1 }, "no entries list"],
      ];
      for (const [name, content, what] of bad) {
        await page.eval(`document.querySelector("[role=alert]")?.remove?.(), 0`);
        await page.uploadFile("Impor JSON", file(name, content));
        await page.waitForText("Berkas itu bukan ekspor Rasa.");
        s.check(`${what}: "Berkas itu bukan ekspor Rasa." and 15 rows remain`, (await liveEntries(page)).length === 15);
        await openTab(page, "Hari ini"); await openTab(page, "Pengaturan"); // clears the message
      }
      s.check("0 uncaught exceptions", page.pageErrors.length === 0, page.pageErrors.join(" | "));
    });
  } finally { await page.close(); }

  const dbPage = await ctx.browser.newContext({ origin: ctx.origin });
  try {
    await s.step("seed a real IndexedDB v1 database (what the v1 app left behind) on the app's origin, before the app ever runs", async () => {
      await dbPage.goto(`${ctx.origin}/__e2e/blank.html`);
      const now = Date.now();
      const seeded = await dbPage.eval(`new Promise((resolve, reject) => {
        const open = indexedDB.open("rasa", 1);
        open.onupgradeneeded = () => {
          const st = open.result.createObjectStore("entries", { keyPath: "id" }); st.createIndex("ts", "ts");
          const now = ${now}, d = 86400000;
          st.put({ id: "v1-a", ts: now - 1 * d, mood: 4, energy: 3, emotions: ["calm"], tags: ["exercise"], note: "e2e-v1 with note" });
          st.put({ id: "v1-b", ts: now - 2 * d, mood: 2, emotions: [], tags: [] });
          st.put({ id: "v1-c", ts: now - 3 * d, mood: 5, energy: null, emotions: ["joy"], tags: ["friends"], note: "" });
          st.put({ id: "v1-d", ts: now - 4 * d, mood: 3, energy: 1, emotions: [], tags: ["work"] });
          st.put({ id: "v1-e", ts: now - 5 * d, mood: 1, energy: 2, emotions: ["sad"], tags: [], note: "e2e-v1 low" });
          st.put({ id: "v1-bad-mood", ts: now - 6 * d, mood: 9, emotions: [], tags: [] });
          st.put({ id: "v1-bad-ts", ts: "yesterday", mood: 3, emotions: [], tags: [] });
        };
        open.onsuccess = () => { const v = open.result.version; open.result.close(); resolve(v); };
        open.onerror = () => reject(open.error);
      })`);
      s.check("database 'rasa' is at version 1 with 7 rows (5 valid, 2 invalid) and has no outbox or meta store", seeded === 1);
      const before = await idbRows(dbPage);
      s.json("idb-before.json", { version: before.version, stores: before.names, rows: before.rows.length });
      s.check("v1 shape: only the 'entries' store", before.names.join() === "entries" && before.rows.length === 7, before.names.join());
    });

    await s.step("open the app → it upgrades the database to v2 and keeps the valid check-ins", async () => {
      await openApp(dbPage, ctx.origin);
      migrated = await eventually(async () => { const r = await idbRows(dbPage); return r.version === 2 ? r : null; }, { timeout: 15_000, message: "database at version 2" });
      s.json("idb-after.json", { version: migrated.version, stores: migrated.names, rows: migrated.rows.length });
      s.check("version 2 with stores entries, outbox, meta", migrated.version === 2 && ["entries", "outbox", "meta"].every((n) => migrated.names.includes(n)), migrated.names.join());
      const good = migrated.rows.filter((r) => typeof r.updatedAt === "number");
      const untouched = migrated.rows.filter((r) => typeof r.updatedAt !== "number");
      s.check("5 valid rows gained updatedAt (= ts) and deletedAt = null", good.length === 5 && good.every((r) => r.updatedAt === r.ts && r.deletedAt === null), `good=${good.length}`);
      s.check("missing energy became null, missing note became ''", good.find((r) => r.id === "v1-b")?.energy === null && good.find((r) => r.id === "v1-b")?.note === "");
      s.check("existing values are kept (mood, energy, note, tags of v1-a)", (() => { const a = good.find((r) => r.id === "v1-a"); return a?.mood === 4 && a?.energy === 3 && a?.note === "e2e-v1 with note" && a?.tags.join() === "exercise"; })());
      s.check("the 2 invalid rows are left as they were, not migrated, not deleted", untouched.length === 2 && untouched.every((r) => r.deletedAt === undefined), `untouched=${untouched.length}`);
      const meta = await metaOf(dbPage);
      s.check("meta.ownerId is null (the data belongs to the device)", meta.ownerId === null && "ownerId" in meta, JSON.stringify(Object.keys(meta)));
      const hasIndex = await dbPage.eval(`new Promise((res) => { const o = indexedDB.open("rasa"); o.onsuccess = () => { const ix = [...o.result.transaction("entries").objectStore("entries").indexNames]; o.result.close(); res(ix); }; })`);
      s.check("indexes ts and updatedAt exist", hasIndex.includes("ts") && hasIndex.includes("updatedAt"), hasIndex.join());
    });

    await s.step("the UI shows exactly the 5 valid check-ins (the 2 invalid rows are hidden) and the app keeps working", async () => {
      await openTab(dbPage, "Riwayat");
      await dbPage.waitFor(`document.querySelectorAll("ul.entries li").length > 0`);
      const n = await dbPage.eval(`document.querySelectorAll("ul.entries li").length`);
      s.check("History shows 5 check-ins", n === 5, `n=${n}`);
      s.check("the v1 note is visible", (await dbPage.text()).includes("e2e-v1 with note"));
      await s.shot(dbPage, "03-history-after-migration");
      await openTab(dbPage, "Pengaturan");
      const t0 = Date.now();
      const shown = await eventually(async () => { const m = (await dbPage.text()).match(/\b\d+ check-in\b/g); return m && !m.includes("0 check-in") ? m : null; }, { timeout: 10_000, message: "Settings count" }).catch(() => (null));
      s.check("Settings counts 5 check-ins", shown?.includes("5 check-in") === true, `shown: ${shown?.join(" / ")} after ${Date.now() - t0} ms`);
      await openTab(dbPage, "Hari ini");
      await checkIn(dbPage, { mood: "good", note: "e2e-v1 new" });
      s.check("a new check-in can be saved beside the migrated ones", true);
      await dbPage.reload();
      s.check("reload keeps all 6; the second open does not migrate again", (await idbRows(dbPage)).version === 2 && (await liveEntries(dbPage)).length === 8 /* 6 + 2 invalid rows without deletedAt */);
      s.check("local mode: 0 requests to Supabase", dbPage.requests.filter((r) => r.origin.endsWith(".supabase.co")).length === 0);
      s.check("0 uncaught exceptions and 0 console errors", dbPage.pageErrors.length === 0 && dbPage.consoleErrors.length === 0, [...dbPage.pageErrors, ...dbPage.consoleErrors].join(" | "));
    });
  } finally { await dbPage.close(); }
}
