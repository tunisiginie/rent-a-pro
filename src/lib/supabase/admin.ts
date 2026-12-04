import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/supabase/env";

/**
 * Service-role Supabase client. BYPASSES Row Level Security.
 * Use ONLY in trusted server contexts (webhooks, admin actions) and never
 * expose the service-role key to the browser.
 */
export function createAdminClient() {
  return createClient(
    SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
