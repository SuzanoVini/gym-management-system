import { createAdminClient } from '@/lib/supabase/admin';

type AdminClient = ReturnType<typeof createAdminClient>;

export interface ZenPlannerPerson {
  person_id: string;
  family_id: string | null;
  name: string;
  birth_date: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  /** When Zen Planner last changed the person, or when it told us if it doesn't say. */
  happened_at: string;
}

const STATUSES = new Set(['STUDENT', 'ALUMNI', 'PROSPECT']);

// Sent as "{ts '2026-12-23 11:12:41'}", in the gym's time zone.
function updatedAt(value: string | null): string | null {
  const [, date, time] = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec(value ?? '') ?? [];
  return date && time ? `${date} ${time} America/Vancouver` : null;
}

// A bad date would fail the whole batch, so anything that isn't a real day is dropped.
function realDay(value = ''): string | null {
  const isDay =
    /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.startsWith(value);
  return isDay ? value : null;
}

/** People deliveries are form-encoded. Null for staff-only records and anything without a status. */
export function parsePerson(body: string, receivedAt: string): ZenPlannerPerson | null {
  const p = new URLSearchParams(body);
  const text = (key: string) => p.get(key)?.trim() || null;
  const personId = text('personId');
  const name = [text('firstName'), text('lastName')].filter(Boolean).join(' ');
  const status = text('status')?.toUpperCase() ?? '';
  if (!personId || !name || !STATUSES.has(status)) {
    return null;
  }
  return {
    person_id: personId,
    family_id: text('familyId'),
    name,
    birth_date: realDay(text('birthDate')?.slice(0, 10)),
    email: text('email'),
    phone: text('phoneNumber') ?? text('phone'),
    status,
    happened_at: updatedAt(p.get('lastUpdated')) ?? receivedAt,
  };
}

async function recordPeople(
  client: AdminClient,
  events: { body: string; received_at: string }[]
): Promise<number> {
  const people = events.flatMap((e) => parsePerson(e.body, e.received_at) ?? []);
  if (people.length === 0) {
    return 0;
  }
  const { data, error } = await client.rpc('record_zenplanner_people', {
    people: people.map((person) => ({ ...person })),
  });
  if (error) {
    throw new Error(`Failed to record people: ${error.message}`);
  }
  return data;
}

/** Brings members and cancellations in line with everything Zen Planner has sent. */
export async function syncZenPlannerMembers(client: AdminClient = createAdminClient()) {
  const { data, error } = await client.rpc('sync_zenplanner_members');
  if (error) {
    throw new Error(`Failed to sync members: ${error.message}`);
  }
  return data;
}

/** Webhook path: one delivery, applied as it arrives. */
export async function applyPeopleWebhook(body: string) {
  const client = createAdminClient();
  const applied = await recordPeople(client, [{ body, received_at: new Date().toISOString() }]);
  return applied > 0 ? syncZenPlannerMembers(client) : null;
}

const PAGE = 500;

/**
 * Cron path: re-reads the raw deliveries, oldest first, from two days before the newest one
 * applied (from the start on the first run). Recovers anything the webhook stored but failed
 * to apply; older deliveries are ignored by the database.
 */
export async function replayPeople(): Promise<{ applied: number; sync: unknown }> {
  const client = createAdminClient();
  const { data: newest, error } = await client
    .from('zenplanner_people')
    .select('last_event_at')
    .order('last_event_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`Failed to read people: ${error.message}`);
  }
  const since = newest
    ? new Date(Date.parse(newest.last_event_at) - 2 * 24 * 60 * 60 * 1000).toISOString()
    : '1970-01-01T00:00:00Z';

  let applied = 0;
  let lastId = 0;
  for (;;) {
    const { data, error: readError } = await client
      .from('zenplanner_webhook_events')
      .select('id, body, received_at')
      .eq('feed', 'people')
      .gte('received_at', since)
      .gt('id', lastId)
      .order('id')
      .limit(PAGE);
    if (readError) {
      throw new Error(`Failed to read webhook events: ${readError.message}`);
    }
    applied += await recordPeople(client, data);
    lastId = data.at(-1)?.id ?? lastId;
    if (data.length < PAGE) {
      return { applied, sync: await syncZenPlannerMembers(client) };
    }
  }
}
