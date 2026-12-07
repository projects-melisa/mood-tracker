import { describe, expect, it } from "vitest";
import { precacheUrls, precacheVersion, stampServiceWorker } from "../../../vite.config";

describe("precacheUrls", () => {
  const dist = [
    "index.html", "sw.js", "manifest.webmanifest", "icons/icon-192.png", "icons/badge-96.png", "icons/icon.svg",
    "assets/index-abc123.js", "assets/index-abc123.css", "assets/index-abc123.js.map",
    "assets/atkinson-hyperlegible-next-latin-wght-normal-HASH.woff2", "assets/atkinson-hyperlegible-next-latin-ext-wght-normal-HASH.woff2",
    "assets/young-serif-latin-400-normal-HASH.woff2", "assets/young-serif-latin-400-normal-HASH.woff", "fonts/OFL-YoungSerif.txt", "robots.txt",
    "assets/atkinson-hyperlegible-next-latin-400-normal-HASH.woff", "assets/atkinson-hyperlegible-next-latin-700-normal-HASH.woff",
    "assets/atkinson-hyperlegible-next-latin-ext-400-normal-HASH.woff", "assets/atkinson-hyperlegible-next-latin-ext-700-normal-HASH.woff",
    "assets/young-serif-latin-ext-400-normal-HASH.woff", "assets/atkinson-hyperlegible-next-cyrillic-400-normal-HASH.woff",
  ];

  it("lists the shell, the hashed code and style, the icons, and only the Latin fonts", () => {
    expect(precacheUrls(dist)).toEqual([
      "/assets/atkinson-hyperlegible-next-latin-400-normal-HASH.woff",
      "/assets/atkinson-hyperlegible-next-latin-700-normal-HASH.woff",
      "/assets/atkinson-hyperlegible-next-latin-ext-400-normal-HASH.woff",
      "/assets/atkinson-hyperlegible-next-latin-ext-700-normal-HASH.woff",
      "/assets/atkinson-hyperlegible-next-latin-wght-normal-HASH.woff2",
      "/assets/index-abc123.css",
      "/assets/index-abc123.js",
      "/assets/young-serif-latin-400-normal-HASH.woff",
      "/assets/young-serif-latin-400-normal-HASH.woff2",
      "/icons/badge-96.png",
      "/icons/icon-192.png",
      "/icons/icon.svg",
      "/index.html",
      "/manifest.webmanifest",
    ]);
  });

  // D32: the five static .woff files the PDF report embeds are precached so a report can be made offline: Atkinson 400 and 700 with
  // their latin-ext subsets (for Ł, ş, ğ, Đ), and Young Serif's Latin file. Young Serif's latin-ext and other scripts are not.
  it("lists the PDF report's five .woff fonts and no other .woff", () => {
    const woff = precacheUrls(dist).filter((u) => u.endsWith(".woff"));
    expect(woff).toEqual([
      "/assets/atkinson-hyperlegible-next-latin-400-normal-HASH.woff",
      "/assets/atkinson-hyperlegible-next-latin-700-normal-HASH.woff",
      "/assets/atkinson-hyperlegible-next-latin-ext-400-normal-HASH.woff",
      "/assets/atkinson-hyperlegible-next-latin-ext-700-normal-HASH.woff",
      "/assets/young-serif-latin-400-normal-HASH.woff",
    ]);
  });

  it("never lists the worker itself, source maps, or licence text", () => {
    const urls = precacheUrls(dist);
    expect(urls).not.toContain("/sw.js");
    expect(urls.some((u) => u.endsWith(".map") || u.endsWith(".txt"))).toBe(false);
  });

  it("is stable for any input order", () => {
    expect(precacheUrls([...dist].reverse())).toEqual(precacheUrls(dist));
  });
});

describe("precacheVersion", () => {
  const files = [{ url: "/index.html", content: "<html>1</html>" }, { url: "/assets/a-1.js", content: "a" }];
  const sw = "const VERSION = \"dev\";";

  it("is deterministic and independent of file order", () => {
    expect(precacheVersion(files, sw)).toBe(precacheVersion([...files].reverse(), sw));
    expect(precacheVersion(files, sw)).toMatch(/^[0-9a-f]{12}$/);
  });
  it("changes when any file's content changes, even at the same url", () => {
    const edited = [{ ...files[0], content: "<html>2</html>" }, files[1]];
    expect(precacheVersion(edited, sw)).not.toBe(precacheVersion(files, sw));
  });
  it("changes when a file is added or the worker changes", () => {
    expect(precacheVersion([...files, { url: "/icons/x.png", content: "x" }], sw)).not.toBe(precacheVersion(files, sw));
    expect(precacheVersion(files, `${sw} // v2`)).not.toBe(precacheVersion(files, sw));
  });
});

describe("stampServiceWorker", () => {
  const template = "// head\nconst VERSION = \"dev\";\nconst PRECACHE = [];\nrest();\n";

  it("writes the version and the list, and leaves the rest alone", () => {
    const out = stampServiceWorker(template, ["/index.html", "/assets/a-1.js"], "9f8e7d6c5b4a");
    expect(out).toBe("// head\nconst VERSION = \"9f8e7d6c5b4a\";\nconst PRECACHE = [\"/index.html\",\"/assets/a-1.js\"];\nrest();\n");
  });
  it("throws if the worker lost a line the build depends on", () => {
    expect(() => stampServiceWorker("const PRECACHE = [];", [], "v")).toThrow(/VERSION/);
    expect(() => stampServiceWorker("const VERSION = \"dev\";", [], "v")).toThrow(/PRECACHE/);
  });
  it("a '$' in a url is not treated as a replacement pattern", () => {
    expect(stampServiceWorker(template, ["/a$&b.js"], "v")).toContain('["/a$&b.js"]');
  });
});
