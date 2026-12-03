'use client';

import { CheckCircle } from 'lucide-react';

import DateRangeFilter, { type DateRangeOption } from '@/components/ui/DateRangeFilter';
import { useAnalyticsData } from '@/hooks/useAnalyticsData';
import { useDismissedInsights } from '@/hooks/useDismissedInsights';
import { useInsights } from '@/hooks/useInsights';
import { useMembers } from '@/hooks/useMembers';
import { useRevenueSetting } from '@/hooks/useRevenueSetting';
import type { Insight } from '@/types';
import { InsightCard } from './InsightCard';
import { type FollowUpsSummary, withFollowUpInsight } from './InsightsTab/buildFollowUpInsight';
import InsightToasts from './InsightsTab/InsightToasts';
import { useInsightActions } from './InsightsTab/useInsightActions';
import { useInsightsDateRange } from './InsightsTab/useInsightsDateRange';
import { useInsightToasts } from './InsightsTab/useInsightToasts';

export { buildFollowUpInsight } from './InsightsTab/buildFollowUpInsight';

const INSIGHTS_DATE_RANGE_OPTIONS: DateRangeOption[] = [
  { value: '1month', label: 'Last month' },
  { value: '3months', label: 'Last 3 months' },
  { value: '6months', label: 'Last 6 months' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom' },
];

interface InsightsTabProps {
  followUps: FollowUpsSummary;
}

function InsightsLoading() {
  return (
    <div className="flex items-center justify-center h-96">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600 mx-auto mb-4" />
        <p className="text-gray-600">Analyzing your data...</p>
      </div>
    </div>
  );
}

// "Nothing to show" is not "all good" when cards were hidden, so say which it is.
function InsightsEmptyState({ hiddenCount }: { hiddenCount: number }) {
  return (
    <div className="bg-white rounded-[var(--radius-card)] border border-[var(--border)] p-12 text-center">
      <CheckCircle className="w-16 h-16 text-green-600 mx-auto mb-4" />
      <h3 className="text-xl font-bold text-gray-900 mb-2">No Insights to Show</h3>
      <p className="text-gray-600">
        {hiddenCount > 0
          ? `Nothing new to flag. ${hiddenCount} insight${hiddenCount === 1 ? ' is' : 's are'} hidden because you marked ${hiddenCount === 1 ? 'it' : 'them'} done, snoozed or dismissed.`
          : 'None of the checks found anything to flag for this period.'}
      </p>
    </div>
  );
}

export default function InsightsTab({ followUps }: InsightsTabProps) {
  const range = useInsightsDateRange();
  const { dateRange, customStartDate, customEndDate } = range;
  const revenuePerMember = useRevenueSetting();

  const { filteredData, allData, loading, error, refresh } = useAnalyticsData({
    dateRange,
    customStartDate,
    customEndDate,
  });

  const { members, attendanceCoveredSince } = useMembers();

  const { insights: baseInsights } = useInsights({
    ...filteredData,
    allData,
    revenuePerMember,
    members,
    attendanceCoveredSince,
  });

  const insights = withFollowUpInsight(followUps, baseInsights);

  const {
    isDismissed,
    markDone,
    snooze,
    dismiss,
    restore,
    loading: dismissalsLoading,
  } = useDismissedInsights();

  const { toasts, addToast, dismissToast, removeToastsFor } = useInsightToasts();

  const { handleMarkDone, handleSnooze, handleDismiss, handleRestore } = useInsightActions(
    { markDone, snooze, dismiss, restore },
    { addToast, removeToastsFor }
  );

  const visibleInsights = insights.filter((i) => !isDismissed(i.id));

  if (loading || dismissalsLoading) {
    return <InsightsLoading />;
  }

  if (error) {
    return (
      <div className="text-center py-12">
        <div className="text-red-600 mb-4">Error: {error.message}</div>
        <button
          type="button"
          onClick={() => {
            void refresh();
          }}
          className="btn btn-primary"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-6">
      {/* Toast notifications */}
      <InsightToasts
        toasts={toasts}
        onUndo={(toast) => {
          handleRestore(toast.insightId);
          dismissToast(toast.id);
        }}
        onClose={dismissToast}
      />

      <div className="space-y-6">
        {/* Header */}
        <div className="px-1">
          <div className="flex items-center justify-between mb-4 gap-4">
            <div>
              <h1 className="page-title">Smart Business Insights</h1>
              <p className="text-sm text-gray-600 mt-1">
                Actionable recommendations based on your actual data
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void refresh();
              }}
              className="btn btn-primary"
            >
              Refresh
            </button>
          </div>

          {/* Date Range Filter */}
          <div className="mt-4">
            <DateRangeFilter
              idPrefix="insights"
              options={INSIGHTS_DATE_RANGE_OPTIONS}
              dateRange={dateRange}
              onSelectRange={range.setDateRange}
              tempStartDate={range.tempStartDate}
              tempEndDate={range.tempEndDate}
              onTempStartDateChange={range.setTempStartDate}
              onTempEndDateChange={range.setTempEndDate}
              onApplyCustomDates={range.handleApplyCustomDates}
              customRangeBoxClassName="mt-4 p-4 bg-gray-50 rounded-lg border-2 border-red-200"
            />
          </div>
        </div>

        {/* Insights */}
        {visibleInsights.length === 0 ? (
          <InsightsEmptyState hiddenCount={insights.length} />
        ) : (
          <div className="space-y-4">
            {visibleInsights.map((insight: Insight) => (
              <InsightCard
                key={insight.id}
                insight={insight}
                onMarkDone={handleMarkDone}
                onSnooze={handleSnooze}
                onDismiss={handleDismiss}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
