import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  fetchCancellation,
  fetchCancellationAlerts,
  updateCancellation,
} from '@/lib/supabase/cancellations';
import CancellationAlerts from '../CancellationsTab/CancellationAlerts';

jest.mock('focus-trap-react', () => {
  const FocusTrap = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  FocusTrap.displayName = 'FocusTrap';
  return FocusTrap;
});
jest.mock('@/hooks/useRealtimeRefresh', () => ({ useRealtimeRefresh: jest.fn() }));
jest.mock('@/lib/supabase/memberStatus', () => ({
  getMostRecentSignupDate: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/lib/supabase/cancellations', () => ({
  fetchCancellation: jest.fn(),
  fetchCancellationAlerts: jest.fn(),
  updateCancellation: jest.fn().mockResolvedValue({}),
  createCancellation: jest.fn(),
  subscribeToCancellationAlerts: jest.fn(),
}));

const none = {
  needs_details: [],
  undone: [],
  still_student: [],
  left_without_email: [],
  people_feed_at: new Date().toISOString(),
};

beforeEach(() => {
  const root = document.createElement('div');
  root.setAttribute('id', 'modal-root');
  document.body.appendChild(root);
});
afterEach(() => {
  document.getElementById('modal-root')?.remove();
});

it('shows nothing when there is nothing to do, even if a cancellation undid itself', async () => {
  jest.mocked(fetchCancellationAlerts).mockResolvedValue({
    ...none,
    undone: [{ id: 'c2', name: 'Alex Example', date: '2026-12-01' }],
  });
  const { container } = render(<CancellationAlerts />);
  await waitFor(() => expect(fetchCancellationAlerts).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it('fills in one cancellation, saves what happened and closes when none are left', async () => {
  jest
    .mocked(fetchCancellationAlerts)
    .mockResolvedValueOnce({ ...none, needs_details: ['c1'] })
    .mockResolvedValue(none);
  jest.mocked(fetchCancellation).mockResolvedValue({
    id: 'c1',
    name: 'Jamie Example',
    month: 'Dec',
    date: '2026-12-31',
    reason: 'Membership Upgrade',
    received_on: '2026-12-10',
    counts: true,
    created_at: '',
  });
  render(<CancellationAlerts />);
  fireEvent.click(await screen.findByRole('button', { name: 'Fill in' }));

  // Suggested from the emailed reason; the notice date comes from the email.
  const kind = await screen.findByLabelText('What happened?');
  expect(kind).toHaveValue('plan_change');
  expect(screen.getByLabelText('Notice given on')).toHaveValue('2026-12-10');
  fireEvent.change(kind, { target: { value: 'asp_ended' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(screen.queryByLabelText('What happened?')).not.toBeInTheDocument());
  expect(updateCancellation).toHaveBeenCalledWith(
    'c1',
    expect.objectContaining({ kind: 'asp_ended', details_done_at: expect.any(String) })
  );
  // The database works this one out and refuses to be told.
  expect(jest.mocked(updateCancellation).mock.calls[0]?.[1]).not.toHaveProperty('counts');
});
