// Local servers for the e2e run: the API (scripts/dev-api.ts, port 8787) and a static server for dist/ that behaves like
// Vercel for this app: the headers from vercel.json (CSP etc.), /api proxied to the local API, SPA fallback.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { extname, join, normalize } from "node:path";

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".map": "application/json" };

export function vercelHeaders(root) {
  const cfg = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
  const rules = cfg.headers.map((h) => ({ source: new RegExp(`^${h.source.replace(/\(\.\*\)/g, ".*")}$`), headers: h.headers }));
  return (pathname) => Object.fromEntries(rules.filter((r) => r.source.test(pathname)).flatMap((r) => r.headers.map((h) => [h.key, h.value])));
}

/** `blankPage` serves /__e2e/blank.html (an empty page on the app's origin) so tests can seed IndexedDB before the app runs. */
export function startStatic({ root, port, apiPort = 8787, headers = true }) {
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
    if (!file.startsWith(dist)) { res.writeHead(403); res.end(); return; }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html"); // SPA fallback
    const isIndex = file === join(dist, "index.html");
    res.writeHead(200, {
      "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
      ...headersFor(isIndex ? "/" : url.pathname),
    });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({
      port, origin: `http://localhost:${port}`,
      stop: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
    }));
  });
}

export async function startApi({ root, port = 8787 }) {
  const child = spawn("node", ["scripts/dev-api.ts"], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (d) => { output += d; });
  child.stderr.on("data", (d) => { output += d; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
    if (child.exitCode !== null) throw new Error(`API exited early: ${output.slice(0, 300)}`);
  }
  return { port, origin: `http://127.0.0.1:${port}`, logs: () => output, stop: () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) { r(); return; } child.once("exit", () => r()); child.kill(); }) };
}
