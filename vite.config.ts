import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, posix, resolve, sep } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** URL paths (from dist/) that the service worker stores at install. */
export function precacheUrls(files: string[]): string[] {
  return files
    .map((f) => `/${f.split(sep).join(posix.sep)}`)
    .filter((url) => {
      if (url === "/sw.js" || url.endsWith(".map") || url.startsWith("/fonts/")) return false;
      if (url.endsWith(".woff2")) return /-latin-(?!ext)/.test(url); // en and id need no other script; the rest loads on demand
      // The PDF report's fonts (D32), so it can be made offline: Atkinson 400 and 700 with their latin-ext subsets, and Young Serif.
      if (url.endsWith(".woff")) return /^\/assets\/(atkinson-hyperlegible-next-latin-(ext-)?(400|700)|young-serif-latin-400)-normal-/.test(url);
      if (url.startsWith("/assets/")) return /\.(js|css)$/.test(url);
      return url === "/index.html" || url === "/manifest.webmanifest" || url.startsWith("/icons/");
    })
    .sort();
}

const VERSION_LINE = /^const VERSION = "[^"]*";$/m;
const PRECACHE_LINE = /^const PRECACHE = \[[^\]]*\];$/m;

/** Puts the version and the asset list into the service worker. Throws if sw.js lost either line, so a build cannot ship without precache. */
export function stampServiceWorker(source: string, urls: string[], version: string): string {
  if (!VERSION_LINE.test(source) || !PRECACHE_LINE.test(source)) throw new Error("rasa-precache: sw.js must keep its `const VERSION` and `const PRECACHE` lines");
  return source
    .replace(VERSION_LINE, () => `const VERSION = ${JSON.stringify(version)};`)
    .replace(PRECACHE_LINE, () => `const PRECACHE = ${JSON.stringify(urls)};`);
}

/** Changes whenever the worker or any file it precaches changes. */
export function precacheVersion(entries: { url: string; content: Uint8Array | string }[], swSource: string): string {
  const h = createHash("sha256").update(swSource);
  for (const { url, content } of [...entries].sort((a, b) => (a.url < b.url ? -1 : 1))) {
    h.update(`\n${url}\n`).update(createHash("sha256").update(content).digest());
  }
  return h.digest("hex").slice(0, 12);
}

function listFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full, base) : [full.slice(base.length + 1)];
  });
}

function rasaPrecache(): Plugin {
  let outDir = "";
  return {
    name: "rasa-precache",
    apply: "build",
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    writeBundle() {
      const swPath = join(outDir, "sw.js");
      const source = readFileSync(swPath, "utf8");
      const urls = precacheUrls(listFiles(outDir));
      const entries = urls.map((url) => ({ url, content: readFileSync(join(outDir, url)) }));
      writeFileSync(swPath, stampServiceWorker(source, urls, precacheVersion(entries, source)));
    },
  };
}

export default defineConfig({
  plugins: [react(), rasaPrecache()],
  server: { proxy: { "/api": "http://localhost:8787" } },
  preview: { proxy: { "/api": "http://localhost:8787" } },
});
