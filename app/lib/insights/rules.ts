import { computeCoreMetrics } from '@/lib/analytics/overviewMetrics';
import { attendanceDropOff } from './rules/attendance';
import { topCancellationReason } from './rules/cancellation';
import {
  cancellationSpikeVsBaseline,
  holdExpiryWatchlist,
  positiveMilestone,
} from './rules/monthly';
import { reEngagementWindow, speedToFirstContact } from './rules/retention';
import { earlyCancellations, lowShowRate } from './rules/standards';
export {
  attendanceDropOff,
  topCancellationReason,
  holdExpiryWatchlist,
  cancellationSpikeVsBaseline,
  positiveMilestone,
  reEngagementWindow,
  speedToFirstContact,
  earlyCancellations,
  lowShowRate,
};

import type { Cancellation, Hold, Insight, Intro, Member, Signup } from '@/types';

export const DEFAULT_MONTHLY_MEMBERSHIP_REVENUE = 180;

export interface InsightRuleInput {
  intros: Intro[];
  signups: Signup[];
  cancellations: Cancellation[];
  holds: Hold[];
  now: Date;
  /** Configurable via the settings modal — replaces the old hardcoded $180/mo. */
  revenuePerMember: number;
  /** Roster + attendance coverage; rules that need them return null when absent. */
  members?: Member[] | undefined;
  attendanceCoveredSince?: string | null | undefined;
}

export type InsightRule = (input: InsightRuleInput) => Insight | null;

export const lowConversionRate: InsightRule = ({
  intros,
  signups,
  cancellations,
  revenuePerMember,
}) => {
  // The same calculation as the Overview funnel, so the two tabs always agree
  const { attendedIntros, signupsFromIntros, conversionRate } = computeCoreMetrics({
    intros,
    signups,
    cancellations,
  });

  const gapTo40 = Math.ceil(0.4 * attendedIntros) - signupsFromIntros;
  // The target is 40%, so that is the trigger; a gap under 3 sign-ups is noise at this size.
  if (conversionRate >= 40 || attendedIntros < 20 || gapTo40 < 3) {
    return null;
  }

  return {
    id: 'low-conversion-rate',
    title: `Low Conversion Rate: ${conversionRate.toFixed(1)}%`,
    message: `${signupsFromIntros} of ${attendedIntros} people who attended an intro signed up.

${gapTo40} more sign-ups would reach the gym's 40% target.`,
    icon: 'AlertTriangle',
    color: 'red',
    priority: 'high',
    impact: `Each sign-up is about $${revenuePerMember.toLocaleString()}/month`,
    standard: 'Sales: intro lesson and enrollment conference',
    actions: [
      'Go over the plans after class when they are open to it, with no pressure',
      'Ask why they came in and why now, then tie the plan to that reason',
      'On price, go back to their reason first, then break the cost down per class',
      'Point to the entry-level plan or a class pack, and any discount they qualify for',
    ],
    category: 'conversion',
  };
};

/** Answer "what happened in the selected period", so they follow the date filter. */
export const RANGE_INSIGHT_RULES: InsightRule[] = [
  topCancellationReason,
  lowConversionRate,
  lowShowRate,
  speedToFirstContact,
];

/** Answer "what needs attention now", so they always see every record. */
export const CURRENT_INSIGHT_RULES: InsightRule[] = [
  holdExpiryWatchlist,
  cancellationSpikeVsBaseline,
  positiveMilestone,
  reEngagementWindow,
  earlyCancellations,
  attendanceDropOff,
];
