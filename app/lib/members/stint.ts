import { cancellationDate, introDate, parseRecordDate, signupDate } from '@/lib/utils/recordDate';
import type { Cancellation, Intro, Signup } from '@/types';

// A rejoiner has several membership stints under one name. Anything that pairs an intro,
// signup or cancellation by name must stay inside one stint, or a rejoin reads against
// the first stint's records.

const key = (name: string | null | undefined) => (name ?? '').toLowerCase().trim();

function latestBy<T>(rows: T[], dateOf: (row: T) => Date | null, keep: (t: number) => boolean) {
  let best: T | undefined;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const row of rows) {
    const t = dateOf(row)?.getTime();
    if (t !== undefined && keep(t) && t > bestTime) {
      best = row;
      bestTime = t;
    }
  }
  return best;
}

/** The signup that started the stint this cancellation ended: their latest signup on or before it. */
export function stintSignup(
  signups: Signup[],
  name: string,
  cancelledOn: string | null | undefined
) {
  const end = parseRecordDate(cancelledOn)?.getTime();
  if (end === undefined) {
    return undefined;
  }
  const mine = signups.filter((s) => key(s.name) === key(name));
  return latestBy(mine, signupDate, (t) => t <= end);
}

/**
 * The intro that led to a signup on `joinedOn`: their latest live intro on or before it,
 * and after any cancellation that came before it. A rejoiner with no new intro gets none.
 */
export function stintIntro(
  intros: Intro[],
  cancellations: Cancellation[],
  name: string,
  joinedOn: string | null | undefined
) {
  const start = parseRecordDate(joinedOn)?.getTime();
  if (start === undefined) {
    return undefined;
  }
  const priorCancel = latestBy(
    cancellations.filter((c) => key(c.name) === key(name)),
    cancellationDate,
    (t) => t < start
  );
  const after = priorCancel
    ? (cancellationDate(priorCancel)?.getTime() ?? 0)
    : Number.NEGATIVE_INFINITY;
  const mine = intros.filter(
    (i) => key(i.name) === key(name) && !i.is_spam && i.status !== 'Cancelled'
  );
  return latestBy(mine, introDate, (t) => t <= start && t > after);
}
