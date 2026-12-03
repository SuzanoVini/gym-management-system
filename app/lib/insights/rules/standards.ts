import { stintSignup } from '@/lib/members/stint';
import { cancellationDate, parseRecordDate, signupDate } from '@/lib/utils/recordDate';
import type { InsightRule } from '../rules';
import { isRealExit, reasonCategory } from './cancellation';

const DAY_MS = 24 * 60 * 60 * 1000;
const EARLY_WINDOW_DAYS = 90;
// ponytail: the standards give no numeric show rate, 60% is our own trigger, tune it here
const MIN_SHOW_RATE = 60;

export const lowShowRate: InsightRule = ({ intros, now }) => {
  const past = intros.filter((i) => {
    const date = parseRecordDate(i.date);
    return i.status !== 'Cancelled' && date !== null && date <= now;
  });
  const decided = past.filter((i) => i.attended === 'Yes' || i.attended === 'No');
  if (decided.length < 20) {
    return null;
  }

  const showed = decided.filter((i) => i.attended === 'Yes').length;
  const showRate = (showed / decided.length) * 100;
  if (showRate >= MIN_SHOW_RATE) {
    return null;
  }
  const unmarked = past.length - decided.length;
  const unmarkedNote =
    unmarked > 0
      ? `\n\n${unmarked} more past booking${unmarked === 1 ? ' has' : 's have'} no attendance marked and ${unmarked === 1 ? 'is' : 'are'} left out.`
      : '';

  return {
    id: 'low-show-rate',
    title: `Only ${showRate.toFixed(0)}% of Booked Intros Showed Up`,
    message: `${showed} of ${decided.length} booked intros with attendance marked came to class.${unmarkedNote}\n\nEvery no-show is a lead you already paid to get, and a confirmation before the class is the cheapest way to keep them.`,
    icon: 'Calendar',
    color: 'orange',
    priority: 'medium',
    standard: 'Sales: lead-to-member funnel',
    actions: [
      'Confirm by text 24 hours before, with the time and address, and ask for a reply',
      'Ask them to arrive 10 minutes early so a clean uniform is ready in their size',
      'Work no-shows through Follow Ups, offering the times for the class they booked',
    ],
    category: 'conversion',
  };
};

/**
 * Members who left within 90 days of the signup that started that membership. Paired
 * through stintSignup so a rejoiner is measured from their latest signup, not their first.
 */
export const earlyCancellations: InsightRule = ({ signups, cancellations, now }) => {
  const earliest = now.getTime() - EARLY_WINDOW_DAYS * DAY_MS;

  const early = cancellations.filter((c) => {
    const cancelled = cancellationDate(c);
    if (!cancelled || cancelled.getTime() < earliest || cancelled > now || !isRealExit(c)) {
      return false;
    }
    const stint = stintSignup(signups, c.name, cancelled.toISOString());
    const joined = stint ? signupDate(stint) : null;
    return (
      joined !== null && (cancelled.getTime() - joined.getTime()) / DAY_MS <= EARLY_WINDOW_DAYS
    );
  });

  if (early.length < 3) {
    return null;
  }

  const names = early
    .slice(0, 8)
    .map((c) => `• ${c.name} (${reasonCategory(c.reason)})`)
    .join('\n');
  const more = early.length > 8 ? `\n…and ${early.length - 8} more` : '';

  return {
    id: 'early-cancellations',
    title: `${early.length} Members Cancelled Within 90 Days of Joining`,
    message: `In the last 90 days, ${early.length} members cancelled within 90 days of signing up:\n\n${names}${more}`,
    icon: 'Users',
    color: 'orange',
    priority: 'medium',
    standard: 'Student experience: belonging and individuality',
    actions: [
      'Call the ones whose reason the gym could have changed and ask what would have made them stay',
      'Check in with every new member during their first 30 days',
    ],
    category: 'retention',
  };
};
