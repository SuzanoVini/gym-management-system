import KpiStrip from '@/components/ui/KpiStrip';

interface HoldsSummaryProps {
  total: number;
  active: number;
  upcoming: number;
  ended: number;
  cancelled: number;
}

// Total counts real holds only; a hold cancelled entirely is shown on its own.
export default function HoldsSummary({
  total,
  active,
  upcoming,
  ended,
  cancelled,
}: HoldsSummaryProps) {
  return (
    <KpiStrip
      items={[
        { label: 'Total holds', value: total },
        { label: 'Active', value: active },
        { label: 'Upcoming', value: upcoming },
        { label: 'Ended', value: ended },
        { label: 'Cancelled', value: cancelled },
      ]}
    />
  );
}
