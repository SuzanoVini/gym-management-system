import { hasRejoinedSinceCancellation } from '@/lib/supabase/memberStatus';
import { addBusinessDays } from '@/lib/utils/businessDays';
import { cancellationDate, signupDate } from '@/lib/utils/recordDate';
import { gymDayUTC } from '@/lib/utils/reminderUtils';
import type { Intro, Signup } from '@/types';
import type { InsightRule } from '../rules';
import { reasonCategory } from './cancellation';

const DAY_MS = 24 * 60 * 60 * 1000;
const shortDate = (date: Date) =>
  date.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });

// Reasons that can change with time. Moving, another gym or lost interest can't.
const CALLABLE_REASONS = new Set(['No time', 'Financial']);

const signedUpSince = (signups: Signup[], name: string, since: Date) =>
  signups.some(
    (s) =>
      s.name.toLowerCase().trim() === name.toLowerCase().trim() &&
      (signupDate(s)?.getTime() ?? 0) > since.getTime()
  );

/**
 * A call list, not a forecast: people who left 30-90 days ago for a reason that can
 * change, and haven't come back. Under 30 days is too soon to ask; past 90 the
 * relationship has gone cold.
 */
export const reEngagementWindow: InsightRule = ({ cancellations, signups, members, now }) => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const roster = new Map((members ?? []).map((m) => [m.name.toLowerCase().trim(), m]));
  const calls = cancellations
    .map((c) => ({ c, date: cancellationDate(c), reason: reasonCategory(c.reason) }))
    .filter(({ c, date, reason }) => {
      if (!(date && CALLABLE_REASONS.has(reason))) {
        return false;
      }
      // Whole calendar days, so the time of day can't move someone in or out early.
      const days = Math.round((today.getTime() - date.getTime()) / DAY_MS);
      return (
        days >= 30 &&
        days <= 90 &&
        !signedUpSince(signups, c.name, date) &&
        !hasRejoinedSinceCancellation(roster.get(c.name.toLowerCase().trim()), date.getTime())
      );
    })
    .sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));

  if (calls.length === 0) {
    return null;
  }

  const names = calls
    .slice(0, 8)
    .map(({ c, date, reason }) => `• ${c.name} (${reason}, left ${date ? shortDate(date) : '?'})`)
    .join('\n');
  const more = calls.length > 8 ? `\n…and ${calls.length - 8} more` : '';
  const count = calls.length;

  return {
    id: 'cancellation-call-list',
    title: `${count} Former Member${count === 1 ? '' : 's'} Worth a Check-In Call`,
    message: `Left 30-90 days ago for time or money, and not back yet:\n\n${names}${more}\n\nThose reasons can change. A friendly call tells you whether they have.`,
    icon: 'Users',
    color: 'blue',
    priority: 'medium',
    standard: 'Sales: cancellation call',
    actions: [
      'Call or text each person (not email) and ask how they are doing',
      'Ask whether their schedule or budget has changed since they left',
      'If it has, offer the entry-level plan or a class pack',
    ],
    category: 'retention',
  };
};

interface FirstContact {
  intro: Intro;
  /** Business days past the due date; null when nobody has made contact yet. */
  daysLate: number | null;
}

/**
 * The same deadline as the Follow Ups tab: first contact by the 2nd business day
 * after the intro, counted in gym days. Intros still waiting past that date count
 * as late too, otherwise the busiest weeks would look the best.
 */
function firstContacts(intros: Intro[], now: Date): FirstContact[] {
  const today = gymDayUTC(now);
  const rows: FirstContact[] = [];
  for (const intro of intros) {
    // Same start as the Follow Ups tab: the intro date, or when it was logged.
    const introDay = intro.date ?? intro.created_at;
    if (intro.attended !== 'Yes' || intro.status === 'Cancelled' || !introDay) {
      continue;
    }
    const due = addBusinessDays(gymDayUTC(introDay), 2);
    if (intro.followup_1_at) {
      const contacted = gymDayUTC(intro.followup_1_at);
      let daysLate = 0;
      for (let d = due; d < contacted; d = addBusinessDays(d, 1)) {
        daysLate++;
      }
      rows.push({ intro, daysLate });
    } else if (!intro.signed_up && due < today) {
      // Signed up or declined on the spot: no follow-up was owed.
      rows.push({ intro, daysLate: null });
    }
  }
  return rows;
}

const isLate = (row: FirstContact) => row.daysLate !== 0;
const MIN_DUE = 10;
const MIN_LATE_SHARE = 0.3;

export const speedToFirstContact: InsightRule = ({ intros, now }) => {
  const rows = firstContacts(intros, now);
  const late = rows.filter(isLate);
  if (rows.length < MIN_DUE || late.length < 3 || late.length / rows.length < MIN_LATE_SHARE) {
    return null;
  }

  const byStaff = new Map<string, FirstContact[]>();
  for (const row of rows) {
    const staff = row.intro.staff || 'Unassigned';
    byStaff.set(staff, [...(byStaff.get(staff) ?? []), row]);
  }
  const staffLines = [...byStaff.entries()]
    .filter(([, list]) => list.length >= MIN_DUE)
    .map(([staff, list]) => ({ staff, late: list.filter(isLate).length, total: list.length }))
    .sort((a, b) => b.late / b.total - a.late / a.total)
    .map(({ staff, late: n, total }) => `• ${staff}: ${n} of ${total} late`);
  const names = late
    .slice(0, 8)
    .map(
      ({ intro, daysLate }) =>
        `• ${intro.name} (${daysLate === null ? 'no contact yet' : `${daysLate} business day${daysLate === 1 ? '' : 's'} late`})`
    );

  return {
    id: 'late-first-follow-ups',
    title: `${late.length} of ${rows.length} Intros Missed the 2-Day Follow-Up`,
    message: `First contact is due by the 2nd business day after an attended intro, the same deadline as the Follow Ups tab.\n\n${[...staffLines, ...(staffLines.length ? [''] : []), ...names].join('\n')}`,
    icon: 'Clock',
    color: 'orange',
    priority: 'medium',
    standard: 'Sales: lead-to-member funnel',
    actions: [
      'Open the Follow Ups tab daily: everything due today is listed there',
      'Log each contact in Follow Ups when you make it, so on-time work counts',
    ],
    category: 'conversion',
  };
};
