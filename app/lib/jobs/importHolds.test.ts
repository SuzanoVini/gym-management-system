import { createHoldImport } from './importHolds';

jest.mock('@/lib/gmail', () => ({
  getZenPlannerHoldEmails: jest.fn().mockResolvedValue([{ id: 'm1' }]),
  getEmailTextBody: jest.fn().mockResolvedValue('email body'),
}));
jest.mock('@/lib/services/hold-parser', () => ({
  parseHoldEmail: () => ({
    name: 'Jane Doe',
    start: '2026-12-01',
    end: '2027-01-01',
    reason: 'Travel',
    hold_status: 'Active',
    month: 'Dec',
    year: 2026,
  }),
}));

const upsert = jest.fn();
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({ upsert: (...args: unknown[]) => upsert(...args) }),
  }),
}));

// Staff correct holds after Zen Planner's first email (end date, a cancelled hold kept with
// end = start, a new row for a moved start). Re-reading that email must never write over them.
it('never updates a hold that already exists', async () => {
  upsert.mockReturnValue({ select: () => Promise.resolve({ data: [], error: null }) });
  const result = await createHoldImport()([]);

  expect(upsert).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Jane Doe', start: '2026-12-01' }),
    {
      onConflict: 'name_normalized,start',
      ignoreDuplicates: true,
    }
  );
  expect(result).toEqual({ imported: 0, skipped: 1, messagesFound: 1 });
});
