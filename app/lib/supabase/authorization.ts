import { NextResponse } from 'next/server';
import { createAdminClient } from './admin';
import { createServerSupabase } from './server';

type AdminClient = ReturnType<typeof createAdminClient>;

type OwnerAuthorizationResult =
  | {
      ok: true;
      userId: string;
      admin: AdminClient;
    }
  | {
      ok: false;
      response: NextResponse;
    };

export async function requireOwner(): Promise<OwnerAuthorizationResult> {
  const supabase = await createServerSupabase();
  // Checked locally against the project's signing key, with no call to the auth server.
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;

  if (!userId) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin
    .from('user_profiles')
    .select('role')
    .eq('id', userId)
    .single();

  if (profileError || profile?.role !== 'owner') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    };
  }

  return { ok: true, userId, admin };
}
