// A small Chrome DevTools Protocol driver (Node's built-in WebSocket, no extra package). It launches its own headless Chrome
// with a throw-away profile, opens isolated browser contexts (one per simulated device) and offers role/label based actions.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bareUrl } from "./redact.mjs";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Conn {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = [];
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id) { const p = this.pending.get(d.id); this.pending.delete(d.id); if (p) d.error ? p.reject(new Error(`${p.method}: ${d.error.message}`)) : p.resolve(d.result); }
      else for (const l of this.listeners) l(d);
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(fn) { this.listeners.push(fn); }
}

// A fresh profile talks to Google in the background (safe browsing, component updates, sync, metrics). None of that is part of
// what is tested, so it is switched off; E2E_CHROME_BACKGROUND=1 puts the defaults back. Web Push itself (FCM) is not affected.
const QUIET = ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--metrics-recording-only", "--disable-default-apps", "--no-pings"];

export async function launchChrome({ headless = true, quiet = process.env.E2E_CHROME_BACKGROUND !== "1" } = {}) {
  const userDataDir = mkdtempSync(join(tmpdir(), "rasa-e2e-chrome-"));
  const args = [`--remote-debugging-port=0`, `--user-data-dir=${userDataDir}`, "--no-first-run", "--no-default-browser-check",
    "--disable-features=Translate", "--window-size=420,900", ...(quiet ? QUIET : []), ...(headless ? ["--headless=new"] : []), "about:blank"];
  const child = spawn(CHROME, args, { stdio: ["ignore", "ignore", "pipe"] });
  let log = "";
  // A Chrome that never came up must not leave a process or a profile folder behind.
  const abandon = () => { try { child.kill(); } catch { /* gone already */ } try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* best effort */ } };
  let wsUrl;
  try {
    wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Chrome did not start")), 20_000);
      child.stderr.on("data", (d) => {
        log += d;
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(log);
        if (m) { clearTimeout(timer); resolve(m[1]); }
      });
      child.once("error", (e) => { clearTimeout(timer); reject(new Error(`Chrome could not be started: ${e.message}`)); });
      child.once("exit", () => { clearTimeout(timer); reject(new Error("Chrome exited early")); });
    });
  } catch (e) { abandon(); throw e; }
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const conn = new Conn(ws);
  const version = await conn.send("Browser.getVersion");
  const browser = {
    pages: new Set(), conn, version: version.product, userAgent: version.userAgent, userDataDir, chromeLog: () => log,
    /** A new isolated "device": its own cookies, localStorage, IndexedDB, caches and service workers. */
    async newContext(opts = {}) {
      // Chrome refuses Web Push in an isolated (incognito-like) context: pushManager.subscribe fails with "permission denied" even
      // when Notification.permission is "granted". `defaultContext: true` uses this Chrome instance's own (temporary) profile instead; its site data
      // for the origin is cleared again when the page is closed.
      if (opts.defaultContext) return openPage(browser, undefined, opts);
      const { browserContextId } = await conn.send("Target.createBrowserContext", { disposeOnDetach: false });
      return openPage(browser, browserContextId, opts);
    },
    async close() {
      try { await conn.send("Browser.close"); } catch { /* already gone */ }
      await new Promise((r) => { if (child.exitCode !== null) r(); else { child.once("exit", r); setTimeout(r, 5000); } });
      try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* best effort */ }
    },
  };
  return browser;
}

