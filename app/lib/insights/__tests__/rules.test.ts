import type { Cancellation, Hold, Intro, Signup } from '@/types';
import {
  cancellationSpikeVsBaseline,
  holdExpiryWatchlist,
  type InsightRuleInput,
  lowConversionRate,
  positiveMilestone,
  reEngagementWindow,
  speedToFirstContact,
  topCancellationReason,
} from '../rules';
import { reasonCategory } from '../rules/cancellation';

const NOW = new Date('2026-07-17T12:00:00Z');

function isoDaysAgo(days: number): string {
  const d = new Date(NOW);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString();
}

function cancellation(overrides: Partial<Cancellation> = {}): Cancellation {
  return {
    id: `cancel-${Math.random()}`,
    created_at: isoDaysAgo(1),
    month: 'Jul',
    name: 'Test Person',
    ...overrides,
  } as Cancellation;
}

function signup(overrides: Partial<Signup> = {}): Signup {
  return {
    id: `signup-${Math.random()}`,
    created_at: isoDaysAgo(1),
    month: 'Jul',
    name: 'Test Person',
    membership: 'Integrity',
    ...overrides,
  } as Signup;
}

function intro(overrides: Partial<Intro> = {}): Intro {
  return {
    id: `intro-${Math.random()}`,
    created_at: isoDaysAgo(1),
    month: 'Jul',
    class: 'GB1',
    name: 'Test Person',
    staff: 'Alpha Instructor',
    ...overrides,
  } as Intro;
}

function hold(overrides: Partial<Hold> = {}): Hold {
  return {
    id: `hold-${Math.random()}`,
    created_at: isoDaysAgo(1),
    month: 'Jul',
    name: 'Test Person',
    ...overrides,
  } as Hold;
}

function baseInput(overrides: Partial<InsightRuleInput> = {}): InsightRuleInput {
  return {
    intros: [],
    signups: [],
    cancellations: [],
    holds: [],
    now: NOW,
    revenuePerMember: 180,
    ...overrides,
  };
}

function isoMonthsAgo(months: number, day = 15): string {
  const d = new Date(NOW);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  d.setUTCDate(day);
  return d.toISOString();
}

describe('topCancellationReason', () => {
  it('returns null below 5 occurrences of the top reason', () => {
    const cancellations = Array.from({ length: 4 }, () => cancellation({ reason: 'No time' }));
    expect(topCancellationReason(baseInput({ cancellations }))).toBeNull();
  });

  it('picks the most frequent actionable reason and tailors the advice', () => {
    const cancellations = [
      ...Array.from({ length: 5 }, () => cancellation({ reason: 'Financial' })),
      ...Array.from({ length: 2 }, () => cancellation({ reason: 'Moving' })),
    ];
    const insight = topCancellationReason(baseInput({ cancellations }));
    expect(insight?.title).toContain('"Financial" (5 of 7)');
    expect(insight?.message).toContain('Price sensitivity');
  });

  it('merges synonyms and gives no card for reasons the gym cannot change', () => {
    const cancellations = [
      ...Array.from({ length: 4 }, () => cancellation({ reason: 'Moving' })),
      ...Array.from({ length: 4 }, () => cancellation({ reason: 'Move' })),
      ...Array.from({ length: 3 }, () => cancellation({ reason: 'No time' })),
    ];
    expect(topCancellationReason(baseInput({ cancellations }))).toBeNull();
  });

  it('leaves upgrades and administrative drops out of the total', () => {
    const cancellations = [
      ...Array.from({ length: 5 }, () => cancellation({ reason: 'No time' })),
      ...Array.from({ length: 20 }, () => cancellation({ reason: 'Membership Upgrade' })),
    ];
    expect(topCancellationReason(baseInput({ cancellations }))?.title).toContain('(5 of 5)');
  });
});

describe('reasonCategory', () => {
  it('folds the variants staff actually type', () => {
    expect(reasonCategory('Move')).toBe('Moving');
    expect(reasonCategory('Distance from work')).toBe('Moving');
    expect(reasonCategory('Transfered to another Gym')).toBe('Another gym');
    expect(reasonCategory('No interested')).toBe('No interest');
    expect(reasonCategory('No Reason')).toBe('Unknown');
    expect(reasonCategory('Medical Reason')).toBe('Medical or injury');
    expect(reasonCategory('Administrative Drop')).toBe('Not churn');
  });
});

