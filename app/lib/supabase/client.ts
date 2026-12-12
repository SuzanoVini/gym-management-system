import { createBrowserClient } from '@supabase/ssr';

// One browser client for the whole app; @supabase/ssr keeps the session in cookies so the
// server (middleware, API routes) sees the same sign-in. Untyped on purpose: typed queries
// would need every call site checked against the generated schema first.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
  );
}

export const supabase = createClient();
