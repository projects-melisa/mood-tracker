// Helpers that know about Rasa's own screens and storage. Selectors are roles and visible labels (English UI).
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sleep } from "./cdp.mjs";

export const GREETING = /^Good (morning|afternoon|evening)$/;

/** Live and deleted rows of the local IndexedDB "rasa", read the way the app stores them (no personal data is logged by callers). */
export const idbRows = (page, store = "entries") => page.eval(`new Promise((resolve, reject) => {
  const open = indexedDB.open("rasa");
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const db = open.result; const names = [...db.objectStoreNames];
    if (!names.includes(${JSON.stringify(store)})) { db.close(); resolve({ version: db.version, names, rows: [] }); return; }
    const req = db.transaction(${JSON.stringify(store)}).objectStore(${JSON.stringify(store)}).getAll();
    req.onsuccess = () => { db.close(); resolve({ version: db.version, names, rows: req.result }); }; req.onerror = () => reject(req.error); };
})`);
export const liveEntries = async (page) => (await idbRows(page)).rows.filter((r) => r.deletedAt == null);
export const metaOf = (page) => page.eval(`new Promise((resolve, reject) => {
  const open = indexedDB.open("rasa");
  open.onsuccess = () => { const db = open.result; if (![...db.objectStoreNames].includes("meta")) { db.close(); resolve({}); return; }
    const tx = db.transaction("meta"); const store = tx.objectStore("meta"); const out = {};
    const c = store.openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } else { db.close(); resolve(out); } }; };
  open.onerror = () => reject(open.error);
})`);

export const localInput = (offsetDays, hh, mm) => `(() => { const d = new Date(); d.setDate(d.getDate() + (${offsetDays})); d.setHours(${hh}, ${mm}, 0, 0);
  const p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()); })()`;

export async function openApp(page, origin, path = "/") {
  await page.goto(`${origin}${path}`);
  await page.waitFor(`document.querySelector("main.page") && document.querySelector("main.page").innerText.length > 0`, { message: "app rendered" });
}

export async function openTab(page, name) {
  await page.click("button", name);
  await page.waitFor(`document.querySelector("main h1")?.innerText.length > 0`);
}

/** Fills and saves one check-in on the Today screen. Returns after the "Saved" toast shows. */
export async function checkIn(page, { mood, energy, emotions = [], tags = [], note, when, expectSaved = true }) {
  await page.click("radio", mood);
  if (energy) await page.click("radio", energy);
  for (const e of emotions) await page.click("button", e);
  for (const t of tags) await page.click("button", t);
  if (note) await page.type("Note", note);
  if (when) await page.setValue("When", when);
  await page.click("button", /^Save check-in$/);
  if (expectSaved) await page.waitForText("✓ Saved");
}

/** Types the 8-digit code on the sign-in form. The request that would send the email is answered locally (see mockOtpRequests). */
export async function signInWithCode(page, email, code) {
  await page.type("Email address", email);
  await page.click("button", "Send me a code");
  await page.waitForRole("button", "Sign in");
  await page.type(/^8-digit code$/, code);
  await page.click("button", "Sign in");
}

export function downloadDir() { return mkdtempSync(join(tmpdir(), "rasa-e2e-dl-")); }
export async function waitForDownload(dir, timeout = 10_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const f = readdirSync(dir).filter((x) => !x.endsWith(".crdownload"));
    if (f.length) return { name: f[0], text: readFileSync(join(dir, f[0]), "utf8") };
    await sleep(150);
  }
  throw new Error("no download appeared");
}
