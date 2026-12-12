import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/** The signed-in person's Supabase client for route handlers and server components. */
export async function createServerSupabase() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            try {
              cookieStore.set(name, value, options);
            } catch {
              // Server components can't set cookies; the middleware refreshes the session.
            }
          }
        },
      },
    }
  );
}
