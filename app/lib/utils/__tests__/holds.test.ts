import { holdChangesForCancellation, isActiveHold, isCancelledHold } from '../holds';

const NOW = new Date('2026-07-16T12:00:00Z');

describe('isActiveHold', () => {
  it('counts a started, open-ended hold as active', () => {
    expect(isActiveHold({ start: '2026-07-01' }, NOW)).toBe(true);
  });

  it('counts a hold spanning now as active', () => {
    expect(isActiveHold({ start: '2026-07-01', end: '2026-08-01' }, NOW)).toBe(true);
  });

  it('excludes upcoming holds', () => {
    expect(isActiveHold({ start: '2026-08-01', end: '2026-09-01' }, NOW)).toBe(false);
  });

  it('excludes ended holds', () => {
    expect(isActiveHold({ start: '2026-05-01', end: '2026-06-01' }, NOW)).toBe(false);
  });

  it('excludes holds with no start date', () => {
    expect(isActiveHold({}, NOW)).toBe(false);
  });
});

describe('isCancelledHold', () => {
  it('treats a hold ending on its start date as cancelled entirely', () => {
    expect(isCancelledHold({ start: '2026-07-16', end: '2026-07-16' })).toBe(true);
    // the day it would have started, it is still not active
    expect(isActiveHold({ start: '2026-07-16', end: '2026-07-16' }, NOW)).toBe(false);
  });

  it('leaves real and open-ended holds alone', () => {
    expect(isCancelledHold({ start: '2026-07-01', end: '2026-08-01' })).toBe(false);
    expect(isCancelledHold({ start: '2026-07-01' })).toBe(false);
  });
});

describe('holdChangesForCancellation', () => {
  it('ends holds running on the cancellation date and leaves later ones alone', () => {
    const open = [
      { id: 'future', start: '2026-09-01', end: '2026-10-01' },
      { id: 'running', start: '2026-07-01', end: '2026-08-15' },
      { id: 'open-ended', start: '2026-06-01' },
      { id: 'already-cancelled', start: '2026-08-01', end: '2026-08-01' },
    ];
    // 'future' may be a rejoiner's new stint when an old cancellation email is replayed
    expect(holdChangesForCancellation(open, '2026-07-20')).toEqual([
      { id: 'running', end: '2026-07-20' },
      { id: 'open-ended', end: '2026-07-20' },
    ]);
  });
});
