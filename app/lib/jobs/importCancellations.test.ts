/**
 * @jest-environment node
 */
import { getEmailTextBody } from '@/lib/gmail';
import { createCancellationImport } from './importCancellations';

jest.mock('@/lib/gmail', () => ({
  getZenPlannerCancellationEmails: jest
    .fn()
    .mockResolvedValue([{ id: 'newest' }, { id: 'read' }, { id: 'oldest' }]),
  getEmailTextBody: jest
    .fn()
    .mockResolvedValue('Name: Jamie Example\nReason: Moving\nEffective date: December 31, 2026'),
  getEmailReceivedOn: jest.fn().mockResolvedValue('2026-12-10'),
}));

const upsert = jest.fn();
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      // A query builder that answers every chain; only what each table returns matters here.
      const result =
        table === 'zenplanner_cancellation_emails'
          ? { data: [{ message_id: 'read' }], error: null }
          : { data: [{ id: 'c1' }], error: null };
      const chain: unknown = new Proxy(() => chain, {
        get: (_target, key) => {
          if (key === 'then') {
            return (done: (value: unknown) => void) =>
              done(table === 'holds' || table === 'members' ? { data: null, error: null } : result);
          }
          return (...args: unknown[]) => {
            if (key === 'upsert') {
              upsert(table, ...args);
            }
            return chain;
          };
        },
        apply: () => chain,
      });
      return chain;
    },
  }),
}));

it('reads each email once, oldest first, and remembers it', async () => {
  const errors: string[] = [];
  const counts = { imported: 0, skipped: 0 };
  await createCancellationImport()(errors, counts);

  expect(errors).toEqual([]);
  expect(counts.imported).toBe(2);
  expect(jest.mocked(getEmailTextBody).mock.calls).toEqual([['oldest'], ['newest']]);
  expect(upsert).toHaveBeenCalledWith(
    'cancellations',
    expect.objectContaining({
      name: 'Jamie Example',
      date: '2026-12-31',
      received_on: '2026-12-10',
    }),
    expect.anything()
  );
  expect(upsert).toHaveBeenLastCalledWith('zenplanner_cancellation_emails', {
    message_id: 'newest',
  });
});
