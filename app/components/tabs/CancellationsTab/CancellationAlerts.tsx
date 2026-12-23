import { useCallback, useEffect, useState } from 'react';
import Modal from '@/components/ui/Modal';
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh';
import { errorHandler } from '@/lib/errorHandler';
import {
  type AlertPerson,
  type CancellationAlerts as Alerts,
  createCancellation,
  fetchCancellation,
  fetchCancellationAlerts,
  subscribeToCancellationAlerts,
  updateCancellation,
} from '@/lib/supabase/cancellations';
import { formatDate } from '@/lib/supabase/utils';
import { useSettingsStore } from '@/store/useSettingsStore';
import type { Cancellation, CancellationFormData } from '@/types';
import { CancellationForm } from '../forms/CancellationForm';

const FEED_SILENT_MS = 3 * 24 * 60 * 60 * 1000;

function PeopleLine({
  people,
  text,
  onOpen,
}: {
  people: AlertPerson[];
  text: string;
  onOpen?: (person: AlertPerson) => void;
}) {
  if (people.length === 0) {
    return null;
  }
  return (
    <li>
      {text}{' '}
      {people.map((person, index) => (
        <span key={person.id}>
          {index > 0 && ', '}
          {onOpen ? (
            <button type="button" className="font-medium underline" onClick={() => onOpen(person)}>
              {person.name}
            </button>
          ) : (
            <span className="font-medium">{person.name}</span>
          )}{' '}
          ({formatDate(person.date)})
        </span>
      ))}
    </li>
  );
}

const feedIsSilent = ({ people_feed_at: at }: Alerts) =>
  at !== null && Date.now() - Date.parse(at) > FEED_SILENT_MS;

const errorFrom = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

function AlertLists({
  alerts,
  onOpen,
  onRecord,
}: {
  alerts: Alerts;
  onOpen: (id: string) => void;
  onRecord: (cancellation: Partial<Cancellation>) => void;
}) {
  return (
    <ul className="mt-2 space-y-1 text-sm text-gray-600">
      <PeopleLine
        people={alerts.undone}
        text="Undone automatically, still training after their last day:"
      />
      <PeopleLine
        people={alerts.still_student}
        text="Past their last day but still active in Zen Planner:"
        onOpen={(person) => onOpen(person.id)}
      />
      <PeopleLine
        people={alerts.left_without_email}
        text="Dropped in Zen Planner without a cancellation email. Select a name to record why:"
        onOpen={({ name, date }) => onRecord({ name, date })}
      />
      {feedIsSilent(alerts) && (
        <li>
          Zen Planner has sent no member updates since{' '}
          {formatDate(alerts.people_feed_at?.slice(0, 10))}.
        </li>
      )}
    </ul>
  );
}

/** What Zen Planner did on its own, and the cancellations still missing their details. */
export default function CancellationAlerts() {
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [editing, setEditing] = useState<Partial<Cancellation> | null>(null);
  const [saving, setSaving] = useState(false);
  const reasons = useSettingsStore((s) => s.cancellationReasons);

  const load = useCallback(async () => {
    try {
      const next = await fetchCancellationAlerts();
      setAlerts(next);
      return next;
    } catch (err) {
      errorHandler.handle(errorFrom(err), 'CancellationAlerts.load');
      return null;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtimeRefresh(
    subscribeToCancellationAlerts,
    useCallback(async () => {
      await load();
    }, [load])
  );

  const open = async (id: string | undefined) => {
    try {
      setEditing(id ? await fetchCancellation(id) : null);
    } catch (err) {
      errorHandler.handle(errorFrom(err), 'CancellationAlerts.open');
    }
  };

  const save = async (data: CancellationFormData) => {
    setSaving(true);
    try {
      await (editing?.id
        ? updateCancellation(editing.id, data)
        : createCancellation({ ...data, source: 'manual' }));
      // Straight on to the next one, so a week's worth takes one sitting.
      await open((await load())?.needs_details[0]);
    } catch (err) {
      errorHandler.handle(errorFrom(err), 'CancellationAlerts.save');
    } finally {
      setSaving(false);
    }
  };

  if (!alerts) {
    return null;
  }
  const { needs_details: waiting, undone, still_student, left_without_email } = alerts;
  const silent = feedIsSilent(alerts);
  if (!silent && [waiting, undone, still_student, left_without_email].every((x) => !x.length)) {
    return null;
  }

  return (
    <section className="section-container" aria-label="Cancellation alerts">
      {waiting.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold text-gray-900">
            {waiting.length} cancellation{waiting.length === 1 ? ' needs' : 's need'} details
          </p>
          <button
            type="button"
            className="btn btn-primary text-sm"
            onClick={() => {
              void open(waiting[0]);
            }}
          >
            Fill in
          </button>
        </div>
      )}
      <AlertLists
        alerts={alerts}
        onOpen={(id) => {
          void open(id);
        }}
        onRecord={setEditing}
      />
      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Cancellation details' : 'Record cancellation'}
      >
        <CancellationForm
          key={editing?.id ?? editing?.name}
          cancellation={editing}
          onSubmit={(data) => {
            void save(data);
          }}
          onCancel={() => setEditing(null)}
          loading={saving}
          cancellationReasons={reasons}
        />
      </Modal>
    </section>
  );
}
