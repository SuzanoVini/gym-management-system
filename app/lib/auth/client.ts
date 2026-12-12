import { supabase } from '@/lib/supabase/client';

/** The browser's auth API, for the sign-in screens and the auth provider. */
export const authClient = supabase.auth;

/** The signed-in person's role, or null when their profile can't be read. */
export async function fetchUserRole(userId: string): Promise<string | null> {
  const { data } = await supabase.from('user_profiles').select('role').eq('id', userId).single();
  return (data?.role as string | undefined) ?? null;
}