// In-page helpers: roles and accessible names as a user (or a screen reader) would see them, not CSS selectors.
const PAGE_HELPERS = String.raw`(() => {
  if (window.__e2e) return;
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const hiddenByAria = (el) => !!el.closest("[aria-hidden='true']");
  function textOf(node) {
    let out = "";
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeType === 1) {
        if (c.getAttribute("aria-hidden") === "true") continue;
        const st = getComputedStyle(c);
        if (st.display === "none" || st.visibility === "hidden") continue;
        out += " " + textOf(c) + " ";
      }
    }
    return out;
  }
  const IMPLICIT = { button: "button", a: "link", h1: "heading", h2: "heading", h3: "heading", h4: "heading", textarea: "textbox", select: "combobox",
    nav: "navigation", main: "main", ul: "list", ol: "list", li: "listitem", dialog: "dialog", aside: "complementary", table: "table", form: "form", p: "paragraph", img: "img" };
  function roleOf(el) {
    const explicit = (el.getAttribute("role") || "").split(" ")[0];
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === "input") {
      const t = (el.getAttribute("type") || "text").toLowerCase();
      if (t === "checkbox") return "checkbox";
      if (t === "radio") return "radio";
      if (t === "button" || t === "submit") return "button";
      if (["text", "email", "search", "tel", "url", "password", "number"].includes(t)) return "textbox";
      return null; // date, time, datetime-local, file: found with byLabel
    }
    if (tag === "a") return el.hasAttribute("href") ? "link" : null;
    if (tag === "section") return el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby") ? "region" : null;
    return IMPLICIT[tag] || null;
  }
  function nameOf(el) {
    const by = el.getAttribute("aria-labelledby");
    if (by) return norm(by.split(/\s+/).map((id) => { const n = document.getElementById(id); return n ? textOf(n) : ""; }).join(" "));
    const al = el.getAttribute("aria-label");
    if (al) return norm(al);
    const tag = el.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") {
      if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) return norm(textOf(l)); }
      const wrap = el.closest("label");
      if (wrap) return norm(textOf(wrap));
      const t = (el.getAttribute("type") || "").toLowerCase();
      if (t === "submit" || t === "button") return norm(el.value);
      return norm(el.getAttribute("placeholder") || el.getAttribute("title") || "");
    }
    if (tag === "img") return norm(el.getAttribute("alt"));
    if (tag === "section" || tag === "dialog" || tag === "form") return "";
    return norm(textOf(el)) || norm(el.getAttribute("title"));
  }
  function isRendered(el) {
    if (hiddenByAria(el) || el.closest("[inert]") || el.closest("[hidden]")) return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const st = getComputedStyle(n);
      if (st.display === "none" || st.visibility === "hidden") return false;
    }
    return true;
  }
  function matcher(name) {
    if (name === undefined || name === null) return () => true;
    if (typeof name === "object" && name.re) { const re = new RegExp(name.re, name.flags || "i"); return (n) => re.test(n); }
    const want = norm(name).toLowerCase();
    return (n) => n.toLowerCase() === want;
  }
  function all(role, name) {
    const ok = matcher(name);
    return [...document.querySelectorAll("*")].filter((el) => roleOf(el) === role && isRendered(el) && ok(nameOf(el)));
  }
  function byLabel(name) {
    const ok = matcher(name);
    return [...document.querySelectorAll("input, textarea, select")].filter((el) => isRendered(el) && ok(nameOf(el)));
  }
  function rectOf(el) {
    // Hidden-but-focusable radios and checkboxes are operated through the label that is on screen.
    const target = el.tagName === "INPUT" && ["radio", "checkbox"].includes(el.type) && el.getBoundingClientRect().width < 4 ? (el.closest("label") || el) : el;
    target.scrollIntoView({ block: "center", inline: "center" });
    const r = target.getBoundingClientRect();
    return { target, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }
  window.__e2e = { norm, textOf, roleOf, nameOf, isRendered, all, byLabel, rectOf,
    describe: (el) => ({ role: roleOf(el), name: nameOf(el), tag: el.tagName.toLowerCase() }),
    names: (role) => [...document.querySelectorAll("*")].filter((el) => roleOf(el) === role && isRendered(el)).map(nameOf),
  };
})();`;

const KEYS = { Enter: { code: "Enter", vk: 13, text: "\r" }, Tab: { code: "Tab", vk: 9 }, Escape: { code: "Escape", vk: 27 }, ArrowDown: { code: "ArrowDown", vk: 40 },
  ArrowUp: { code: "ArrowUp", vk: 38 }, ArrowRight: { code: "ArrowRight", vk: 39 }, ArrowLeft: { code: "ArrowLeft", vk: 37 }, " ": { code: "Space", vk: 32, text: " " } };

