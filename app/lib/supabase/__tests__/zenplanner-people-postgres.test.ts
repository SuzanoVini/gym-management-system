/**
 * @jest-environment node
 *
 * The people feed and the cancellation lifecycle, against the real migrations.
 */
import type { PGlite } from '@electric-sql/pglite';
import { createMigratedDb } from '../testing/migratedDb';

jest.setTimeout(60_000);

let db: PGlite;

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'America/Vancouver',
  });

async function person(...args: [string, string, string, number, string?]) {
  const [id, name, status, offset, birth_date] = args;
  await db.query('SELECT record_zenplanner_people($1::jsonb)', [
    JSON.stringify([
      {
        person_id: id,
        name,
        status,
        happened_at: `${day(offset)} 12:00:00 America/Vancouver`,
        birth_date,
      },
    ]),
  ]);
}

async function cancel(name: string, received: number, lastDay: number, extra = '') {
  await db.exec(
    `INSERT INTO cancellations (month, name, date, received_on, source ${extra && ', kind'})
     VALUES ('Dec', '${name}', '${day(lastDay)}', '${day(received)}', 'cron' ${extra && `, '${extra}'`})`
  );
}

async function checkin(id: string, offset: number, dropIn = false) {
  await db.exec(
    `INSERT INTO zenplanner_checkins (attendance_id, person_id, class_name, class_date, class_time, is_drop_in)
     VALUES ('${id}${offset}', '${id}', 'Kids', '${day(offset)}', '4:00 PM', ${dropIn})`
  );
}

/** A hold to day 10 that the person's only cancellation, five days ago, cut short. */
async function cutHold(name: string) {
  const [hold] = await rows<{ id: string }>(
    `INSERT INTO holds (month, name, start, "end") VALUES ('Dec', '${name}', '${day(-20)}', '${day(-5)}') RETURNING id`
  );
  await db.query('UPDATE cancellations SET closed_holds = $1::jsonb', [
    JSON.stringify([{ id: hold?.id, end: day(10) }]),
  ]);
}

const sync = () => db.query('SELECT sync_zenplanner_members()');
const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows;
const undone = async (name: string) =>
  (
    await rows<{ r: string | null }>(
      `SELECT undone_reason r FROM cancellations WHERE name='${name}' ORDER BY date`
    )
  ).map((row) => row.r);

beforeAll(async () => {
  db = await createMigratedDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.exec(
    'TRUNCATE cancellations, holds, members, zenplanner_people, zenplanner_checkins CASCADE'
  );
});

describe('members follow the people feed', () => {
  it('adds a new student and never a prospect', async () => {
    await person('p1', 'New Kid', 'STUDENT', -1, '2019-02-03');
    await person('p2', 'Just Asking', 'PROSPECT', -1);
    await sync();
    expect(await rows('SELECT name, status, birth_date, zp_person_id FROM members')).toEqual([
      { name: 'New Kid', status: 'Active', birth_date: '3-Feb-2019', zp_person_id: 'p1' },
    ]);
  });

  it('links an existing member, keeps the plan and a hold, and marks a leaver inactive', async () => {
    await db.exec(`INSERT INTO members (name, status, membership_type, birth_date, plan_synced_at)
      VALUES ('Held Member', 'On Hold', 'Flex', '3-Feb-2019', '2026-01-01'),
             ('Gone Member', 'Active', 'Flex', NULL, '2026-01-01')`);
    await person('p1', 'Held Member', 'STUDENT', -1, '2019-02-03');
    await person('p2', 'Gone Member', 'ALUMNI', -1);
    await sync();
    expect(
      await rows('SELECT zp_person_id, status, membership_type FROM members ORDER BY zp_person_id')
    ).toEqual([
      { zp_person_id: 'p1', status: 'On Hold', membership_type: 'Flex' },
      { zp_person_id: 'p2', status: 'Inactive', membership_type: 'Flex' },
    ]);
  });

  it('does not link when the birth dates disagree or two people share the name', async () => {
    await db.exec(`INSERT INTO members (name, status, birth_date)
      VALUES ('Same Name', 'Active', '3-Feb-2019'), ('Twin Name', 'Active', NULL)`);
    await person('p1', 'Same Name', 'STUDENT', -1, '1980-02-03');
    await person('p2', 'Twin Name', 'STUDENT', -1);
    await person('p3', 'Twin Name', 'ALUMNI', -1);
    await sync();
    expect(await rows('SELECT 1 FROM members WHERE zp_person_id IS NOT NULL')).toEqual([]);
  });

  it('ignores a delivery older than the stored one, and one older than the roster upload', async () => {
    await db.exec(`INSERT INTO members (name, status, plan_synced_at)
      VALUES ('Fresh Upload', 'Active', now())`);
    await person('p1', 'Fresh Upload', 'ALUMNI', -2);
    await person('p1', 'Fresh Upload', 'STUDENT', -5);
    await sync();
    expect(await rows('SELECT status FROM zenplanner_people')).toEqual([{ status: 'ALUMNI' }]);
    expect(await rows('SELECT status FROM members')).toEqual([{ status: 'Active' }]);
  });
});

