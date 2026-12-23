import { getEmailReceivedOn, getEmailTextBody, getZenPlannerCancellationEmails } from '@/lib/gmail';
import {
  type ParsedCancellation,
  parseCancellationEmail,
} from '@/lib/services/cancellation-parser';
import { createAdminClient } from '@/lib/supabase/admin';
import { holdChangesForCancellation } from '@/lib/utils/holds';

function ageToGroup(age: number): string | null {
  if (age >= 3 && age <= 6) {
    return '3-6 YO';
  }
  if (age >= 7 && age <= 9) {
    return '7-9 YO';
  }
  if (age >= 10 && age <= 15) {
    return '10-15 YO';
  }
  if (age >= 16) {
    return 'Adult';
  }
  return null;
}

function calculateAgeGroup(birthDate: string, asOfDate: string): string | null {
  const birth = new Date(birthDate);
  const reference = new Date(asOfDate);
  if (Number.isNaN(birth.getTime()) || Number.isNaN(reference.getTime())) {
    return null;
  }

  let age = reference.getFullYear() - birth.getFullYear();
  const monthDelta = reference.getMonth() - birth.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && reference.getDate() < birth.getDate())) {
    age--;
  }

  return ageToGroup(age);
}

type AdminClient = ReturnType<typeof createAdminClient>;

interface CancellationTarget {
  name: string;
  date: string;
  nameKey: string;
}

export interface ImportCounts {
  imported: number;
  skipped: number;
}

async function closeActiveHold(
  supabase: AdminClient,
  target: CancellationTarget,
  errors: string[]
): Promise<void> {
  const { data: openHolds, error: readError } = await supabase
    .from('holds')
    .select('id, start, end')
    .eq('name_normalized', target.nameKey)
    .or(`end.is.null,end.gte.${target.date}`)
    .order('start', { ascending: false });
  if (readError) {
    errors.push(`Hold lookup failed for ${target.name}: ${readError.message}`);
    return;
  }
  const closed: { id: string; end: string | null }[] = [];
  for (const change of holdChangesForCancellation(openHolds ?? [], target.date)) {
    const { error: closeError } = await supabase
      .from('holds')
      .update({ end: change.end })
      .eq('id', change.id);
    if (closeError) {
      errors.push(`Hold close failed for ${target.name}: ${closeError.message}`);
    } else {
      closed.push({ id: change.id, end: openHolds?.find((h) => h.id === change.id)?.end ?? null });
    }
  }
  if (closed.length > 0) {
    // Kept so an undone cancellation can give the hold back.
    const { error } = await supabase
      .from('cancellations')
      .update({ closed_holds: closed })
      .eq('name_normalized', target.nameKey)
      .eq('date', target.date);
    if (error) {
      errors.push(`Hold history failed for ${target.name}: ${error.message}`);
    }
  }
}

async function applyAgeGroup(
  supabase: AdminClient,
  target: CancellationTarget,
  errors: string[]
): Promise<void> {
  const { data: member } = await supabase
    .from('members')
    .select('birth_date')
    .eq('name_normalized', target.nameKey)
    .limit(1)
    .maybeSingle<{ birth_date: string | null }>();

  if (!member?.birth_date) {
    return;
  }

  const ageGroup = calculateAgeGroup(member.birth_date, target.date);
  if (!ageGroup) {
    return;
  }

  const { error: ageError } = await supabase
    .from('cancellations')
    .update({ age_group: ageGroup })
    .eq('name_normalized', target.nameKey)
    .eq('date', target.date);
  if (ageError) {
    errors.push(`Age group update failed for ${target.name}: ${ageError.message}`);
  }
}

/**
 * Same person, same last day: either already on file, or cancelled again after an undo.
 * Only a later email reopens it.
 */
