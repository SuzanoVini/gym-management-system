import type { Hold } from '@/types';

/**
 * A hold cancelled entirely (a class attended before 30 days, or called off before it began) is
 * kept with its end on or before its start. The row stays because the hold import keys on name +
 * start date and would bring a deleted one back, so every check treats it as no hold at all.
 */
export function isCancelledHold(hold: Pick<Hold, 'start' | 'end'>): boolean {
  return !!hold.start && !!hold.end && hold.end <= hold.start;
}

/**
 * A hold is active when it has started and hasn't ended yet — open-ended
 * holds (no end date) stay active until closed.
 */
export function isActiveHold(hold: Pick<Hold, 'start' | 'end'>, now: Date = new Date()): boolean {
  if (!hold.start || isCancelledHold(hold)) {
    return false;
  }
  const end = hold.end ? new Date(hold.end) : null;
  return new Date(hold.start) <= now && (!end || end >= now);
}

type HoldDates = Pick<Hold, 'id' | 'start' | 'end'>;

/**
 * Holds a membership cancellation closes: any hold running on the cancellation date (started on or
 * before it, not ended, not cancelled entirely) ends on that date. A hold starting later is left
 * alone. The cancellation import replays old emails, and a later hold may belong to a rejoined
 * member's new stint.
 */
export function holdChangesForCancellation(
  openHolds: HoldDates[],
  cancellationDate: string
): { id: string; end: string }[] {
  return openHolds
    .filter((hold) => !!hold.start && hold.start <= cancellationDate && !isCancelledHold(hold))
    .map((hold) => ({ id: hold.id, end: cancellationDate }));
}
