import type { Cancellation } from '@/types';
import type { InsightRule } from '../rules';

/**
 * Reasons are typed by hand, so the same reason arrives as "Move", "Moving" or
 * "Distance from work". Fold them into one label per real cause; anything unrecognised
 * keeps its own text.
 */
// First match wins, so "Signing up in another Gym" is a gym before anything else.
const REASON_PATTERNS: [RegExp, string][] = [
  [/^(|other|no reason.*)$/, 'Unknown'],
  [/upgrade|administrative/, 'Not churn'],
  [/overdue/, 'Payment overdue'],
  [/\bmov(e|ed|ing)\b|relocat|distance/, 'Moving'],
  [/gym/, 'Another gym'],
  [/sport/, 'Another sport'],
  [/interest/, 'No interest'],
  [/medical|injur/, 'Medical or injury'],
  [/time|schedule/, 'No time'],
  [/financ|money|expensive/, 'Financial'],
];

export function reasonCategory(reason: string | null | undefined): string {
  const r = (reason ?? '').toLowerCase().trim();
  return REASON_PATTERNS.find(([pattern]) => pattern.test(r))?.[1] ?? (reason ?? '').trim();
}

/** Upgrades and administrative drops are paperwork, not someone leaving. */
export const isRealExit = (c: Cancellation) => reasonCategory(c.reason) !== 'Not churn';

// Only causes the gym can act on get a card; moving or an unknown reason has nothing to do.
const REASON_ADVICE: Record<string, { advice: string; actions: string[] }> = {
  'No time': {
    advice:
      'Plans are a monthly class limit with no fixed days, so busy weeks can often be worked around.',
    actions: [
      'Remind them there is nothing to book and no fixed days',
      'Talk priorities, then show the class times that could work',
      'Offer a smaller plan, a class pack or a hold before they cancel',
    ],
  },
  Financial: {
    advice: 'Price sensitivity. Go back to why they started before talking numbers.',
    actions: [
      'Ask about their original reason for training, then break the cost down per class',
      'Check whether a family, student or military discount applies',
      'Offer the entry-level plan or a class pack',
    ],
  },
  'Medical or injury': {
    advice:
      "A medical hold should come before a cancellation. With a doctor's note, hold fees are waived.",
    actions: [
      "Offer a medical hold, and ask for a doctor's note",
      'Keep in touch during recovery and invite them back when cleared',
      'Review warm-ups, pairing and sparring intensity for injury risk',
    ],
  },
  'No interest': {
    advice: 'Losing interest usually follows feeling stuck or without a training partner.',
    actions: [
      'Ask what they hoped to get from training and whether they felt progress',
      'Check that new members get a partner and a clear next goal',
    ],
  },
};

const MIN_COUNT = 5;
const MIN_SHARE = 0.25;

export const topCancellationReason: InsightRule = ({ cancellations, revenuePerMember }) => {
  const exits = cancellations.filter(isRealExit);
  const byReason = new Map<string, Cancellation[]>();
  for (const c of exits) {
    const label = reasonCategory(c.reason);
    byReason.set(label, [...(byReason.get(label) ?? []), c]);
  }

  const top = [...byReason.entries()]
    .filter(([label]) => REASON_ADVICE[label])
    .sort((a, b) => b[1].length - a[1].length)[0];
  if (!top) {
    return null;
  }
  const [reason, rows] = top;
  const count = rows.length;
  if (count < MIN_COUNT || count / exits.length < MIN_SHARE) {
    return null;
  }
  const { advice, actions } = REASON_ADVICE[reason] ?? { advice: '', actions: [] };
  const share = Math.round((count / exits.length) * 100);

  return {
    // One id per reason: dismissing one reason must not hide a different one later
    id: `top-cancellation-reason-${reason.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    title: `Top Cancellation Reason: "${reason}" (${count} of ${exits.length})`,
    message: `${count} of ${exits.length} cancellations in this period (${share}%) were for "${reason}".\n\n${advice}`,
    icon: 'UserMinus',
    color: 'orange',
    priority: 'high',
    impact: `Each member kept is about $${revenuePerMember.toLocaleString()}/month`,
    standard: 'Sales: objections and cancellation call',
    actions,
    category: 'retention',
  };
};
