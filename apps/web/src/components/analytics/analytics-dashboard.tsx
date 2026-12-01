'use client';

import type { ProviderCoverage } from '@disastermap/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityChart,
  AnnualChart,
  HazardChart,
  ProvinceChart,
} from '@/components/analytics/charts';
import { Icon } from '@/components/ui/icons';
import { ErrorState, SectionLabel, Skeleton } from '@/components/ui/primitives';
import { getAnalytics } from '@/lib/disaster-api';
import { formatDateTime, formatNumber, formatPercent, formatRelative } from '@/lib/format';
import { PROVIDER_META } from '@/lib/meta';

type Preset = '7d' | '30d' | '90d' | 'all';

const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: 'all', label: 'All stored' },
];

const WINDOW_LABELS: Record<Preset, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  all: 'All stored records',
};

function analysisWindow(preset: Preset): { from: string | null; to: string | null } {
  if (preset === 'all') {
    return { from: null, to: null };
  }

  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  const now = new Date();

  return {
    from: new Date(now.getTime() - days * 86_400_000).toISOString(),
    to: now.toISOString(),
  };
}

const HEALTH_LABEL: Record<string, string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  unhealthy: 'Unhealthy',
  unconfigured: 'Unconfigured',
  unknown: 'Unknown',
};

