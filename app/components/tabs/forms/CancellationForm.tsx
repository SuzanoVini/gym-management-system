'use client';

import { useState } from 'react';
import { reasonCategory } from '@/lib/insights/rules/cancellation';
import { getMostRecentSignupDate } from '@/lib/supabase/memberStatus';
import type { Cancellation, CancellationFormData, CancellationKind } from '@/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const AGE_GROUPS = ['3-6 YO', '7-9 YO', '10-15 YO', 'Adult'];

export const CANCELLATION_KINDS: Record<CancellationKind, string> = {
  left: 'Left the gym',
  asp_ended: 'Stopped the After School Program, keeps regular classes',
  regular_ended: 'Stopped regular classes, keeps the After School Program',
  plan_change: 'Only changed plan, nothing stops',
};

const monthFromDate = (dateStr: string): string => {
  const parts = dateStr.split('-');
  return parts.length >= 2 ? (MONTHS[Number(parts[1]) - 1] ?? '') : '';
};

const yearFromDate = (dateStr: string): number | undefined => {
  const y = Number(dateStr.split('-')[0]);
  return Number.isNaN(y) || y < 2000 ? undefined : y;
};

/** Only what staff can edit. The rest may have changed while the form was open. */
function toCancellationFormData(data: Partial<Cancellation>): CancellationFormData {
  const { month = '', name = '', date, reason, age_group, notes, kind, received_on } = data;
  return { month, name, date, reason, age_group, notes, kind, received_on };
}

interface SelectFieldProps {
  value: string | undefined;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
}

function CancellationMonthField({ value, onChange }: SelectFieldProps) {
  return (
    <div>
      <label className="form-label" htmlFor="cancellation-month">
        Month *{' '}
        <span className="text-xs text-gray-400 font-normal">(set a date above to auto-fill)</span>
      </label>
      <select
        id="cancellation-month"
        name="month"
        value={value}
        onChange={onChange}
        className="form-select"
      >
        <option value="">Select month</option>
        {MONTHS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </div>
  );
}

function AgeGroupField({ value, onChange }: SelectFieldProps) {
  return (
    <div>
      <label className="form-label" htmlFor="cancellation-age-group">
        Age Group
      </label>
      <select
        id="cancellation-age-group"
        name="age_group"
        value={value}
        onChange={onChange}
        className="form-select"
      >
        <option value="">Select age group</option>
        {AGE_GROUPS.map((age) => (
          <option key={age} value={age}>
            {age}
          </option>
        ))}
      </select>
    </div>
  );
}

function WhatHappenedFields({
  kind,
  receivedOn,
  onChange,
}: {
  kind: CancellationKind;
  receivedOn: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
}) {
  return (
    <>
      <div>
        <label className="form-label" htmlFor="cancellation-kind">
          What happened?
        </label>
        <select
          id="cancellation-kind"
          name="kind"
          value={kind}
          onChange={onChange}
          className="form-select"
        >
          {Object.entries(CANCELLATION_KINDS).map(([kind, label]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="form-label" htmlFor="cancellation-received">
          Notice given on
        </label>
        <input
          id="cancellation-received"
          type="date"
          name="received_on"
          value={receivedOn}
          onChange={onChange}
          className="form-input"
        />
      </div>
    </>
  );
}

function initialForm(cancellation?: Partial<Cancellation> | null): Partial<Cancellation> {
  return {
    month: monthFromDate(cancellation?.date ?? '') || (MONTHS[new Date().getMonth()] ?? ''),
    name: '',
    date: '',
    reason: '',
    age_group: '',
    notes: '',
    ...cancellation,
    kind:
      cancellation?.kind ??
      (reasonCategory(cancellation?.reason) === 'Not churn' ? 'plan_change' : 'left'),
    received_on: cancellation?.received_on ?? new Date().toLocaleDateString('en-CA'),
  };
}

interface CancellationFormProps {
  /** An existing record, or the known fields of a new one. */
  cancellation?: Partial<Cancellation> | null;
  onSubmit: (data: CancellationFormData) => void;
  onCancel: () => void;
  loading?: boolean;
  cancellationReasons: string[];
}

export function CancellationForm({
  cancellation,
  onSubmit,
  onCancel,
  loading = false,
  cancellationReasons,
}: CancellationFormProps) {
  const [formData, setFormData] = useState<Partial<Cancellation>>(() => initialForm(cancellation));
  const [dateError, setDateError] = useState<string | null>(null);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;

    if (name === 'date' && value) {
      const newYear = yearFromDate(value);
      setFormData((prev) => ({
        ...prev,
        date: value,
        month: monthFromDate(value) || (prev.month ?? ''),
        ...(newYear !== undefined ? { year: newYear } : {}),
      }));
      setDateError(null);
      return;
    }

    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDateError(null);

    if (formData.date && formData.name) {
      const signupDate = await getMostRecentSignupDate((formData.name as string).trim());
      if (signupDate && (formData.date as string) < signupDate) {
        setDateError(
          `Cancellation date cannot be before ${(formData.name as string).trim()}'s signup date (${signupDate}).`
        );
        return;
      }
    }

    const yearDerived = formData.date ? yearFromDate(formData.date as string) : undefined;
    const writable = toCancellationFormData(formData);
    onSubmit({
      ...writable,
      received_on: writable.received_on || null,
      details_done_at: new Date().toISOString(),
      ...(yearDerived !== undefined ? { year: yearDerived } : {}),
    });
  };

  const showMonthFallback = !formData.date;

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(e);
      }}
      className="space-y-3"
    >
      <div>
        <label className="form-label" htmlFor="cancellation-name">
          Name *
        </label>
        <input
          id="cancellation-name"
          type="text"
          name="name"
          value={formData.name}
          onChange={handleChange}
          className="form-input"
        />
      </div>
      <WhatHappenedFields
        kind={formData.kind ?? 'left'}
        receivedOn={formData.received_on ?? ''}
        onChange={handleChange}
      />
      <div>
        <label className="form-label" htmlFor="cancellation-date">
          Last day *
        </label>
        <input
          id="cancellation-date"
          type="date"
          name="date"
          value={formData.date}
          onChange={handleChange}
          className="form-input"
        />
        {dateError && <p className="text-sm text-red-600 mt-1">{dateError}</p>}
      </div>
      {showMonthFallback && (
        <CancellationMonthField value={formData.month} onChange={handleChange} />
      )}
      <div>
        <label className="form-label" htmlFor="cancellation-reason">
          Reason
        </label>
        <select
          id="cancellation-reason"
          name="reason"
          value={formData.reason}
          onChange={handleChange}
          className="form-select"
        >
          <option value="">Select reason</option>
          {cancellationReasons.map((reason) => (
            <option key={reason} value={reason}>
              {reason}
            </option>
          ))}
        </select>
      </div>
      <AgeGroupField value={formData.age_group} onChange={handleChange} />
      <div>
        <label className="form-label" htmlFor="cancellation-notes">
          Notes
        </label>
        <textarea
          id="cancellation-notes"
          name="notes"
          value={formData.notes}
          onChange={handleChange}
          className="form-input"
          rows={3}
        />
      </div>
      <div className="flex justify-end space-x-3 pt-4">
        <button type="button" onClick={onCancel} className="btn btn-tertiary">
          Cancel
        </button>
        <button
          type="submit"
          disabled={loading || !formData.name || !formData.month || !formData.date}
          className="btn btn-primary"
        >
          {loading ? 'Saving...' : 'Save'}
        </button>
      </div>
    </form>
  );
}
