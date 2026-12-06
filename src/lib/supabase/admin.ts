import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

/**
 * Service-role client. Bypasses RLS: use ONLY in trusted server code (finalising mining results,
 * recording rewards, issuing credentials, the indexer). Never import from a Client Component;
 * `server-only` makes the build fail if you do.
 */
export function adminClient() {
  const url = publicEnv().NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
