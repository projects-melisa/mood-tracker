import { afterEach, describe, expect, it, vi } from "vitest";

const createClient = vi.fn((_url: string, _key: string, _opts: unknown) => ({ auth: {} }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

async function load(env: { url?: string; key?: string }) {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", env.url ?? "");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", env.key ?? "");
  return import("../../../src/lib/supabase");
}

afterEach(() => { vi.unstubAllEnvs(); createClient.mockClear(); });

describe("supabase client", () => {
  it.each([
    ["both empty", {}],
    ["no key", { url: "https://x.supabase.co" }],
    ["no url", { key: "sb_publishable_x" }],
    ["a url that is not http(s)", { url: "not a url", key: "sb_publishable_x" }],
  ])("local-only mode when configuration is incomplete: %s", async (_name, env) => {
    const m = await load(env);
    expect(m.isServerConfigured).toBe(false);
    expect(m.getSupabase()).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("creates one client with the options the architecture requires (§3.1)", async () => {
    const m = await load({ url: "https://x.supabase.co", key: "sb_publishable_x" });
    expect(m.isServerConfigured).toBe(true);
    const a = m.getSupabase();
    expect(a).not.toBeNull();
    expect(m.getSupabase()).toBe(a);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith("https://x.supabase.co", "sb_publishable_x", {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "rasa.auth" },
    });
  });
});
