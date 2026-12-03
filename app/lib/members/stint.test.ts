import type { Cancellation, Intro, Signup } from '@/types';
import { stintIntro, stintSignup } from './stint';

const intro = (date: string, extra: Partial<Intro> = {}) =>
  ({ name: 'Sam Lee', date, ...extra }) as Intro;
const signup = (membership_date: string) => ({ name: 'Sam Lee', membership_date }) as Signup;
const cancellation = (date: string) => ({ name: 'Sam Lee', date }) as Cancellation;

describe('stintIntro', () => {
  const intros = [intro('2026-01-05'), intro('2026-08-20')];

  it('credits the first signup to the first intro', () => {
    expect(stintIntro(intros, [cancellation('2026-04-01')], 'sam lee', '2026-01-10')?.date).toBe(
      '2026-01-05'
    );
  });

  it('credits a rejoin to the intro taken after the cancellation', () => {
    expect(stintIntro(intros, [cancellation('2026-04-01')], 'Sam Lee', '2026-09-01')?.date).toBe(
      '2026-08-20'
    );
  });

  it('gives a rejoin with no new intro no intro at all', () => {
    expect(
      stintIntro([intro('2026-01-05')], [cancellation('2026-04-01')], 'Sam Lee', '2026-09-01')
    ).toBeUndefined();
  });

  it('ignores cancelled bookings, spam and future intros', () => {
    const noise = [
      intro('2026-08-25', { status: 'Cancelled' }),
      intro('2026-08-26', { is_spam: true }),
      intro('2026-10-01'),
    ];
    expect(stintIntro([...intros, ...noise], [], 'Sam Lee', '2026-09-01')?.date).toBe('2026-08-20');
  });
});

describe('stintSignup', () => {
  const signups = [signup('2026-01-10'), signup('2026-09-01')];

  it('pairs each cancellation with the signup that started its stint', () => {
    expect(stintSignup(signups, 'Sam Lee', '2026-04-01')?.membership_date).toBe('2026-01-10');
    expect(stintSignup(signups, 'Sam Lee', '2026-12-01')?.membership_date).toBe('2026-09-01');
  });

  it('finds nothing when the cancellation predates every signup', () => {
    expect(stintSignup(signups, 'Sam Lee', '2025-12-01')).toBeUndefined();
  });
});
