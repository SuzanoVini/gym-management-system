// app/lib/supabase/introSignup.ts

import { escapeIlike } from '@/lib/utils/normalizePersonKey';
import { supabase } from './client';

// With a signup date, only that stint's intros count (on or before it, after any earlier
// cancellation), so a rejoiner's old intro isn't credited again for the new signup.
export const markMostRecentIntroAsSignedUp = async (
  name: string,
  signupDate?: string | null
): Promise<void> => {
  const key = name.toLowerCase().trim();
  let query = supabase
    .from('intros')
    .select('id, signed_up')
    .eq('is_spam', false)
    .neq('status', 'Cancelled')
    .ilike('name', escapeIlike(key));
  if (signupDate) {
    // A failed read must not widen the window to an earlier stint's intro.
    const { data: priorCancellation, error: cancellationError } = await supabase
      .from('cancellations')
      .select('date')
      .eq('counts', true)
      .eq('name_normalized', key)
      .lt('date', signupDate)
      .order('date', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (cancellationError) {
      throw cancellationError;
    }
    query = query.lte('date', signupDate);
    if (priorCancellation?.date) {
      query = query.gt('date', priorCancellation.date);
    }
  }
  const { data: intro, error: introError } = await query
    .order('date', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (introError) {
    throw introError;
  }

  if (!intro || intro.signed_up === 'Yes') {
    return;
  }

  const { error } = await supabase.from('intros').update({ signed_up: 'Yes' }).eq('id', intro.id);

  if (error) {
    throw error;
  }
};
