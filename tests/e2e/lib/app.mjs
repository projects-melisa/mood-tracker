// Helpers that know about Rasa's own screens and storage. Selectors are roles and visible labels (the UI is Indonesian only, src/i18n.ts).
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sleep } from "./cdp.mjs";

export const GREETING = /^Selamat (pagi|siang|malam)$/;

// Stored values are English keys and numbers; the form shows them in Indonesian (src/i18n.ts: awful..great, energyLow..energyHigh, EMOTION_ID).
export const MOOD_LABEL = { awful: "buruk sekali", bad: "kurang baik", okay: "biasa", good: "baik", great: "sangat baik" };
export const ENERGY_LABEL = { 1: "Rendah", 2: "Sedang", 3: "Tinggi" };
// Only the emotion and activity keys the scenarios use; add a word here (copied from EMOTION_ID) before using it.
const WORD = { calm: "tenang", anxious: "cemas", excited: "bersemangat", exercise: "olahraga" };
const label = (table, key, what) => { if (!(key in table)) throw new Error(`no Indonesian label for ${what} "${key}" in tests/e2e/lib/app.mjs`); return table[key]; };
export const word = (key) => label(WORD, key, "word");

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

/** Fills and saves one check-in on the Today screen. `mood`, `energy` (1-3), `emotions` and `tags` are the stored keys; the labels are looked up here.
 * Returns once it is stored and the form has reset (the toast of an earlier save may still be on screen, so it is not used as the signal). */
export async function checkIn(page, { mood, energy, emotions = [], tags = [], note, when, expectSaved = true }) {
  const before = (await liveEntries(page)).length;
  await page.click("radio", label(MOOD_LABEL, mood, "mood"));
  if (energy) await page.click("radio", label(ENERGY_LABEL, energy, "energy"));
  for (const e of emotions) await page.click("button", word(e));
  for (const t of tags) await page.click("button", word(t));
  if (note) await page.type("Catatan", note);
  if (when) await page.setValue("Kapan", when);
  await page.click("button", /^Simpan check-in$/);
  if (!expectSaved) return;
  await eventually(async () => (await liveEntries(page)).length === before + 1, { timeout: 10_000, interval: 100, message: "the check-in to be stored" });
  await page.waitFor(`[...document.querySelectorAll('input[name=mood]')].every((i) => !i.checked) && /Tersimpan/.test(document.querySelector(".toast")?.innerText ?? "")`, { message: "form reset and the Tersimpan (saved) toast" });
}

/** Types the 8-digit code on the sign-in form. The request that would send the email is answered locally (see mockOtpRequests). */
export async function signInWithCode(page, email, code) {
  await page.type("Alamat email", email);
  await page.click("button", "Kirim kode");
  await page.waitForRole("button", "Masuk");
  await page.type(/^Kode 8 digit$/, code);
  await page.click("button", "Masuk");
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

import { footprint, rowsOf, signInMaterial, randomEmail, admin, userIdByEmail } from "./env.mjs";

/** Polls `fn` until it returns a truthy value (used for server-side state, which changes a moment after the UI). */
export async function eventually(fn, { timeout = 30_000, interval = 500, message = "condition" } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(interval);
  }
  throw new Error(`timeout after ${timeout} ms waiting for ${message}${typeof last === "string" ? ` (last: ${last.slice(0, 100)})` : ""}`);
}

export const serverCounts = async (userId) => {
  const f = await footprint(userId);
  return { entries: f.entries, user_settings: f.user_settings, consents: f.consents, push_subscriptions: f.push_subscriptions, reminder_log: f.reminder_log, auth_users: f.auth_users };
};
export const serverEntries = (userId) => rowsOf("entries", userId, "id, mood, note, deleted_at");

/** Accepts the consent screen: both boxes, then "Setuju dan sinkronkan" (agree and sync). */
export async function agreeToSync(page) {
  await page.waitForRole("heading", "Sinkronkan check-in-mu?");
  await page.click("checkbox", "Saya berusia 18 tahun atau lebih.");
  await page.click("checkbox", /^Saya setuju Rasa menyimpan dan menyinkronkan/);
  await page.click("button", "Setuju dan sinkronkan");
}

/** A new simulated device. `how`: "code" types the 8-digit code on the form, "link" opens the token_hash link. Returns after the account is signed in. */
export async function signInOnNewDevice(ctx, { email = randomEmail(), how = "code", grant = [], seedLocal = 0, notePrefix = "e2e", defaultContext = false } = {}) {
  const page = await ctx.browser.newContext({ origin: ctx.origin, grant, defaultContext });
  await page.mockOtpRequests();
  await openApp(page, ctx.origin);
  for (let i = 1; i <= seedLocal; i++) await checkIn(page, { mood: "okay", note: `${notePrefix}-local-${i}` });
  const mat = await signInMaterial(email);
  if (how === "code") {
    await openTab(page, "Pengaturan");
    await signInWithCode(page, email, mat.code);
  } else {
    await page.goto(`${ctx.origin}/?auth=link&token_hash=${encodeURIComponent(mat.tokenHash)}&type=email`);
  }
  await page.waitFor(`localStorage.getItem("rasa.auth") !== null`, { timeout: 20_000, message: "a stored session (signed in)" });
  return { page, email, userId: mat.userId };
}

/** A signed-in device with consent given and, when `seedLocal` check-ins were made before signing in, those uploaded. Returns once the server has them. */
export async function setUpAccount(ctx, { seedLocal = 0, how = "link", grant = [], notePrefix = "e2e", email, defaultContext = false } = {}) {
  const dev = await signInOnNewDevice(ctx, { how, grant, seedLocal, notePrefix, email, defaultContext });
  await agreeToSync(dev.page);
  if (seedLocal > 0) {
    await dev.page.waitForRole("dialog", new RegExp(`^Unggah ${seedLocal} check-in dari perangkat ini`));
    await dev.page.click("button", "Unggah");
    await eventually(async () => (await serverEntries(dev.userId)).length === seedLocal, { message: `${seedLocal} entries on the server` });
  } else {
    await eventually(async () => (await serverCounts(dev.userId)).consents === 1, { message: "consent stored" });
  }
  await dev.page.waitFor(`!document.body.innerText.includes("Sinkronkan check-in-mu?")`);
  return dev;
}

export const statusText = (page) => page.eval(`[...document.querySelectorAll('[role=status]')].map((e) => e.innerText).join(" | ")`);
