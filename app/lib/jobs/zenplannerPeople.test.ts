/**
 * @jest-environment node
 */
import { parsePerson } from './zenplannerPeople';

// Shape copied from a real delivery, with every value made up.
const body = (overrides: Record<string, string> = {}) =>
  new URLSearchParams({
    personId: 'PERSON-1',
    familyId: 'FAMILY-1',
    firstName: ' Jamie ',
    lastName: 'Example',
    birthDate: '2019-02-03T00:00',
    email: 'jamie@example.com',
    phoneNumber: '',
    phone: '604 555 0100',
    status: 'STUDENT',
    membershipType: '',
    ...overrides,
  }).toString();

it('reads a person', () => {
  expect(parsePerson(body(), '2026-12-01T10:00:00Z')).toEqual({
    person_id: 'PERSON-1',
    family_id: 'FAMILY-1',
    name: 'Jamie Example',
    birth_date: '2019-02-03',
    email: 'jamie@example.com',
    phone: '604 555 0100',
    status: 'STUDENT',
    happened_at: '2026-12-01T10:00:00Z',
  });
});

it("orders by Zen Planner's own update time when it is sent", () => {
  const lastUpdated = "{ts '2026-12-23 11:12:41'}";
  expect(parsePerson(body({ lastUpdated }), 'now')?.happened_at).toBe(
    '2026-12-23 11:12:41 America/Vancouver'
  );
});

it('drops a bad birth date but keeps the person', () => {
  expect(parsePerson(body({ birthDate: '2019-02-30' }), 'now')?.birth_date).toBeNull();
  expect(parsePerson(body({ birthDate: '' }), 'now')?.birth_date).toBeNull();
});

it('ignores records without an id, a name or a known status', () => {
  expect(parsePerson(body({ personId: '' }), 'now')).toBeNull();
  expect(parsePerson(body({ firstName: '', lastName: '' }), 'now')).toBeNull();
  expect(parsePerson(body({ status: '' }), 'now')).toBeNull();
});
