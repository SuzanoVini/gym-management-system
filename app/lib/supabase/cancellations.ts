// app/lib/supabase/cancellations.ts

import type { PostgrestResponse, PostgrestSingleResponse } from '@supabase/supabase-js';
import type { Cancellation, CancellationFormData } from '@/types';
import { supabase } from './client';

// CANCELLATIONS
/** Every cancellation that stands. Filter with `leftTheGym` before counting people who left. */
export const fetchCancellations = async (): Promise<Cancellation[]> => {
  const { data, error } = (await supabase
    .from('cancellations')
    .select('*')
    .is('undone_on', null)
    .order('created_at', { ascending: false })) as PostgrestResponse<Cancellation>;

  if (error) {
    throw error;
  }
  return data || [];
};

/** False for a plan change, or when only one of two programs ended. */
export const leftTheGym = (cancellation: Cancellation) => cancellation.counts !== false;

export const fetchCancellation = async (id: string): Promise<Cancellation> => {
  const { data, error } = (await supabase
    .from('cancellations')
    .select('*')
    .eq('id', id)
    .single()) as PostgrestSingleResponse<Cancellation>;

  if (error) {
    throw error;
  }
  return data;
};

export interface AlertPerson {
  id: string;
  name: string;
  date: string;
}

export interface CancellationAlerts {
  /** Ids of emailed cancellations nobody has filled in yet. */
  needs_details: string[];
  undone: AlertPerson[];
  still_student: AlertPerson[];
  left_without_email: AlertPerson[];
  people_feed_at: string | null;
}

export const fetchCancellationAlerts = async (): Promise<CancellationAlerts> => {
  const { data, error } = await supabase.rpc('cancellation_alerts');
  if (error) {
    throw error;
  }
  return data as unknown as CancellationAlerts;
};

export const createCancellation = async (cancellation: CancellationFormData) => {
  const { data, error } = (await supabase
    .from('cancellations')
    .insert([cancellation])
    .select()
    .single()) as PostgrestSingleResponse<Cancellation>;

  if (error) {
    throw error;
  }
  return data;
};

export const updateCancellation = async (id: string, updates: Partial<CancellationFormData>) => {
  const { data, error } = (await supabase
    .from('cancellations')
    .update(updates)
    .eq('id', id)
    .select()
    .single()) as PostgrestSingleResponse<Cancellation>;

  if (error) {
    throw error;
  }
  return data;
};

export const deleteCancellation = async (id: string) => {
  const { error } = await supabase.from('cancellations').delete().eq('id', id);

  if (error) {
    throw error;
  }
};

// Two listeners on one page need two channel names.
const subscribeOn = (channel: string) => (callback: (payload: unknown) => void) => {
  return supabase
    .channel(channel)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cancellations' }, callback)
    .subscribe();
};

export const subscribeToCancellations = subscribeOn('cancellations-changes');
export const subscribeToCancellationAlerts = subscribeOn('cancellation-alerts');
