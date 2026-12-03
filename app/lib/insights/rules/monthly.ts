import { isCancelledHold } from '@/lib/utils/holds';
import { cancellationDate, parseRecordDate, signupDate } from '@/lib/utils/recordDate';
import type { Cancellation } from '@/types';
import type { InsightRule } from '../rules';
import { isRealExit, reasonCategory } from './cancellation';

function monthKey(date: Date): number {
  return date.getFullYear() * 12 + date.getMonth();
}

function countRecordsByMonth<T>(
  records: T[],
  dateOf: (record: T) => Date | null,
  currentKey: number,
  monthsBack: number
): Map<number, number> {
  const countsByMonth = new Map<number, number>();

  for (const record of records) {
    const date = dateOf(record);
    if (!date) {
      continue;
    }
    const key = monthKey(date);
    if (key > currentKey || key <= currentKey - monthsBack) {
      continue;
    }
    countsByMonth.set(key, (countsByMonth.get(key) ?? 0) + 1);
  }

  return countsByMonth;
}

export const holdExpiryWatchlist: InsightRule = ({ holds, cancellations, now }) => {
  // Whole days: a hold ending today is still on the list until tomorrow.
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const sevenDaysOut = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
  const cancelledSince = (name: string, start: Date | null) =>
    cancellations.some((c) => {
      const date = cancellationDate(c);
      return (
        isRealExit(c) &&
        c.name.toLowerCase().trim() === name.toLowerCase().trim() &&
        date !== null &&
        (start === null || date >= start)
      );
    });
  const expiringSoon = holds.filter((hold) => {
    if (isCancelledHold(hold)) {
      return false;
    }
    const start = parseRecordDate(hold.start);
    const end = parseRecordDate(hold.end);
    return (
      end !== null &&
      end >= today &&
      end <= sevenDaysOut &&
      (start === null || start <= now) &&
      !cancelledSince(hold.name, start)
    );
  });

  if (expiringSoon.length === 0) {
    return null;
  }

  const names = expiringSoon
    .slice(0, 8)
    .map((hold) => `• ${hold.name}`)
    .join('\n');

  return {
    id: 'hold-expiry-watchlist',
    title: `${expiringSoon.length} Hold${expiringSoon.length === 1 ? '' : 's'} Ending This Week`,
    message: `${expiringSoon.length} membership hold${expiringSoon.length === 1 ? '' : 's'} end${expiringSoon.length === 1 ? 's' : ''} in the next 7 days:\n\n${names}\n\nA hold that ends without the member returning is the churn moment — reach out before it lapses.`,
    icon: 'Clock',
    color: 'yellow',
    priority: 'high',
    impact: 'Our system sends no alert when a hold ends, so this is the only reminder',
    standard: 'Gym hold policy',
    actions: [
      'Reach out to each person before their hold ends',
      'Confirm they know their membership resumes on that date',
      'Offer to extend, with the request in at least 2 business days before the hold ends',
    ],
    category: 'retention',
  };
};

function reasonBreakdown(cancellations: Cancellation[]): string {
  const counts = new Map<string, number>();
  for (const c of cancellations) {
    const label = reasonCategory(c.reason);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, n]) => `• ${label}: ${n}`)
    .join('\n');
}

// The last full month against the five before it: a month still in progress can't be compared.
export const cancellationSpikeVsBaseline: InsightRule = ({ cancellations, now }) => {
  const currentKey = monthKey(now) - 1;
  const exits = cancellations.filter(isRealExit);
  const countsByMonth = countRecordsByMonth(exits, cancellationDate, currentKey, 6);
  const currentCount = countsByMonth.get(currentKey) ?? 0;
  const priorKeys = Array.from({ length: 5 }, (_, i) => currentKey - 1 - i);
  const priorCounts = priorKeys.map((key) => countsByMonth.get(key) ?? 0);
  const monthsWithData = priorCounts.filter((count) => count > 0).length;
  if (monthsWithData < 3) {
    return null;
  }

  const baseline = priorCounts.reduce((sum, count) => sum + count, 0) / priorCounts.length;
  if (baseline <= 0 || currentCount < baseline * 1.5 || currentCount - baseline < 3) {
    return null;
  }
  const monthName = new Date(Math.floor(currentKey / 12), currentKey % 12, 1).toLocaleString(
    'en-CA',
    { month: 'long' }
  );
  const reasonLines = reasonBreakdown(
    exits.filter((c) => {
      const date = cancellationDate(c);
      return date !== null && monthKey(date) === currentKey;
    })
  );

  return {
    // One id per month, so dismissing one month's card can't hide a later month's.
    id: `cancellation-spike-${currentKey}`,
    title: `${monthName} Cancellations Above Average: ${currentCount} vs ${baseline.toFixed(1)}`,
    message: `${monthName} had ${currentCount} cancellations, against an average of ${baseline.toFixed(1)} over the five months before.\n\nBy reason:\n${reasonLines}`,
    icon: 'AlertTriangle',
    color: 'red',
    priority: 'high',
    standard: 'Sales: cancellation call',
    actions: [
      'Look for a common thread in the reasons above',
      'Check for a pricing, schedule, or staffing change that month',
    ],
    category: 'retention',
  };
};

export const positiveMilestone: InsightRule = ({ signups, now }) => {
  const currentKey = monthKey(now);
  const countsByMonth = countRecordsByMonth(signups, signupDate, currentKey, 13);
  const currentCount = countsByMonth.get(currentKey) ?? 0;
  const priorKeys = Array.from({ length: 12 }, (_, i) => currentKey - 1 - i);
  const priorCounts = priorKeys
    .map((key) => countsByMonth.get(key) ?? 0)
    .filter((count) => count > 0);

  if (currentCount < 5 || priorCounts.length < 6) {
    return null;
  }
  const best = Math.max(...priorCounts);
  if (currentCount <= best) {
    return null;
  }

  return {
    id: 'positive-milestone-best-signup-month',
    title: `Best Signup Month in Over a Year — ${currentCount} Sign-ups`,
    message: `This month's ${currentCount} sign-ups are the highest count of the last 12 months (previous best: ${best}).`,
    icon: 'TrendingUp',
    color: 'green',
    priority: 'low',
    actions: [
      'Share the win with the team',
      'Note anything that was different this month, in case it is worth repeating',
    ],
    category: 'growth',
  };
};