async function reopenCancellation(
  supabase: AdminClient,
  parsed: ParsedCancellation,
  receivedOn: string | null
) {
  const { error } = await supabase
    .from('cancellations')
    .update({ received_on: receivedOn, undone_on: null, undone_reason: null })
    .eq('name_normalized', parsed.name.toLowerCase().trim())
    .eq('date', parsed.date ?? '')
    .or(`received_on.is.null,received_on.lt.${receivedOn ?? '0001-01-01'}`);
  return error;
}

async function storeCancellation(
  supabase: AdminClient,
  parsed: ParsedCancellation,
  receivedOn: string | null,
  counts: ImportCounts
) {
  const { data: inserted, error: insertError } = await supabase
    .from('cancellations')
    .upsert(
      {
        name: parsed.name,
        date: parsed.date,
        reason: parsed.reason,
        month: parsed.month,
        year: parsed.year,
        source: 'cron',
        received_on: receivedOn,
      },
      { onConflict: 'name_normalized,date', ignoreDuplicates: true }
    )
    .select('id');

  if (insertError) {
    return insertError;
  }

  if (inserted?.length) {
    counts.imported++;
    return null;
  }
  counts.skipped++;
  return reopenCancellation(supabase, parsed, receivedOn);
}

async function importCancellationMessage(
  supabase: AdminClient,
  messageId: string,
  errors: string[],
  counts: ImportCounts
): Promise<boolean> {
  const [body, receivedOn] = await Promise.all([
    getEmailTextBody(messageId),
    getEmailReceivedOn(messageId),
  ]);
  const parsed = parseCancellationEmail(body);

  if (!parsed) {
    errors.push(`Could not parse email ${messageId}`);
    return false;
  }

  if (!parsed.date) {
    errors.push(`No effective date in email ${messageId} for ${parsed.name}`);
    return false;
  }

  const storeError = await storeCancellation(supabase, parsed, receivedOn, counts);
  if (storeError) {
    errors.push(`Insert failed for ${parsed.name}: ${storeError.message}`);
    return false;
  }

  const target: CancellationTarget = {
    name: parsed.name,
    date: parsed.date,
    nameKey: parsed.name.toLowerCase().trim(),
  };

  await closeActiveHold(supabase, target, errors);
  await applyAgeGroup(supabase, target, errors);
  return true;
}

/** Emails already read. A cancellation staff deleted or re-dated must not come back. */
async function unreadMessageIds(
  supabase: AdminClient,
  messages: { id?: string | null }[]
): Promise<string[]> {
  const ids = messages.flatMap((message) => message.id ?? []);
  const { data, error } = await supabase
    .from('zenplanner_cancellation_emails')
    .select('message_id')
    .in('message_id', ids);
  if (error) {
    throw new Error(`Failed to read processed emails: ${error.message}`);
  }
  const read = new Set(data.map((row) => row.message_id));
  // Gmail lists newest first; oldest first keeps a moved last day in order.
  return ids.filter((id) => !read.has(id)).reverse();
}

async function importCancellationMessages(
  supabase: AdminClient,
  errors: string[],
  counts: ImportCounts
): Promise<number> {
  const messages = await getZenPlannerCancellationEmails();

  for (const id of await unreadMessageIds(supabase, messages)) {
    try {
      if (await importCancellationMessage(supabase, id, errors, counts)) {
        const { error } = await supabase
          .from('zenplanner_cancellation_emails')
          .upsert({ message_id: id });
        if (error) {
          errors.push(`Could not mark email ${id} as read: ${error.message}`);
        }
      }
    } catch (err) {
      errors.push(`Error processing message ${id}: ${String(err)}`);
    }
  }

  return messages.length;
}

// Creates the service-role client up front, as the route did before calling
// the import, and returns the runner that uses it.
export function createCancellationImport(): (
  errors: string[],
  counts: ImportCounts
) => ReturnType<typeof importCancellationMessages> {
  const supabase = createAdminClient();
  return (errors, counts) => importCancellationMessages(supabase, errors, counts);
}
