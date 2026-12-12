import "server-only";
import { createClient } from "@supabase/supabase-js";

// Service-role client: bypasses RLS, so every query must check ownership itself.
// Server only. The browser never sees this key.
export function db() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set. Add your Supabase secret key to .env.local and restart the server.");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
