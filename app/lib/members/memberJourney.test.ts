import type { Hold } from '@/types';
import { buildJourneyEvents } from './memberJourney';

it('leaves a hold cancelled entirely out of the member journey', () => {
  const holds = [
    { id: 'real', name: 'Jane Doe', start: '2026-03-01', end: '2026-04-01' },
    { id: 'cancelled', name: 'Jane Doe', start: '2026-09-01', end: '2026-09-01' },
  ] as Hold[];
  const events = buildJourneyEvents([], [], holds, []);
  expect(events.map((e) => e.date)).toEqual(['2026-03-01']);
});
