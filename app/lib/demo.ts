import { createAdminClient } from '@/lib/supabase/admin';

type Admin = ReturnType<typeof createAdminClient>;

/**
 * The public demo site: made-up data and one shared sign-in that anyone can use. Every value
 * here is unset in production, which turns all of this off.
 */
export function demoLogin(): { email: string; password: string } | null {
  const email = process.env.NEXT_PUBLIC_DEMO_EMAIL;
  const password = process.env.NEXT_PUBLIC_DEMO_PASSWORD;
  return email && password ? { email, password } : null;
}

export function isDemoSite(): boolean {
  return process.env.DEMO_MODE === '1' && demoLogin() !== null;
}

/**
 * Puts the demo back the way it started: visitors can sign in as an owner, so they can change
 * anything. Keeps only the demo account, restores its password, then reloads the made-up data
 * with demo_reset() (a function that exists only in the demo database).
 */
export async function resetDemo(admin: Admin = createAdminClient()): Promise<string | null> {
  const login = demoLogin();
  if (!login) {
    return 'Demo sign-in is not configured';
  }
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) {
    return error.message;
  }
  const demo = data.users.find((user) => user.email === login.email);
  for (const user of data.users) {
    if (user.id !== demo?.id) {
      await admin.auth.admin.deleteUser(user.id);
    }
  }
  const restored = demo
    ? await admin.auth.admin.updateUserById(demo.id, { password: login.password })
    : await admin.auth.admin.createUser({
        email: login.email,
        password: login.password,
        email_confirm: true,
        user_metadata: { full_name: 'Demo Owner' },
      });
  if (restored.error) {
    return restored.error.message;
  }
  const reset = await admin.rpc('demo_reset', { p_owner: restored.data.user?.id });
  return reset.error?.message ?? null;
}
