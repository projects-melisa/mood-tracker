// Local servers for the e2e run: the API (scripts/dev-api.ts, on a random free port) and a static server for dist/ that behaves like
// Vercel for this app: the headers from vercel.json (CSP etc.), /api proxied to the local API, SPA fallback.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { createServer as createNetServer } from "node:net";
import { extname, join, normalize, sep } from "node:path";

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".map": "application/json" };

export function vercelHeaders(root) {
  const cfg = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
  const rules = cfg.headers.map((h) => ({ source: new RegExp(`^${h.source.replace(/\(\.\*\)/g, ".*")}$`), headers: h.headers }));
  return (pathname) => Object.fromEntries(rules.filter((r) => r.source.test(pathname)).flatMap((r) => r.headers.map((h) => [h.key, h.value])));
}

/** `blankPage` serves /__e2e/blank.html (an empty page on the app's origin) so tests can seed IndexedDB before the app runs. */
export function startStatic({ root, port, apiPort, headers = true }) {
  if (!apiPort) throw new Error("startStatic needs the port of the API of this run");
  const dist = join(root, "dist");
  const headersFor = headers ? vercelHeaders(root) : () => ({});
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
      const proxied = httpRequest({ host: "127.0.0.1", port: apiPort, method: req.method, path: req.url, headers: req.headers }, (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      });
      proxied.on("error", () => { res.writeHead(502); res.end("api down"); });
      req.pipe(proxied);
      return;
    }
    if (url.pathname === "/__e2e/blank.html") {
      res.writeHead(200, { "Content-Type": MIME[".html"] });
      res.end("<!doctype html><title>blank</title><body>blank</body>");
      return;
    }
    let file = normalize(join(dist, decodeURIComponent(url.pathname)));
    if (file !== dist && !file.startsWith(dist + sep)) { res.writeHead(403); res.end(); return; }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html"); // SPA fallback
    const isIndex = file === join(dist, "index.html");
    res.writeHead(200, {
      "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
      ...headersFor(isIndex ? "/" : url.pathname),
    });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once("error", (e) => reject(e.code === "EADDRINUSE" ? new Error(`port ${port} is already in use: stop whatever holds it (or set E2E_PORT); this run will not talk to a server it did not start`) : e));
    server.listen(port, "127.0.0.1", () => resolve({
      port, origin: `http://localhost:${port}`,
      stop: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
    }));
  });
}

/** A TCP port nobody listens on right now (asked from the OS, so it is random). */
export function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}

/**
 * The API of this run (scripts/dev-api.ts) on a random free port. It only counts as started when the process we spawned says
 * that it listens on that port and is still alive afterwards, so a server left over from an earlier run can never be mistaken for it.
 */
export async function startApi({ root, port } = {}) {
  port ??= await freePort();
  const child = spawn("node", ["scripts/dev-api.ts"], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const listening = new Promise((resolve) => {
    const seen = () => { if (output.includes(`rasa api on http://127.0.0.1:${port}`)) resolve(true); };
    child.stdout.on("data", (d) => { output += d; seen(); });
    child.stderr.on("data", (d) => { output += d; });
    child.once("exit", () => resolve(false));
  });
  const stop = () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) { r(); return; } child.once("exit", () => r()); child.kill(); });
  const fail = async (why) => { await stop(); throw new Error(`${why}; API output: ${output.slice(0, 300).replace(/\s+/g, " ")}`); };
  const up = await Promise.race([listening, new Promise((r) => setTimeout(() => r(null), 15_000))]);
  if (up !== true) await fail(up === false ? "the API exited while starting" : "the API did not report that it is listening within 15 s");
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) await fail("the API exited while starting");
    try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) await fail("the API did not answer /api/health");
  }
  if (child.exitCode !== null) await fail("the API exited right after starting");
  return { port, origin: `http://127.0.0.1:${port}`, logs: () => output, stop };
}