export function AnalyticsDashboard() {
  const [preset, setPreset] = useState<Preset>('30d');
  const [range, setRange] = useState(() => analysisWindow('30d'));
  const hashHandled = useRef(false);

  const analytics = useQuery({
    queryKey: ['analytics', range.from, range.to],
    queryFn: ({ signal }) => getAnalytics(range.from ?? undefined, range.to ?? undefined, signal),
  });

  useEffect(() => {
    if (!analytics.data || hashHandled.current || !window.location.hash) {
      return;
    }

    hashHandled.current = true;
    const id = window.location.hash.slice(1);
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [analytics.data]);

  function choosePreset(next: Preset) {
    setPreset(next);
    setRange(analysisWindow(next));
  }

  if (analytics.isPending) {
    return <AnalyticsSkeleton />;
  }

  if (analytics.isError) {
    return (
      <div className="analytics-wrap">
        <ErrorState
          message={
            analytics.error instanceof Error
              ? analytics.error.message
              : 'The analytics request failed.'
          }
          onRetry={() => void analytics.refetch()}
          title="Analytics API unavailable"
        />
      </div>
    );
  }

  const data = analytics.data;
  const severe = data.events.severities
    .filter((item) => item.value === 'severe' || item.value === 'extreme')
    .reduce((sum, item) => sum + item.count, 0);
  const latestYear = data.statistics.years.at(-1);
  const previousYear = data.statistics.years.at(-2);
  const yearDelta = latestYear && previousYear ? latestYear.total - previousYear.total : null;
  const yearDeltaPercent =
    yearDelta !== null && previousYear && previousYear.total > 0
      ? (yearDelta / previousYear.total) * 100
      : null;
  const activeSources = data.providers.filter(
    (provider) => provider.events + provider.statistics + provider.facilities > 0,
  ).length;

  return (
    <div className="analytics-wrap">
      <section className="analytics-hero" aria-labelledby="analytics-title">
        <p className="analytics-kicker">National analytics / API records</p>
        <h1 className="analytics-title" id="analytics-title">
          What the stored record shows
        </h1>
        <p className="analytics-lede">
          Event activity is counted from the current ingestion window. The annual series is the BNPB
          CKAN province aggregate for the <code>disaster_count</code> metric. Every figure on this
          page comes from the API, including the empty states.
        </p>

        <div className="analytics-controls">
          <fieldset className="window-controls">
            <legend className="sr-only">Analytics time window</legend>
            {PRESETS.map((item) => (
              <button
                aria-pressed={preset === item.value}
                className="preset-button"
                key={item.value}
                onClick={() => choosePreset(item.value)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </fieldset>
          <a className="text-button" href="#data-sources">
            <Icon name="database" size={14} /> Source coverage
          </a>
        </div>

        <div className="analytics-strip">
          <KpiCell
            label="Events in window"
            note={WINDOW_LABELS[preset]}
            value={formatNumber(data.events.total)}
          />
          <KpiCell
            label="Severe or extreme"
            note={`${formatPercent(severe, data.events.total)} of event records`}
            value={formatNumber(severe)}
          />
          <KpiCell
            label="Sources with records"
            note={`${data.providers.length} adapters checked`}
            value={formatNumber(activeSources)}
          />
          <KpiCell
            label={latestYear ? `Reported disasters ${latestYear.year}` : 'Reported disasters'}
            note={
              yearDelta === null || yearDeltaPercent === null
                ? 'Latest BNPB year in store'
                : `${yearDelta >= 0 ? 'Up' : 'Down'} ${formatNumber(
                    Math.abs(yearDelta),
                  )} (${Math.abs(yearDeltaPercent).toFixed(1)}%) from ${previousYear?.year}`
            }
            value={latestYear ? formatNumber(latestYear.total) : 'No data'}
          />
        </div>
      </section>

      <section className="analytics-grid" aria-label="Event analytics">
        <article className="analytics-panel analytics-panel--activity">
          <SectionLabel
            index="01"
            title="Event activity"
            trailing={<span className="label-note">{WINDOW_LABELS[preset]}</span>}
          />
          <h2 className="chart-title">Event records over time</h2>
          <ActivityChart
            data={data.events.daily}
            from={data.events.filtered.from}
            to={data.events.filtered.to}
          />
        </article>

        <article className="analytics-panel analytics-panel--hazard">
          <SectionLabel
            index="02"
            title="Hazard mix"
            trailing={<span className="label-note">{formatNumber(data.events.total)} events</span>}
          />
          <h2 className="chart-title">Records by hazard</h2>
          <HazardChart data={data.events.hazards} total={data.events.total} />
        </article>

        <article className="analytics-panel analytics-panel--annual">
          <SectionLabel
            index="03"
            title="Annual series"
            trailing={
              <span className="label-note">
                {data.statistics.latestYear ? `To ${data.statistics.latestYear}` : 'No rows'}
              </span>
            }
          />
          <h2 className="chart-title">Reported disasters by year</h2>
          <AnnualChart years={data.statistics.years} />
        </article>

        <article className="analytics-panel analytics-panel--provinces">
          <SectionLabel
            index="04"
            title="Province ranking"
            trailing={<span className="label-note">{data.statistics.latestYear ?? 'No year'}</span>}
          />
          <h2 className="chart-title">Highest reported counts</h2>
          <ProvinceChart provinces={data.statistics.topProvinces} />
        </article>
      </section>

      <section aria-labelledby="source-heading" className="analytics-sources" id="data-sources">
        <SectionLabel
          index="05"
          title="Source coverage"
          trailing={<span className="label-note">Provider health from API</span>}
        />

        <div className="sources-heading">
          <div>
            <h2 className="chart-title" id="source-heading">
              Records and health by provider
            </h2>
            <p>
              Event counts are distinct events. Statistics and facilities are stored rows. A
              provider with no records is shown as empty, not inferred.
            </p>
          </div>
          <span className="sources-refresh">
            <Icon name="refresh" size={13} /> Updated {formatRelative(data.generatedAt)}
          </span>
        </div>

        <div className="provider-list">
          {data.providers.map((provider) => (
            <ProviderRow key={provider.provider} provider={provider} />
          ))}
        </div>

        {data.statistics.source ? (
          <div className="statistics-source">
            <span className="statistics-source__label">Annual statistic resource</span>
            <span className="statistics-source__name">
              {data.statistics.source.datasetName} / {data.statistics.source.resourceName}
            </span>
            <span className="statistics-source__meta">
              {formatNumber(data.statistics.source.rows)} rows, fetched{' '}
              {formatDateTime(data.statistics.source.fetchedAt)}
            </span>
            {data.statistics.source.sourceUrl ? (
              <a
                className="source-link"
                href={data.statistics.source.sourceUrl}
                rel="noreferrer"
                target="_blank"
              >
                Open BNPB resource <Icon name="external" size={12} />
              </a>
            ) : null}
          </div>
        ) : null}
      </section>

      <section aria-labelledby="caveats-heading" className="data-caveats">
        <SectionLabel index="06" title="Reading the numbers" />
        <div className="caveats-grid">
          <div>
            <h3>Event records</h3>
            <p>
              Events are provider-reported points. Deduplication merges records when providers
              describe the same hazard, time, and location bucket. A point is not an impact
              estimate.
            </p>
          </div>
          <div>
            <h3>Annual statistics</h3>
            <p>
              BNPB counts are annual province aggregates for the disaster_count metric. They are not
              event-level records and cannot be mapped to an exact date or point.
            </p>
          </div>
          <div>
            <h3>Satellite fire points</h3>
            <p>
              NASA FIRMS detections are pixel centres, not confirmed fire perimeters. The adapter is
              unconfigured until a FIRMS map key is provided.
            </p>
          </div>
          <div>
            <h3>Map and attribution</h3>
            <p>
              Basemap tiles are served by OpenFreeMap from OpenStreetMap data. Provider records keep
              their own source links in the inspector.
            </p>
          </div>
        </div>
      </section>

      <footer className="analytics-footer">
        <span>DisasterMap Indonesia / national operations surface</span>
        <span>
          {data.events.filtered.from || data.events.filtered.to
            ? `Event API window: ${
                data.events.filtered.from ? formatDateTime(data.events.filtered.from) : 'all stored'
              } to ${data.events.filtered.to ? formatDateTime(data.events.filtered.to) : 'now'}`
            : 'Event API window: all stored event records'}
        </span>
      </footer>
    </div>
  );
}

function KpiCell({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="kpi-cell">
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      <span className="kpi-note">{note}</span>
    </div>
  );
}

function ProviderRow({ provider }: { provider: ProviderCoverage }) {
  const meta = PROVIDER_META[provider.provider];
  const health = provider.health?.status ?? 'unknown';

  return (
    <div className="provider-row" data-health={health}>
      <div className="provider-name-cell">
        <a href={meta.url} rel="noreferrer" target="_blank">
          {meta.label} <Icon name="external" size={11} />
        </a>
        <span className="provider-full-name">{meta.fullName}</span>
        <span className="provider-record-type">{meta.recordType}</span>
      </div>
      <div className="provider-status-cell">
        <span className="status-badge" data-state={health}>
          <span className="status-badge__dot" aria-hidden="true" />
          {HEALTH_LABEL[health] ?? health}
        </span>
        {provider.health?.lastError ? (
          <span className="provider-error">{provider.health.lastError}</span>
        ) : (
          <span className="provider-status-note">
            {provider.health?.lastSuccessAt
              ? `Last success ${formatRelative(provider.health.lastSuccessAt)}`
              : 'No health check recorded'}
          </span>
        )}
      </div>
      <div className="provider-counts">
        <span>
          <strong>{formatNumber(provider.events)}</strong> events
        </span>
        <span>
          <strong>{formatNumber(provider.statistics)}</strong> statistics
        </span>
        <span>
          <strong>{formatNumber(provider.facilities)}</strong> facilities
        </span>
      </div>
      <div className="provider-seen">
        <span>Last record</span>
        <strong>{provider.lastSeenAt ? formatRelative(provider.lastSeenAt) : 'None'}</strong>
      </div>
    </div>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="analytics-wrap" role="status">
      <section className="analytics-hero">
        <p className="analytics-kicker">National analytics / API records</p>
        <h1 className="analytics-title">What the stored record shows</h1>
        <p className="analytics-lede">Querying event, statistic, and provider health records.</p>
        <Skeleton className="analytics-skeleton" lines={4} />
      </section>
      <section className="analytics-grid">
        <article className="analytics-panel analytics-panel--activity">
          <Skeleton lines={6} />
        </article>
        <article className="analytics-panel analytics-panel--hazard">
          <Skeleton lines={5} />
        </article>
        <article className="analytics-panel analytics-panel--annual">
          <Skeleton lines={6} />
        </article>
        <article className="analytics-panel analytics-panel--provinces">
          <Skeleton lines={5} />
        </article>
      </section>
    </div>
  );
}
