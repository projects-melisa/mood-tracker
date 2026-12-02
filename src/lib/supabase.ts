// Contract stub (ARCHITECTURE.md §7.2). t06 replaces the bodies; signatures are frozen.
import type { SupabaseClient } from "@supabase/supabase-js";

/** null when VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY are empty: the app runs in local-only mode. */
export function getSupabase(): SupabaseClient | null {
  throw new Error("not implemented");
}
export const isServerConfigured: boolean = false;
