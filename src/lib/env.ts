import { z } from "zod";

/**
 * Public (browser-safe) environment. The service-role key is NEVER read here; see
 * src/lib/supabase/admin.ts, which is server-only.
 */
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20).optional(),
  NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL: z.string().url().optional(),
  NEXT_PUBLIC_SITE_URL: z.string().url().optional(),
});

export type PublicEnv = z.infer<typeof publicSchema>;

export function publicEnv(): PublicEnv {
  // Each key must be referenced literally so Next can inline it into client bundles.
  return publicSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: emptyToUndefined(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
    ),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: emptyToUndefined(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
    NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL: emptyToUndefined(
      process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL,
    ),
    NEXT_PUBLIC_SITE_URL: emptyToUndefined(process.env.NEXT_PUBLIC_SITE_URL),
  });
}

export function supabaseConfigured(): boolean {
  const e = publicEnv();
  return Boolean(e.NEXT_PUBLIC_SUPABASE_URL && e.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

function emptyToUndefined(v: string | undefined): string | undefined {
  return v && v.trim() !== "" ? v : undefined;
}