describe('lowConversionRate', () => {
  const attended = (count: number, prefix = 'Person') =>
    Array.from({ length: count }, (_, i) => intro({ attended: 'Yes', name: `${prefix} ${i}` }));
  const joined = (count: number, prefix = 'Person') =>
    Array.from({ length: count }, (_, i) => signup({ name: `${prefix} ${i}` }));

  it('returns null below 20 attended intros', () => {
    expect(lowConversionRate(baseInput({ intros: attended(19) }))).toBeNull();
  });

  it('returns null at or above the 40% target', () => {
    expect(lowConversionRate(baseInput({ intros: attended(20), signups: joined(8) }))).toBeNull();
  });

  it('returns null when fewer than 3 sign-ups short of the target', () => {
    // 6/20 = 30%: 2 short of 40%
    expect(lowConversionRate(baseInput({ intros: attended(20), signups: joined(6) }))).toBeNull();
  });

  it('fires below 40%, matching the Overview funnel figure', () => {
    const insight = lowConversionRate(baseInput({ intros: attended(20), signups: joined(4) }));
    expect(insight?.id).toBe('low-conversion-rate');
    expect(insight?.title).toContain('20.0%');
    expect(insight?.message).toContain('4 of 20');
  });

  it('counts intros marked Completed, which used to drop out of the rate', () => {
    const intros = attended(20).map((i) => ({ ...i, status: 'Completed' as const }));
    expect(lowConversionRate(baseInput({ intros, signups: joined(4) }))).not.toBeNull();
  });
});

describe('reEngagementWindow', () => {
  it('waits 30 days before suggesting a call', () => {
    const cancellations = [
      cancellation({ reason: 'Financial', date: isoDaysAgo(10).slice(0, 10) }),
    ];
    expect(reEngagementWindow(baseInput({ cancellations }))).toBeNull();
  });

  it('skips reasons that cannot change, like moving', () => {
    const cancellations = [cancellation({ reason: 'Moving', date: isoDaysAgo(40).slice(0, 10) })];
    expect(reEngagementWindow(baseInput({ cancellations }))).toBeNull();
  });

  it('skips people who already signed up again', () => {
    const cancellations = [cancellation({ reason: 'No time', date: isoDaysAgo(40).slice(0, 10) })];
    const signups = [signup({ membership_date: isoDaysAgo(10).slice(0, 10) })];
    expect(reEngagementWindow(baseInput({ cancellations, signups }))).toBeNull();
  });

  it('lists everyone who left 30-90 days ago for time or money', () => {
    const cancellations = [
      cancellation({ name: 'Alex Rivera', reason: 'Financial', date: isoDaysAgo(40).slice(0, 10) }),
      cancellation({ name: 'Sam Lee', reason: 'No time', date: isoDaysAgo(80).slice(0, 10) }),
      cancellation({ name: 'Old Timer', reason: 'No time', date: isoDaysAgo(120).slice(0, 10) }),
    ];
    const insight = reEngagementWindow(baseInput({ cancellations }));
    expect(insight?.id).toBe('cancellation-call-list');
    expect(insight?.title).toContain('2 Former Members');
    expect(insight?.message).toContain('Alex Rivera (Financial');
    expect(insight?.message).not.toContain('Old Timer');
  });
});

describe('speedToFirstContact', () => {
  // NOW is Friday Jul 17. A Monday Jul 6 intro is due Wednesday Jul 8.
  const followed = (count: number, followup_1_at: string) =>
    Array.from({ length: count }, (_, i) =>
      intro({
        attended: 'Yes',
        date: '2026-07-06',
        followup_1_at,
        name: `Lead ${followup_1_at} ${i}`,
      })
    );
  const WED_EVENING = '2026-07-09T02:00:00Z'; // 7pm Wednesday in gym time
  const FRIDAY = '2026-07-10T18:00:00Z';

  it('returns null with fewer than 10 intros due', () => {
    expect(speedToFirstContact(baseInput({ intros: followed(9, FRIDAY) }))).toBeNull();
  });

  it('counts a contact on the evening of the due date as on time', () => {
    expect(speedToFirstContact(baseInput({ intros: followed(10, WED_EVENING) }))).toBeNull();
  });

  it('fires with per-staff counts when 30%+ miss the deadline', () => {
    const intros = [...followed(4, FRIDAY), ...followed(6, WED_EVENING)];
    const insight = speedToFirstContact(baseInput({ intros }));
    expect(insight?.id).toBe('late-first-follow-ups');
    expect(insight?.title).toContain('4 of 10');
    expect(insight?.message).toContain('Alpha Instructor: 4 of 10 late');
    expect(insight?.message).toContain('2 business days late');
  });

  it('counts overdue intros nobody contacted, but not ones that signed up on the spot', () => {
    const waiting = Array.from({ length: 3 }, (_, i) =>
      intro({ attended: 'Yes', date: '2026-07-06', name: `Waiting ${i}` })
    );
    const signedOnTheSpot = Array.from({ length: 5 }, () =>
      intro({ attended: 'Yes', date: '2026-07-06', signed_up: 'Yes' })
    );
    const insight = speedToFirstContact(
      baseInput({ intros: [...waiting, ...signedOnTheSpot, ...followed(7, WED_EVENING)] })
    );
    expect(insight?.title).toContain('3 of 10');
    expect(insight?.message).toContain('Waiting 0 (no contact yet)');
  });
});

