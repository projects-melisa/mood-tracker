import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
const vercel = JSON.parse(read("vercel.json"));
type Header = { key: string; value: string };
const headersFor = (source: string): Header[] => vercel.headers.find((h: { source: string }) => h.source === source).headers;
const header = (source: string, key: string) => headersFor(source).find((h) => h.key === key)?.value;

describe("vercel.json (ARCHITECTURE.md §4.5)", () => {
  it("builds the Vite app and runs the function in Singapore", () => {
    expect(vercel.framework).toBe("vite");
    expect(vercel.outputDirectory).toBe("dist");
    expect(vercel.regions).toEqual(["sin1"]);
    expect(vercel.functions["api/index.ts"].maxDuration).toBe(60);
  });

  it("rewrites every /api path to the single function with the original path as __path", () => {
    expect(vercel.rewrites).toEqual([{ source: "/api/:path*", destination: "/api?__path=:path*" }]);
  });

  it("sends the security headers on every route", () => {
    expect(header("/(.*)", "Strict-Transport-Security")).toBe("max-age=63072000; includeSubDomains");
    expect(header("/(.*)", "X-Content-Type-Options")).toBe("nosniff");
    expect(header("/(.*)", "Referrer-Policy")).toBe("no-referrer");
    expect(header("/(.*)", "X-Frame-Options")).toBe("DENY");
    expect(header("/(.*)", "Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(header("/(.*)", "Permissions-Policy")).toContain("camera=()");
  });

  it("has a CSP with no third-party origin except the Supabase project", () => {
    const csp = header("/(.*)", "Content-Security-Policy")!;
    const d = Object.fromEntries(csp.split(";").map((x) => x.trim().split(/\s+(.*)/s).slice(0, 2)));
    expect(d["default-src"]).toBe("'self'");
    expect(d["script-src"]).toBe("'self'");
    expect(d["connect-src"]).toBe("'self' https://ahwjgotjsmiiegetmpsy.supabase.co");
    expect(d["frame-ancestors"]).toBe("'none'");
    expect(d["object-src"]).toBe("'none'");
    expect(d["base-uri"]).toBe("'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toMatch(/wss:|unsafe-/);
    const origins = csp.match(/https?:\/\/[^\s;]+/g);
    expect(origins).toEqual(["https://ahwjgotjsmiiegetmpsy.supabase.co"]);
  });

  it("never caches the service worker and caches hashed assets forever", () => {
    expect(header("/sw.js", "Cache-Control")).toBe("no-cache");
    expect(header("/assets/(.*)", "Cache-Control")).toBe("public, max-age=31536000, immutable");
  });
});

describe("Supabase auth config and email templates (PR-18)", () => {
  const config = read("supabase/config.toml");
  const section = (name: string) => new RegExp(`^\\[${name.replace(/\./g, "\\.")}\\]\\n((?:(?!\\[).*\\n?)*)`, "m").exec(config)?.[1] ?? "";

  it("issues a 6-digit code valid for 15 minutes, one email per minute", () => {
    const email = section("auth.email");
    expect(email).toMatch(/^otp_length = 6$/m);
    expect(email).toMatch(/^otp_expiry = 900$/m);
    expect(email).toMatch(/^max_frequency = "60s"$/m);
    expect(email).toMatch(/^enable_signup = true$/m);
  });

  it("sends the same code-and-link template for sign-in, sign-up and email change", () => {
    for (const name of ["magic_link", "confirmation", "email_change"]) {
      const s = section(`auth.email.template.${name}`);
      expect(s, name).toContain(`content_path = "./supabase/templates/${name}.html"`);
      expect(s, name).toMatch(/^subject = ".+"$/m);
    }
  });

  it.each(["magic_link", "confirmation"])("%s.html carries the code and a token_hash sign-in link", (name) => {
    const html = read(`supabase/templates/${name}.html`);
    expect(html).toContain("{{ .Token }}");
    expect(html).toContain("{{ .TokenHash }}");
    expect(html).toContain("{{ .RedirectTo }}?auth=link&amp;token_hash={{ .TokenHash }}&amp;type=email");
    expect(html).toContain("15 menit");
    expect(html).toContain("15 minutes");
  });

  it("email_change.html carries the code and an email_change token_hash link", () => {
    const html = read("supabase/templates/email_change.html");
    expect(html).toContain("{{ .Token }}");
    expect(html).toContain("token_hash={{ .TokenHash }}&amp;type=email_change");
  });

  it("subjects and bodies never mention mood or feelings", () => {
    const subjects = [...config.matchAll(/^subject = "(.*)"$/gm)].map((m) => m[1]);
    expect(subjects.length).toBe(3);
    const everything = [...subjects, ...["magic_link", "confirmation", "email_change"].map((n) => read(`supabase/templates/${n}.html`))].join("\n").toLowerCase();
    expect(everything).not.toMatch(/mood|suasana hati|perasaan|feeling|emosi|emotion|mental|kesehatan|health/);
  });

  it("allows the local dev origins as redirect targets", () => {
    const auth = section("auth");
    expect(auth).toContain('additional_redirect_urls = ["http://localhost:5173/", "http://localhost:4173/"]');
    expect(auth).toMatch(/^jwt_expiry = 3600$/m);
  });
});
