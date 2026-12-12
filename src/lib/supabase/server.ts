import "server-only";
import { createClient } from "@supabase/supabase-js";

// Service-role client: bypasses RLS, so every query must check ownership itself.
// Server only. The browser never sees this key.
export const db = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