async function openPage(browser, browserContextId, { origin, grant = [], url = "about:blank", onConsole, defaultContext = false } = {}) {
  const { conn } = browser;
  if (origin && grant.length) await conn.send("Browser.grantPermissions", { origin, permissions: grant, browserContextId });
  const { targetId } = await conn.send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await conn.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (m, p) => conn.send(m, p, sessionId);

  const page = {
    targetId, browserContextId, sessionId, send,
    requests: [], consoleErrors: [], cspViolations: [], pageErrors: [], otpMocked: 0, downloads: [],
    async close() {
      browser.pages.delete(page);
      await conn.send("Target.closeTarget", { targetId }).catch(() => undefined);
      if (defaultContext) {
        if (origin) await conn.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" }).catch(() => undefined);
        await conn.send("Browser.resetPermissions", {}).catch(() => undefined);
      } else await conn.send("Target.disposeBrowserContext", { browserContextId }).catch(() => undefined);
    },
  };

  browser.pages.add(page);
  conn.on((d) => {
    if (d.sessionId !== sessionId) return;
    const p = d.params;
    switch (d.method) {
      case "Network.requestWillBeSent": {
        const u = new URL(p.request.url);
        page.requests.push({ t: Date.now(), method: p.request.method, origin: u.origin, path: u.pathname, search: u.search ? "?…" : "", type: p.type, id: p.requestId });
        break;
      }
      case "Network.responseReceived": { const r = page.requests.find((x) => x.id === p.requestId); if (r) r.status = p.response.status; break; }
      case "Network.loadingFailed": { const r = page.requests.find((x) => x.id === p.requestId); if (r) r.failed = p.errorText; break; }
      case "Runtime.consoleAPICalled":
        if (p.type === "error") page.consoleErrors.push(p.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
        break;
      case "Runtime.exceptionThrown": page.pageErrors.push((p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).slice(0, 300)); break;
      case "Log.entryAdded":
        if (p.entry.level === "error") page.consoleErrors.push(`[${p.entry.source}] ${p.entry.text}`.slice(0, 300));
        break;
      case "Fetch.requestPaused": {
        // Sign-in emails are never really sent: the request that would send one is answered here.
        const origin = page.currentOrigin ?? "*";
        const preflight = p.request.method === "OPTIONS";
        if (!preflight) page.otpMocked++;
        conn.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: preflight ? 204 : 200, responseHeaders: [
          { name: "Content-Type", value: "application/json" }, { name: "Access-Control-Allow-Origin", value: origin },
          { name: "Access-Control-Allow-Headers", value: "*" }, { name: "Access-Control-Allow-Methods", value: "POST, OPTIONS" }, { name: "Access-Control-Allow-Credentials", value: "true" }],
          body: Buffer.from(preflight ? "" : "{}").toString("base64") }, sessionId);
        break;
      }
      case "Page.downloadWillBegin": page.downloads.push({ name: p.suggestedFilename, url: p.url.slice(0, 60) }); break;
      default:
    }
  });

  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Log.enable"); await send("DOM.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_HELPERS });
  // CSP violations are reported as console errors by Chrome ("Refused to ..."); also count the DOM event.
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `document.addEventListener("securitypolicyviolation", (e) => { (window.__csp ||= []).push(e.violatedDirective + " " + e.blockedURI); });` });

  Object.assign(page, {
    async goto(u, { wait = "load", timeout = 20_000 } = {}) {
      page.currentOrigin = new URL(u).origin;
      const loaded = new Promise((resolve) => {
        const handler = (d) => { if (d.sessionId === sessionId && d.method === "Page.loadEventFired") resolve(); };
        conn.on(handler);
      });
      await send("Page.navigate", { url: u });
      await Promise.race([loaded, sleep(timeout).then(() => { throw new Error(`load timeout for ${bareUrl(u)}`); })]);
      if (wait === "app") await page.waitFor(`!!document.querySelector("main, .page")`, { message: "app shell rendered" });
    },
    async reload() { const loaded = new Promise((resolve) => conn.on((d) => { if (d.sessionId === sessionId && d.method === "Page.loadEventFired") resolve(); })); await send("Page.reload"); await Promise.race([loaded, sleep(20_000)]); },
    async eval(expr, { awaitPromise = true } = {}) {
      const r = await send("Runtime.evaluate", { expression: typeof expr === "function" ? `(${expr})()` : expr, awaitPromise, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
      return r.result.value;
    },
    async waitFor(expr, { timeout = 10_000, interval = 100, message } = {}) {
      const end = Date.now() + timeout;
      let last;
      while (Date.now() < end) {
        try { last = await page.eval(expr); if (last) return last; } catch (e) { last = e.message; }
        await sleep(interval);
      }
      throw new Error(`timeout after ${timeout} ms waiting for: ${message ?? expr}${last && typeof last === "string" ? ` (last: ${last.slice(0, 120)})` : ""}`);
    },
    text: () => page.eval("document.body.innerText"),
    async hasText(t) { return (await page.text()).includes(t); },
    waitForText: (t, o) => page.waitFor(`document.body.innerText.includes(${JSON.stringify(t)})`, { message: `text "${t}"`, ...o }),
    waitForNoText: (t, o) => page.waitFor(`!document.body.innerText.includes(${JSON.stringify(t)})`, { message: `text "${t}" to disappear`, ...o }),
    nameArg: (name) => JSON.stringify(name instanceof RegExp ? { re: name.source, flags: name.flags } : name),
    count: (role, name) => page.eval(`__e2e.all(${JSON.stringify(role)}, ${page.nameArg(name)}).length`),
    exists: async (role, name) => (await page.count(role, name)) > 0,
    waitForRole: (role, name, o) => page.waitFor(`__e2e.all(${JSON.stringify(role)}, ${page.nameArg(name)}).length > 0`, { message: `${role} "${name}"`, ...o }),
    waitForNoRole: (role, name, o) => page.waitFor(`__e2e.all(${JSON.stringify(role)}, ${page.nameArg(name)}).length === 0`, { message: `no ${role} "${name}"`, ...o }),
    names: (role) => page.eval(`__e2e.names(${JSON.stringify(role)})`),

    /** Real mouse click at the centre of the element; fails if something else covers that point. */
    async click(role, name, { index = 0 } = {}) {
      await page.waitForRole(role, name, { timeout: 8000 });
      const pos = await page.eval(`(() => { const el = __e2e.all(${JSON.stringify(role)}, ${page.nameArg(name)})[${index}]; const r = __e2e.rectOf(el);
        const top = document.elementFromPoint(r.x, r.y); const hit = top && (r.target === top || r.target.contains(top) || top.contains(r.target));
        return { x: r.x, y: r.y, hit, covered: hit ? null : (top ? top.tagName + "." + (top.className || "") : "nothing"), disabled: !!(el.disabled || el.getAttribute("aria-disabled") === "true") }; })()`);
      if (pos.disabled) throw new Error(`${role} "${name}" is disabled`);
      if (!pos.hit) throw new Error(`${role} "${name}" is covered by ${pos.covered}`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pos.x, y: pos.y });
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: pos.x, y: pos.y, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pos.x, y: pos.y, button: "left", clickCount: 1 });
    },
    isDisabled: (role, name) => page.eval(`(() => { const el = __e2e.all(${JSON.stringify(role)}, ${page.nameArg(name)})[0]; return el ? !!(el.disabled || el.getAttribute("aria-disabled") === "true") : null; })()`),
    attr: (role, name, a) => page.eval(`__e2e.all(${JSON.stringify(role)}, ${page.nameArg(name)})[0]?.getAttribute(${JSON.stringify(a)}) ?? null`),
    checked: (role, name) => page.eval(`(() => { const el = __e2e.all(${JSON.stringify(role)}, ${page.nameArg(name)})[0]; return el ? el.checked : null; })()`),

    /** Focuses a field found by its label and replaces its content with typed text (a real input event per insert). */
    async type(name, text, { by = "label" } = {}) {
      await page.waitFor(`__e2e.byLabel(${page.nameArg(name)}).length > 0`, { message: `field "${name}"` });
      await page.eval(`(() => { const el = __e2e.byLabel(${page.nameArg(name)})[0]; el.scrollIntoView({ block: "center" }); el.focus(); el.select?.(); })()`);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      if (text) await send("Input.insertText", { text });
    },
    /** For date, time and datetime-local inputs, which cannot be typed into reliably: sets the value the way a picker would. */
    async setValue(name, value) {
      await page.waitFor(`__e2e.byLabel(${page.nameArg(name)}).length > 0`, { message: `field "${name}"` });
      await page.eval(`(() => { const el = __e2e.byLabel(${page.nameArg(name)})[0]; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    },
    fieldValue: (name) => page.eval(`__e2e.byLabel(${page.nameArg(name)})[0]?.value ?? null`),
    async press(key) {
      const k = KEYS[key] ?? { code: key, vk: key.toUpperCase().charCodeAt(0) };
      await send("Input.dispatchKeyEvent", { type: "keyDown", key, code: k.code, windowsVirtualKeyCode: k.vk, ...(k.text ? { text: k.text } : {}) });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key, code: k.code, windowsVirtualKeyCode: k.vk });
    },
    async uploadFile(name, path) {
      const { root } = await send("DOM.getDocument", { depth: 0 });
      const { result } = await send("Runtime.evaluate", { expression: `(() => [...document.querySelectorAll('input[type=file]')][0])()` });
      const { nodeId } = await send("DOM.requestNode", { objectId: result.objectId });
      await send("DOM.setFileInputFiles", { files: [path], nodeId });
      void root; void name;
    },
    async screenshot(path) {
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      writeFileSync(path, Buffer.from(data, "base64"));
    },
    async pdf(path) {
      const { data } = await send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
      writeFileSync(path, Buffer.from(data, "base64"));
      return Buffer.from(data, "base64").length;
    },
    async setOffline(offline) {
      await send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    },
    async mockOtpRequests() {
      await send("Fetch.enable", { patterns: [{ urlPattern: "*/auth/v1/otp*", requestStage: "Request" }] });
    },
    async emulateMedia(media, features = []) { await send("Emulation.setEmulatedMedia", { media, features }); },
    async setViewport(width, height, mobile = true) { await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile }); },
    async allowDownloads(dir) { await conn.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir, browserContextId, eventsEnabled: true }); },
    requestsSince: (mark) => page.requests.slice(mark),
    mark: () => page.requests.length,
    cspSeen: () => page.eval(`window.__csp ?? []`),
  });
  if (url !== "about:blank") await page.goto(url);
  return page;
}

export { sleep };
