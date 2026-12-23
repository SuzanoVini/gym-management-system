import { type NextRequest, NextResponse } from 'next/server';
import { applyPeopleWebhook, syncZenPlannerMembers } from '@/lib/jobs/zenplannerPeople';
import {
  applyAttendanceWebhook,
  isValidWebhookKey,
  storeZenPlannerWebhook,
} from '@/lib/jobs/zenplannerWebhook';
import { reportConsoleError } from '@/lib/logger';

const FEEDS = new Set(['people', 'class-sessions', 'attendance']);

// The URL carries our own key (?key=). Every delivery is stored raw first; attendance
// check-ins are then matched to intros and members, and people keep the member list and
// cancellations current.
export async function POST(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  if (!isValidWebhookKey(searchParams.get('key'), process.env.ZENPLANNER_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const feed = searchParams.get('feed') ?? '';
  if (!FEEDS.has(feed)) {
    return NextResponse.json({ error: 'Unknown feed' }, { status: 400 });
  }

  const body = await req.text();
  // Second factor: Zen Planner's own SECRET in the body, so a leaked URL alone can't
  // forge deliveries. Enforced only once ZENPLANNER_BODY_SECRET is set.
  const bodySecret = process.env.ZENPLANNER_BODY_SECRET;
  if (bodySecret && !isValidWebhookKey(new URLSearchParams(body).get('SECRET'), bodySecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { error } = await storeZenPlannerWebhook(feed, Object.fromEntries(req.headers), body);

  // A non-2xx lets Zen Planner retry, if it does retries, instead of losing the event.
  if (error) {
    return NextResponse.json({ error: 'Failed to store event' }, { status: 500 });
  }

  // The raw row is safe, and the crons replay recent rows, so a failure here is logged
  // rather than failing the delivery.
  try {
    if (feed === 'attendance' && (await applyAttendanceWebhook(body))) {
      // A class after the last day is what undoes a cancellation.
      await syncZenPlannerMembers();
    } else if (feed === 'people') {
      await applyPeopleWebhook(body);
    }
  } catch (err) {
    reportConsoleError(`Zen Planner ${feed} delivery could not be applied`, err);
  }
  return NextResponse.json({ ok: true });
}
