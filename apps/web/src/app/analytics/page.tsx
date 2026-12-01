import type { Metadata } from 'next';
import { AnalyticsDashboard } from '@/components/analytics/analytics-dashboard';

export const metadata: Metadata = {
  title: 'National analytics / DisasterMap Indonesia',
  description:
    'Event activity, hazard mix, BNPB annual counts, and provider coverage from the DisasterMap API.',
};

export default function AnalyticsPage() {
  return (
    <main className="analytics-page" id="main-content">
      <AnalyticsDashboard />
    </main>
  );
}
