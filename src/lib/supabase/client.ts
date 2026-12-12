import { createClient as create, type SupabaseClient } from "@supabase/supabase-js";

// Browser client with the publishable key, used only for Realtime broadcast.
// RLS denies this key all table access (see supabase/schema.sql).
// One client per browser tab: every client starts its own GoTrue auth instance on the
// same storage key, which supabase-js warns about ("Multiple GoTrueClient instances").
let client: SupabaseClient | undefined;

export const createClient = () =>
  (client ??= create(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  }));
