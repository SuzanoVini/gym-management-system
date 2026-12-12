/**
 * @jest-environment node
 */
import { isDemoSite, resetDemo } from '@/lib/demo';

function fakeAdmin(users: Array<{ id: string; email: string }>) {
  const calls: string[] = [];
  const admin = {
    auth: {
      admin: {
        listUsers: jest.fn(async () => ({ data: { users }, error: null })),
        deleteUser: jest.fn(async (id: string) => {
          calls.push(`delete ${id}`);
          return { error: null };
        }),
        updateUserById: jest.fn(async (id: string) => {
          calls.push(`password ${id}`);
          return { data: { user: { id } }, error: null };
        }),
        createUser: jest.fn(async () => {
          calls.push('create');
          return { data: { user: { id: 'new-demo' } }, error: null };
        }),
      },
    },
    rpc: jest.fn(async (_name: string, args: { p_owner: string }) => {
      calls.push(`reset ${args.p_owner}`);
      return { error: null };
    }),
  };
  return { admin: admin as unknown as Parameters<typeof resetDemo>[0], calls };
}

describe('demo reset', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = {
      ...env,
      DEMO_MODE: '1',
      NEXT_PUBLIC_DEMO_EMAIL: 'demo@example.com',
      NEXT_PUBLIC_DEMO_PASSWORD: 'demo-pass',
    };
  });
  afterEach(() => {
    process.env = env;
  });

  it('is off unless the site is marked as the demo', () => {
    expect(isDemoSite()).toBe(true);
    process.env.DEMO_MODE = undefined;
    expect(isDemoSite()).toBe(false);
  });

  it('keeps only the demo account, restores its password, then reloads the data', async () => {
    const { admin, calls } = fakeAdmin([
      { id: 'demo', email: 'demo@example.com' },
      { id: 'visitor', email: 'someone@example.net' },
    ]);
    expect(await resetDemo(admin)).toBeNull();
    expect(calls).toEqual(['delete visitor', 'password demo', 'reset demo']);
  });

  it('brings the demo account back if a visitor deleted it', async () => {
    const { admin, calls } = fakeAdmin([]);
    expect(await resetDemo(admin)).toBeNull();
    expect(calls).toEqual(['create', 'reset new-demo']);
  });
});
