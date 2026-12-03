// app/lib/supabase/intros.ts

import type { PostgrestResponse, PostgrestSingleResponse } from '@supabase/supabase-js';
import { escapeIlike } from '@/lib/utils/normalizePersonKey';
import type {
  ClassHistory,
  ClassHistoryFormData,
  FollowUpNote,
  FollowUpNoteFormData,
  Intro,
  IntroFormData,
} from '@/types';
import { supabase } from './client';

export {
  clearFollowUpReminder,
  dismissFollowUp,
  fetchFollowUpNotes,
  fetchFollowUpNotesByPerson,
  setFollowUpReminder,
  undoDismissFollowUp,
} from './intros/followUpGroups';
export {
  buildSpamGroupFilter,
  countSpamGroup,
  dismissSpamWarning,
  fetchSpamIntros,
  markSpamGroup,
  restoreSpamGroup,
  undoSpamMark,
} from './intros/spam';
export { subscribeToFollowUpNotes, subscribeToIntros } from './intros/subscriptions';

// ============= INTRO CLASS HISTORY FUNCTIONS =============
// Fetch class history for a specific intro
export const fetchIntroClassHistory = async (introId: string) => {
  const { data, error } = (await supabase
    .from('intro_class_history')
    .select('*')
    .eq('intro_id', introId)
    .order('created_at', { ascending: false })) as PostgrestResponse<ClassHistory>;

  if (error) {
    throw error;
  }
  return data || [];
};

// Add a new class to intro history
export const addIntroClassHistory = async (historyEntry: ClassHistoryFormData) => {
  const { data, error } = (await supabase
    .from('intro_class_history')
    .insert([historyEntry])
    .select()
    .single()) as PostgrestSingleResponse<ClassHistory>;

  if (error) {
    throw error;
  }
  return data;
};

// Update a class history entry
export const updateIntroClassHistory = async (
  id: string,
  updates: Partial<ClassHistoryFormData>
) => {
  const { data, error } = (await supabase
    .from('intro_class_history')
    .update(updates)
    .eq('id', id)
    .select()
    .single()) as PostgrestSingleResponse<ClassHistory>;

  if (error) {
    throw error;
  }
  return data;
};

// Delete a class history entry
export const deleteIntroClassHistory = async (id: string) => {
  const { error } = await supabase.from('intro_class_history').delete().eq('id', id);

  if (error) {
    throw error;
  }
};

// Update intro status
export const updateIntroStatus = async (
  id: string,
  status: 'Active' | 'Cancelled' | 'Completed'
) => {
  const { data, error } = (await supabase
    .from('intros')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()) as PostgrestSingleResponse<Intro>;

  if (error) {
    throw error;
  }
  return data;
};

// INTROS
export const fetchIntros = async (): Promise<Intro[]> => {
  let allIntros: Intro[] = [];
  let from = 0;
  const pageSize = 1000;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = (await supabase
      .from('intros')
      .select(`
        *,
        follow_up_notes (
          id,
          note,
          created_at,
          staff_name
        )
      `)
      .eq('is_spam', false)
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1)) as PostgrestResponse<Intro>;

    if (error) {
      throw error;
    }

    if (data && data.length > 0) {
      allIntros = [...allIntros, ...data];
      from += pageSize;
      hasMore = data.length === pageSize; // Continue if we got a full page
    } else {
      hasMore = false;
    }
  }

  return allIntros;
};

export const createIntro = async (intro: IntroFormData) => {
  const { data, error } = (await supabase
    .from('intros')
    .insert([intro])
    .select()
    .single()) as PostgrestSingleResponse<Intro>;

  if (error) {
    throw error;
  }
  return data;
};

export const updateIntro = async (id: string, updates: Partial<IntroFormData>) => {
  const { data, error } = (await supabase
    .from('intros')
    .update(updates)
    .eq('id', id)
    .select()
    .single()) as PostgrestSingleResponse<Intro>;

  if (error) {
    throw error;
  }
  return data;
};

export const deleteIntro = async (id: string) => {
  const { error } = await supabase.from('intros').delete().eq('id', id);

  if (error) {
    throw error;
  }
};

// FOLLOW-UP NOTES
export const createFollowUpNote = async (note: FollowUpNoteFormData) => {
  const { data, error } = (await supabase
    .from('follow_up_notes')
    .insert([note])
    .select()
    .single()) as PostgrestSingleResponse<FollowUpNote>;

  if (error) {
    throw error;
  }

  // Update last_follow_up on intro
  await supabase
    .from('intros')
    .update({
      last_follow_up: new Date().toISOString(),
      follow_up_status: 'Contacted',
    })
    .eq('id', note.intro_id);

  return data;
};

export const updateFollowUpNote = async (id: string, note: string) => {
  const { data, error } = (await supabase
    .from('follow_up_notes')
    .update({ note })
    .eq('id', id)
    .select()
    .single()) as PostgrestSingleResponse<FollowUpNote>;

  if (error) {
    throw error;
  }
  return data;
};

export const deleteFollowUpNote = async (id: string) => {
  const { error } = await supabase.from('follow_up_notes').delete().eq('id', id);

  if (error) {
    throw error;
  }
};

export const toggleFollowUpDone = async (
  id: string,
  currentStatus: string | null | undefined
): Promise<void> => {
  const newStatus = currentStatus ? null : 'Done';
  const { error } = await supabase
    .from('intros')
    .update({ follow_up_status: newStatus })
    .eq('id', id);
  if (error) {
    throw error;
  }
};

// FOLLOW-UP SYSTEM (followup_1_at / followup_2_at)

export const fetchRecentIntros = async (): Promise<Intro[]> => {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const cutoffDate = thirtyDaysAgo.toISOString().slice(0, 10);
  const cutoffTs = thirtyDaysAgo.toISOString();

  const { data, error } = (await supabase
    .from('intros')
    .select('*, follow_up_notes(id, note, created_at, staff_name)')
    .eq('is_spam', false)
    .or(`date.gte.${cutoffDate},created_at.gte.${cutoffTs}`)
    .order('date', { ascending: false })) as PostgrestResponse<Intro>;

  if (error) {
    throw error;
  }
  return data || [];
};

export const markFollowUp1 = async (id: string): Promise<void> => {
  const { error } = await supabase
    .from('intros')
    .update({ followup_1_at: new Date().toISOString() })
    .eq('id', id);
  if (error) {
    throw error;
  }
};

export const markFollowUp2 = async (id: string): Promise<void> => {
  // Guard: verify followup_1_at is set before writing
  // spam-gate: allow — lookup by id of a row the user already sees
  const { data } = await supabase.from('intros').select('followup_1_at').eq('id', id).single();
  if (!data?.followup_1_at) {
    return;
  }

  const { error } = await supabase
    .from('intros')
    .update({ followup_2_at: new Date().toISOString() })
    .eq('id', id);
  if (error) {
    throw error;
  }
};

export const clearFollowUp1 = async (id: string): Promise<void> => {
  const { error } = await supabase
    .from('intros')
    .update({ followup_1_at: null, followup_2_at: null })
    .eq('id', id);
  if (error) {
    throw error;
  }
};

export const clearFollowUp2 = async (id: string): Promise<void> => {
  const { error } = await supabase.from('intros').update({ followup_2_at: null }).eq('id', id);
  if (error) {
    throw error;
  }
};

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
