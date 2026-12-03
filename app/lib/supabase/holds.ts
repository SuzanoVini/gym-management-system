// app/lib/supabase/holds.ts

import type { PostgrestResponse, PostgrestSingleResponse } from '@supabase/supabase-js';
import { holdChangesForCancellation } from '@/lib/utils/holds';
import type { Hold, HoldFormData } from '@/types';
import { supabase } from './client';

// HOLDS
export const fetchHolds = async (): Promise<Hold[]> => {
  const { data, error } = (await supabase
    .from('holds')
    .select('*')
    .order('created_at', { ascending: false })) as PostgrestResponse<Hold>;

  if (error) {
    throw error;
  }
  return data || [];
};

export const createHold = async (hold: HoldFormData) => {
  const { data, error } = (await supabase
    .from('holds')
    .insert([hold])
    .select()
    .single()) as PostgrestSingleResponse<Hold>;

  if (error) {
    throw error;
  }
  return data;
};

export const updateHold = async (id: string, updates: Partial<HoldFormData>) => {
  const { data, error } = (await supabase
    .from('holds')
    .update(updates)
    .eq('id', id)
    .select()
    .single()) as PostgrestSingleResponse<Hold>;

  if (error) {
    throw error;
  }
  return data;
};

export const deleteHold = async (id: string) => {
  const { error } = await supabase.from('holds').delete().eq('id', id);

  if (error) {
    throw error;
  }
};

export const subscribeToHolds = (callback: (payload: unknown) => void) => {
  return supabase
    .channel('holds-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'holds' }, callback)
    .subscribe();
};

export const closeActiveHold = async (name: string, cancellationDate: string): Promise<void> => {
  const { data: openHolds, error: readError } = await supabase
    .from('holds')
    .select('id, start, end')
    // Exact key, not ilike: "%" or "_" in a name would match other members' holds.
    .eq('name_normalized', name.toLowerCase().trim())
    .or(`end.is.null,end.gte.${cancellationDate}`)
    .order('start', { ascending: false });
  if (readError) {
    throw readError;
  }
  for (const change of holdChangesForCancellation(openHolds ?? [], cancellationDate)) {
    const { error } = await supabase.from('holds').update({ end: change.end }).eq('id', change.id);
    if (error) {
      throw error;
    }
  }
};