describe('a cancellation undoes itself', () => {
  it('when the person trains after the last day, and gives the hold back', async () => {
    await person('p1', 'Stays On', 'STUDENT', -1);
    await cancel('Stays On', -15, -5);
    await cutHold('Stays On');
    await checkin('p1', -3);
    await sync();
    expect(await undone('Stays On')).toEqual(['returned']);
    expect(await rows('SELECT counts FROM cancellations')).toEqual([{ counts: false }]);
    expect(await rows('SELECT "end"::text e FROM holds')).toEqual([{ e: day(10) }]);
  });

  it('but not on the student status alone, a drop-in, or before the last day', async () => {
    for (const [id, name, last] of [
      ['p1', 'Late Drop', -5],
      ['p2', 'Drop In', -5],
      ['p3', 'Still Paid', 5],
    ] as const) {
      await person(id, name, 'STUDENT', -1);
      await cancel(name, -15, last);
    }
    await checkin('p2', -3, true);
    await checkin('p3', -1);
    await sync();
    expect(await rows('SELECT 1 FROM cancellations WHERE undone_on IS NOT NULL')).toEqual([]);
  });

  it('and stands again when Zen Planner drops the person after all', async () => {
    await person('p1', 'Late Drop', 'STUDENT', -2);
    await cancel('Late Drop', -15, -5);
    await cutHold('Late Drop');
    await checkin('p1', -3);
    await sync();
    expect(await rows('SELECT "end"::text e FROM holds')).toEqual([{ e: day(10) }]);
    await person('p1', 'Late Drop', 'ALUMNI', 0);
    await sync();
    expect(await undone('Late Drop')).toEqual([null]);
    expect(await rows('SELECT "end"::text e FROM holds')).toEqual([{ e: day(-5) }]);
    // The check-in that undid it must not undo it again.
    await sync();
    expect(await undone('Late Drop')).toEqual([null]);
  });

  it('when they are reinstated within a week, while a later return is a new start', async () => {
    await cancel('Quick Back', -30, -12);
    await person('p1', 'Quick Back', 'STUDENT', -20);
    await person('p1', 'Quick Back', 'ALUMNI', -11);
    await person('p1', 'Quick Back', 'STUDENT', -9);
    await cancel('Rejoined', -90, -60);
    await person('p2', 'Rejoined', 'STUDENT', -70);
    await person('p2', 'Rejoined', 'ALUMNI', -59);
    await person('p2', 'Rejoined', 'STUDENT', -5);
    await checkin('p2', -3);
    await sync();
    expect(await undone('Quick Back')).toEqual(['returned']);
    expect(await undone('Rejoined')).toEqual([null]);
    expect(await rows(`SELECT status FROM members WHERE name='Rejoined'`)).toEqual([
      { status: 'Active' },
    ]);
  });

  it('when a newer email moves the last day', async () => {
    await person('p1', 'Moved Date', 'STUDENT', -1);
    await cancel('Moved Date', -10, 5);
    await db.exec(`INSERT INTO holds (month, name, start, "end")
      VALUES ('Dec', 'Moved Date', '${day(-20)}', '${day(5)}')`);
    await db.exec(`UPDATE cancellations SET closed_holds =
      (SELECT jsonb_build_array(jsonb_build_object('id', id, 'end', '${day(40)}')) FROM holds)`);
    await cancel('Moved Date', -2, 20);
    await sync();
    await sync();
    expect(await undone('Moved Date')).toEqual(['replaced', null]);
    // The hold the first date cut short now runs to the new one.
    expect(await rows('SELECT "end"::text e FROM holds')).toEqual([{ e: day(20) }]);
  });
});

it('counts only real exits', async () => {
  await cancel('Kind Left', -5, -1, 'left');
  await cancel('Kind Plan', -5, -1, 'plan_change');
  await cancel('Kind Asp', -5, -1, 'asp_ended');
  expect(await rows('SELECT name FROM cancellations WHERE counts')).toEqual([
    { name: 'Kind Left' },
  ]);
});

it('lists what needs attention', async () => {
  await person('p1', 'Late Drop', 'STUDENT', -1);
  await cancel('Late Drop', -15, -5);
  await person('p2', 'Silent Exit', 'STUDENT', -5);
  await person('p2', 'Silent Exit', 'ALUMNI', -2);
  await sync();
  const [row] = await rows<{ a: Record<string, { name: string }[]> }>(
    'SELECT cancellation_alerts() a'
  );
  expect(row?.a.needs_details).toHaveLength(1);
  expect(row?.a.still_student?.map((x) => x.name)).toEqual(['Late Drop']);
  expect(row?.a.left_without_email?.map((x) => x.name)).toEqual(['Silent Exit']);
});
