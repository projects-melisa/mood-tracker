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

  it("issues an 8-digit code valid for 10 minutes, one email per minute (appsec F1)", () => {
    const email = section("auth.email");
    expect(email).toMatch(/^otp_length = 8$/m);
    expect(email).toMatch(/^otp_expiry = 600$/m);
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
    expect(html).toContain("10 menit");
    expect(html).toContain("10 minutes");
  });

  it("no template hard-codes a code length or the old 15 minute expiry", () => {
    for (const name of ["magic_link", "confirmation", "email_change"]) {
      const html = read(`supabase/templates/${name}.html`);
      expect(html, name).not.toMatch(/\b[68][- ]?(digit|angka)/i);
      expect(html, name).not.toMatch(/15 (menit|minutes)/);
    }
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

  // The linked project is production (DEPLOY 4.2): exact https origin, no wildcard (appsec F10), no localhost.
  it("points sign-in links at the exact production origin only", () => {
    const auth = section("auth");
    const site = auth.match(/^site_url = "([^"]+)"$/m)?.[1] ?? "";
    expect(site).toMatch(/^https:\/\/[a-z0-9.-]+$/);
    // The site itself (email links) and the return from Google (D29), nothing else.
    expect(auth).toContain(`additional_redirect_urls = ["${site}/", "${site}/?auth=oauth"]`);
    expect(auth.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n")).not.toMatch(/localhost|127\.0\.0\.1|\*/);
    expect(auth).toMatch(/^jwt_expiry = 3600$/m);
  });

  // D19: Rasa signs in with an emailed code or link only; password login is refused by an access token hook.
  it("hardens passwords and MFA, and registers the access token hook", () => {
    const auth = section("auth");
    expect(auth).toMatch(/^minimum_password_length = 12$/m);
    expect(section("auth.email")).toMatch(/^secure_password_change = true$/m);
    expect(section("auth.email")).toMatch(/^double_confirm_changes = true$/m);
    expect(section("auth.email")).toMatch(/^enable_confirmations = true$/m);
    const totp = section("auth.mfa.totp");
    expect(totp).toMatch(/^enroll_enabled = false$/m);
    expect(totp).toMatch(/^verify_enabled = false$/m);
    expect(section("auth.hook.custom_access_token")).toMatch(/^enabled = true$/m);
    expect(section("auth.hook.custom_access_token")).toContain('uri = "pg-functions://postgres/private/custom_access_token_hook"');
  });

  // D29: Google through Supabase Auth, with its credentials from the environment only and the nonce check left on.
  it("turns Google on with secrets from the environment, never in the file", () => {
    const google = section("auth.external.google");
    expect(google).toMatch(/^enabled = true$/m);
    expect(google).toContain('client_id = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"');
    expect(google).toContain('secret = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)"');
    expect(google).toMatch(/^skip_nonce_check = false$/m);
  });

  it("exposes only the public schema through the Data API (no GraphQL, appsec F11.2)", () => {
    expect(section("api")).toMatch(/^schemas = \["public"\]$/m);
  });

  it("the hook migration rejects password sign-ins and passes everything else through", () => {
    const sql = read("supabase/migrations/20261203000502_auth_hook_and_hardening.sql");
    expect(sql).toContain("event->>'authentication_method' = 'password'");
    expect(sql).toContain("grant execute on function private.custom_access_token_hook(jsonb) to supabase_auth_admin");
    expect(sql).toMatch(/revoke all on function private\.custom_access_token_hook\(jsonb\) from public, anon, authenticated/);
  });
});

describe("dev tooling listens on this machine only (appsec F9)", () => {
  it("scripts/dev-api.ts binds 127.0.0.1, because it loads the project's real keys", () => {
    expect(read("scripts/dev-api.ts")).toMatch(/hostname: "127\.0\.0\.1"/);
  });

  it("scripts/dev.mjs starts vite without --host unless --lan is passed", () => {
    const src = read("scripts/dev.mjs");
    expect(src).not.toMatch(/\["vite", "--host"\]/);
    expect(src).toMatch(/process\.argv\.includes\("--lan"\)/);
    expect(src).toMatch(/lan \? \["--host"\] : \[\]/);
  });
});
