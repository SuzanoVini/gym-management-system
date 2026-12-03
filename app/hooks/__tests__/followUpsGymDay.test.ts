import { act, renderHook, waitFor } from '@testing-library/react';
import { formatDate } from '@/components/tabs/FollowUpsTab/followUpFormatting';
import { gymDayUTC, msUntilGymMidnight } from '@/lib/utils/reminderUtils';
import type { Intro } from '@/types';
import { useFollowUps } from '../useFollowUps';

jest.mock('@/lib/supabase/intros', () => ({ fetchRecentIntros: jest.fn() }));
jest.mock('@/lib/errorHandler', () => ({ errorHandler: { handle: jest.fn(), notify: jest.fn() } }));

import { fetchRecentIntros } from '@/lib/supabase/intros';

// BC runs on permanent UTC-7, so the UTC date turns over at 5 PM gym time.
describe('gym-day dates', () => {
  it('keeps date-only strings as that day', () => {
    expect(gymDayUTC('2026-12-02').toISOString()).toBe('2026-12-02T00:00:00.000Z');
  });

  it('maps an evening timestamp to the gym day, not the UTC day', () => {
    // 8 PM Dec 2 gym time = 03:00Z Dec 3
    expect(gymDayUTC('2026-12-03T03:00:00Z').toISOString()).toBe('2026-12-02T00:00:00.000Z');
  });

  it('counts down to gym midnight, not UTC midnight', () => {
    // 6 PM Dec 2 gym time (01:00Z Dec 3): six hours to midnight
    expect(msUntilGymMidnight(new Date('2026-12-03T01:00:00Z'))).toBe(6 * 3_600_000);
  });
});

describe('useFollowUps after 5 PM gym time', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    // Wednesday Dec 2, 6 PM gym time (UTC is already Thursday Dec 3)
    jest.setSystemTime(new Date('2026-12-03T01:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  it("doesn't show tomorrow's first contact as due today", async () => {
    const intros = [
      // Booked Tue Dec 1: first contact due Thu Dec 3, so not due yet on Wednesday evening
      {
        id: 'tue',
        name: 'Tue Person',
        attended: 'Yes',
        date: '2026-12-01',
        created_at: '2026-12-01T00:00:00Z',
      },
      // Booked Mon Nov 30: first contact due Wed Dec 2, today
      {
        id: 'mon',
        name: 'Mon Person',
        attended: 'Yes',
        date: '2026-11-30',
        created_at: '2026-11-30T00:00:00Z',
      },
    ] as Intro[];
    (fetchRecentIntros as jest.Mock).mockResolvedValue(intros);

    const { result } = renderHook(() => useFollowUps());
    await waitFor(() => expect(result.current.loading).toBe(false));

    const tier = (id: string) => result.current.rows.find((r) => r.id === id)?.tier;
    expect(tier('mon')).toBe(2); // due today
    expect(tier('tue')).toBe(5); // not due yet
  });

  it('starts the second-contact clock on the gym day of an evening first contact', async () => {
    const intros = [
      {
        id: 'eve',
        name: 'Evening Contact',
        attended: 'Yes',
        date: '2026-11-25',
        created_at: '2026-11-25T00:00:00Z',
        followup_1_at: '2026-12-03T00:30:00Z', // 5:30 PM Dec 2 gym time
      },
    ] as Intro[];
    (fetchRecentIntros as jest.Mock).mockResolvedValue(intros);

    const { result } = renderHook(() => useFollowUps());
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Five business days from Wed Dec 2 is Wed Dec 9
    expect(result.current.rows[0]?.secondDueDate?.toISOString()).toBe('2026-12-09T00:00:00.000Z');
  });
});

describe('useFollowUps at gym midnight', () => {
  afterEach(() => jest.useRealTimers());

  it('rolls today over at gym midnight, not UTC midnight', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    // 11:59 PM Wed Dec 2 gym time (06:59Z Dec 3)
    jest.setSystemTime(new Date('2026-12-03T06:59:00Z'));
    const intros = [
      // First contact due Thu Dec 3
      {
        id: 'tue',
        name: 'Tue Person',
        attended: 'Yes',
        date: '2026-12-01',
        created_at: '2026-12-01T00:00:00Z',
      },
    ] as Intro[];
    (fetchRecentIntros as jest.Mock).mockResolvedValue(intros);

    const { result } = renderHook(() => useFollowUps());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.rows[0]?.tier).toBe(5);

    await act(async () => {
      jest.advanceTimersByTime(2 * 60_000);
    });
    expect(result.current.rows[0]?.tier).toBe(2); // due today once Thursday starts
  });

  it('rolls over at the same UTC hour on the old daylight saving change dates', () => {
    // BC is on permanent UTC-7, so 11 PM Mar 7 and Oct 31 are both an hour from midnight
    expect(msUntilGymMidnight(new Date('2026-03-08T06:00:00Z'))).toBe(3_600_000);
    expect(msUntilGymMidnight(new Date('2026-11-01T06:00:00Z'))).toBe(3_600_000);
  });

  it('shows a due date as its own calendar day', () => {
    const due = gymDayUTC('2026-12-03');
    expect(formatDate(due.toISOString().slice(0, 10))).toBe(formatDate('2026-12-03'));
    expect(formatDate(due.toISOString().slice(0, 10))).toContain('3');
  });
});
