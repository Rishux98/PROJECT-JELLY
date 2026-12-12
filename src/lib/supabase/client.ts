import { createClient as create } from "@supabase/supabase-js";

// Browser client with the publishable key, used only for Realtime broadcast.
// RLS denies this key all table access (see supabase/schema.sql).
export const createClient = () =>
  create(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  });