describe('holdExpiryWatchlist', () => {
  const inDays = (days: number) => {
    const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  it('returns null when no holds end within 7 days', () => {
    expect(holdExpiryWatchlist(baseInput({ holds: [hold({ end: inDays(30) })] }))).toBeNull();
  });

  it('fires for holds ending within the next 7 days, including today', () => {
    const holds = [
      hold({ end: inDays(3), name: 'Alex Rivera' }),
      hold({ end: inDays(0), name: 'Sam Lee' }),
    ];
    const insight = holdExpiryWatchlist(baseInput({ holds }));
    expect(insight?.id).toBe('hold-expiry-watchlist');
    expect(insight?.message).toContain('Alex Rivera');
    expect(insight?.message).toContain('Sam Lee');
  });

  it('skips holds that have not started or whose member has since cancelled', () => {
    const holds = [
      hold({ start: inDays(1), end: inDays(5), name: 'Future Hold' }),
      hold({ start: inDays(-20), end: inDays(5), name: 'Gone Member' }),
    ];
    const cancellations = [cancellation({ name: 'Gone Member', date: inDays(-2) })];
    expect(holdExpiryWatchlist(baseInput({ holds, cancellations }))).toBeNull();
  });

  it('ignores open-ended holds with no end date', () => {
    expect(holdExpiryWatchlist(baseInput({ holds: [hold()] }))).toBeNull();
  });
});

describe('cancellationSpikeVsBaseline', () => {
  // isoMonthsAgo(1) is the last full month; 2-6 are its baseline.
  const months = (counts: number[], reason?: string) =>
    counts.flatMap((n, i) =>
      Array.from({ length: n }, () =>
        cancellation({ created_at: isoMonthsAgo(i + 1), ...(reason ? { reason } : {}) })
      )
    );

  it('returns null without at least 3 months of prior baseline data', () => {
    expect(cancellationSpikeVsBaseline(baseInput({ cancellations: months([10]) }))).toBeNull();
  });

  it('returns null when the last month is not a meaningful spike', () => {
    expect(
      cancellationSpikeVsBaseline(baseInput({ cancellations: months([3, 3, 3, 3]) }))
    ).toBeNull();
  });

  it('ignores the month still in progress', () => {
    const cancellations = [
      ...Array.from({ length: 10 }, () => cancellation({ created_at: isoMonthsAgo(0) })),
      ...months([2, 2, 2, 2]),
    ];
    expect(cancellationSpikeVsBaseline(baseInput({ cancellations }))).toBeNull();
  });

  it('leaves upgrades out of the count', () => {
    const cancellations = [...months([10], 'Membership Upgrade'), ...months([0, 2, 2, 2])];
    expect(cancellationSpikeVsBaseline(baseInput({ cancellations }))).toBeNull();
  });

  it('fires when the last full month well exceeds the five before it, with reasons', () => {
    const cancellations = [...months([10], 'No time'), ...months([0, 2, 2, 2])];
    const insight = cancellationSpikeVsBaseline(baseInput({ cancellations }));
    expect(insight?.id).toMatch(/^cancellation-spike-\d+$/);
    expect(insight?.title).toContain('June');
    expect(insight?.message).toContain('No time: 10');
  });
});

describe('positiveMilestone', () => {
  it('returns null without at least 6 months of prior history', () => {
    const signups = Array.from({ length: 10 }, () => signup({ created_at: isoMonthsAgo(0) }));
    expect(positiveMilestone(baseInput({ signups, now: NOW }))).toBeNull();
  });

  it('compares against a full 12 prior months', () => {
    const signups = [
      ...Array.from({ length: 8 }, () => signup({ created_at: isoMonthsAgo(0) })),
      ...Array.from({ length: 9 }, () => signup({ created_at: isoMonthsAgo(12) })),
      ...[1, 2, 3, 4, 5, 6].flatMap((m) =>
        Array.from({ length: 3 }, () => signup({ created_at: isoMonthsAgo(m) }))
      ),
    ];
    expect(positiveMilestone(baseInput({ signups, now: NOW }))).toBeNull();
  });

  it('fires when the current month beats every month in the trailing year', () => {
    const signups = [
      ...Array.from({ length: 12 }, () => signup({ created_at: isoMonthsAgo(0) })),
      ...[1, 2, 3, 4, 5, 6].flatMap((m) =>
        Array.from({ length: 3 }, () => signup({ created_at: isoMonthsAgo(m) }))
      ),
    ];
    const insight = positiveMilestone(baseInput({ signups, now: NOW }));
    expect(insight?.id).toBe('positive-milestone-best-signup-month');
    expect(insight?.priority).toBe('low');
  });
});
