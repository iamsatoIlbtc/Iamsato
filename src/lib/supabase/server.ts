import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";

/** Session-aware client for Server Components, Route Handlers and Server Actions (RLS as the signed-in user). */
export async function sessionClient() {
  const e = publicEnv();
  if (!e.NEXT_PUBLIC_SUPABASE_URL || !e.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    return null;
  const store = await cookies();
  return createServerClient(
    e.NEXT_PUBLIC_SUPABASE_URL,
    e.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => store.getAll(),
        setAll: (list) => {
          try {
            for (const { name, value, options } of list)
              store.set(name, value, options);
          } catch {
            // Called from a Server Component: cookie writes are ignored; the proxy refreshes sessions.
          }
        },
      },
    },
  );
}
