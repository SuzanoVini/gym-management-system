// hooks/useSignups.ts
import { useCallback, useEffect, useState } from 'react';
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh';
import { errorHandler } from '@/lib/errorHandler';
import { supabase } from '@/lib/supabase/client';
import { markMostRecentIntroAsSignedUp } from '@/lib/supabase/intros';
import { checkMemberStatus } from '@/lib/supabase/memberStatus';
import {
  createSignup,
  deleteSignup,
  fetchSignups,
  subscribeToSignups,
  updateSignup,
} from '@/lib/supabase/signups';
import { yearFromDate } from '@/lib/utils/date.utils';
import { alreadyThere } from '@/lib/utils/duplicates';
import { escapeIlike } from '@/lib/utils/normalizePersonKey';
import { signupSchema, validate } from '@/lib/validations';
import type { Signup, SignupFormData } from '@/types';

/** The same membership again is refused on the same day, and asked about on another. */
async function isNewSignup(signup: {
  name: string;
  membership: string;
  membership_date?: string | undefined;
}) {
  const { name, membership, membership_date: date } = signup;
  const { data: before } = await supabase
    .from('signups')
    .select('membership_date')
    .ilike('name', escapeIlike(name.trim()))
    .eq('membership', membership)
    .order('membership_date', { ascending: false });
  if (before?.some((row) => row.membership_date === date)) {
    throw alreadyThere(`${name} already has a ${membership} sign-up on that date.`);
  }
  const { isCurrentMember, signupDate } = await checkMemberStatus(name.trim());
  if (!isCurrentMember) {
    return true;
  }
  const notice = `${name} is already an active member (signed up ${signupDate}).`;
  if (before?.length && !window.confirm(`${notice} Add another sign-up anyway?`)) {
    return false;
  }
  errorHandler.notify(notice, 'warning');
  return true;
}

export const useSignups = () => {
  const [signups, setSignups] = useState<Signup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const loadSignups = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchSignups();
      setSignups(data);
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Failed to load signups');
      setError(error);
      errorHandler.handle(error, 'loadSignups');
    } finally {
      setLoading(false);
    }
  }, []);

  const silentRefresh = useCallback(async () => {
    try {
      const data = await fetchSignups();
      setSignups(data);
    } catch (err) {
      errorHandler.handle(err, 'useSignups.silentRefresh');
    }
  }, []);

  const addSignup = useCallback(
    async (signup: SignupFormData) => {
      // Validate data before sending to database
      const validation = validate(signupSchema, signup);

      if (!validation.success || !validation.data) {
        const errorMessage = validation.errors?.join('\n') || 'Validation failed';
        errorHandler.notify(errorMessage, 'error');
        throw new Error(errorMessage);
      }

      try {
        if (!(await isNewSignup(validation.data))) {
          return;
        }
        const year = validation.data.membership_date
          ? yearFromDate(validation.data.membership_date)
          : undefined;
        await createSignup({ ...validation.data, ...(year !== undefined ? { year } : {}) });
        await markMostRecentIntroAsSignedUp(
          validation.data.name,
          validation.data.membership_date
        ).catch(() => {
          // Silently ignore sync errors
        });
        await loadSignups();
        errorHandler.notify('Signup added successfully', 'success');
      } catch (err) {
        errorHandler.handle(err, 'addSignup');
        throw err;
      }
    },
    [loadSignups]
  );

  const editSignup = useCallback(
    async (id: string, updates: Partial<SignupFormData>) => {
      try {
        await updateSignup(id, updates);
        if (updates.name) {
          await markMostRecentIntroAsSignedUp(
            updates.name as Signup['name'],
            updates.membership_date as string | undefined
          ).catch(() => {
            // Silently ignore sync errors
          });
        }
        await loadSignups();
        errorHandler.notify('Signup updated successfully', 'success');
      } catch (err) {
        errorHandler.handle(err, 'editSignup');
        throw err;
      }
    },
    [loadSignups]
  );

  const removeSignup = useCallback(
    async (id: string, name: string) => {
      if (typeof window !== 'undefined') {
        const confirmed = window.confirm(`Delete signup for ${name}?`);
        if (!confirmed) {
          return;
        }
      }

      try {
        await deleteSignup(id);
        await loadSignups();
        errorHandler.notify('Signup deleted successfully', 'success');
      } catch (err) {
        errorHandler.handle(err, 'removeSignup');
        throw err;
      }
    },
    [loadSignups]
  );

  useEffect(() => {
    void loadSignups();
  }, [loadSignups]);

  useRealtimeRefresh(subscribeToSignups, silentRefresh);

  return {
    signups,
    loading,
    error,
    refresh: loadSignups,
    silentRefresh,
    addSignup,
    editSignup,
    removeSignup,
  };
};
