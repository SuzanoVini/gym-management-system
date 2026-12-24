import { withoutRepeats } from '../duplicates';

it('keeps the first of each row, ignoring capitals and outer spaces', () => {
  const rows = [
    { name: 'Ava Example', date: '2026-01-05' },
    { name: ' ava example ', date: '2026-01-05' },
    { name: 'Ava Example', date: '2026-01-06' },
  ];
  expect(withoutRepeats(rows, (row) => [row.name, row.date])).toEqual([rows[0], rows[2]]);
});
