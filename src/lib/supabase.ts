// The single Supabase client (ARCHITECTURE.md §3.1, §7.2). Signatures are frozen.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url: string = import.meta.env.VITE_SUPABASE_URL ?? "";
const key: string = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";

const isHttpUrl = (u: string) => {
  try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; }
};

/** false when VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY are empty or unusable: the app runs in local-only mode. */
export const isServerConfigured: boolean = isHttpUrl(url) && key.length > 0;

let client: SupabaseClient | undefined;

/** null in local-only mode. */
export function getSupabase(): SupabaseClient | null {
  if (!isServerConfigured) return null;
  // The app handles ?auth=link itself (src/lib/auth.ts), and the session lives in localStorage under "rasa.auth".
  client ??= createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "rasa.auth" } });
  return client;
}
