'use client';

import type { AnnualStatistic, DisasterHazard, ProvinceStatistic } from '@disastermap/shared';
import { formatMonth, formatNumber, formatShortDate } from '@/lib/format';
import { familyForHazard, HAZARD_META } from '@/lib/meta';

export function ActivityChart({
  data,
  from,
  to,
}: {
  data: Array<{ date: string; count: number }>;
  from: string | null;
  to: string | null;
}) {
  const dailySeries = fillDailySeries(data, from, to);
  const monthly = dailySeries.length > 120;
  const series = monthly ? aggregateMonthly(dailySeries) : dailySeries;
  const max = Math.max(1, ...series.map((item) => item.count));
  const total = series.reduce((sum, item) => sum + item.count, 0);
  const labels = [series[0], series[Math.floor(series.length / 2)], series.at(-1)];
  const formatter = monthly ? formatMonth : formatShortDate;
  const unit = monthly ? 'month' : 'day';

  if (series.length === 0 || total === 0) {
    return (
      <div className="chart-empty">
        <strong>No event activity in this window</strong>
        <p>
          The API has no event records between these dates. Widen the window to see more of the
          stored series.
        </p>
      </div>
    );
  }

  return (
    <figure className="chart-figure">
      <div
        aria-label={`${monthly ? 'Monthly' : 'Daily'} event count from ${
          labels[0]?.date ?? ''
        } to ${labels[2]?.date ?? ''}, peak ${max}, total ${total}.`}
        className="daily-chart"
        role="img"
      >
        <div className="daily-chart__axis" aria-hidden="true">
          <span>{formatNumber(max)}</span>
          <span>{formatNumber(Math.round(max / 2))}</span>
          <span>0</span>
        </div>
        <div className="daily-chart__plot">
          {series.map((item) => (
            <span
              className="daily-bar"
              data-future={item.count === 0 || undefined}
              key={item.date}
              style={{ height: `${Math.max(1.5, (item.count / max) * 100)}%` }}
              title={`${formatter(item.date)}: ${formatNumber(item.count)} events`}
            />
          ))}
        </div>
      </div>
      <div className="daily-labels" aria-hidden="true">
        <span>{labels[0] ? formatter(labels[0].date) : ''}</span>
        <span>{labels[1] ? formatter(labels[1].date) : ''}</span>
        <span>{labels[2] ? formatter(labels[2].date) : ''}</span>
      </div>
      <figcaption className="chart-caption">
        {monthly ? 'Monthly' : 'Daily'} event count. {formatNumber(series.length)} {unit}s in the
        window. Peak: {max} events.
      </figcaption>
      <DataTable
        columns={[monthly ? 'Month' : 'Date', 'Events']}
        rows={series.map((item) => [formatter(item.date), formatNumber(item.count)])}
        summary={`Data table: ${monthly ? 'monthly' : 'daily'} event counts`}
      />
    </figure>
  );
}

export function HazardChart({
  data,
  total,
}: {
  data: Array<{ value: DisasterHazard; count: number }>;
  total: number;
}) {
  const rows = data.filter((item) => item.count > 0).sort((a, b) => b.count - a.count);

  if (rows.length === 0) {
    return (
      <div className="chart-empty">
        <strong>No hazards recorded</strong>
        <p>The current window has no event records to group by hazard.</p>
      </div>
    );
  }

  const max = Math.max(...rows.map((item) => item.count));

  return (
    <div className="hazard-bars">
      {rows.map((item) => (
        <div className="hazard-bar-row" key={item.value}>
          <span className="hazard-bar-label">
            {HAZARD_META[item.value].label}
            <span className="hazard-bar-family">{familyForHazard(item.value)}</span>
          </span>
          <span
            className="hazard-bar-track"
            data-family={familyForHazard(item.value)}
            aria-hidden="true"
          >
            <span
              className="hazard-bar-fill"
              style={{ width: `${Math.max(2, (item.count / max) * 100)}%` }}
            />
          </span>
          <span className="hazard-bar-value">
            {formatNumber(item.count)}
            <span>{total > 0 ? `${Math.round((item.count / total) * 100)}%` : '0%'}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function AnnualChart({ years }: { years: AnnualStatistic[] }) {
  if (years.length === 0) {
    return (
      <div className="chart-empty">
        <strong>No BNPB statistics stored</strong>
        <p>
          The annual series is empty. The API returned no disaster_statistics rows for the
          disaster_count metric.
        </p>
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padding = { top: 22, right: 14, bottom: 28, left: 36 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const max = Math.max(...years.map((item) => item.total));
  const minYear = years[0]?.year ?? 0;
  const maxYear = years.at(-1)?.year ?? 0;
  const step = years.length > 1 ? plotWidth / (years.length - 1) : plotWidth;
  const points = years.map((item, index) => {
    const x = padding.left + index * step;
    const y = padding.top + plotHeight - (item.total / max) * plotHeight;
    return { ...item, x, y };
  });
  const line = points.map((point) => `${point.x},${point.y}`).join(' ');
  const area = `${padding.left},${padding.top + plotHeight} ${line} ${
    padding.left + plotWidth
  },${padding.top + plotHeight}`;
  const latest = points.at(-1);
  const first = points[0];
  const middle = points[Math.floor(points.length / 2)];

  return (
    <figure className="chart-figure">
      <div
        aria-label={`Annual disaster count from ${minYear} to ${maxYear}. Peak ${max}.`}
        className="annual-chart"
        role="img"
      >
        <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`}>
          <line
            className="annual-axis"
            x1={padding.left}
            x2={width - padding.right}
            y1={padding.top + plotHeight}
            y2={padding.top + plotHeight}
          />
          <line
            className="annual-gridline"
            x1={padding.left}
            x2={width - padding.right}
            y1={padding.top}
            y2={padding.top}
          />
          <path className="annual-area" d={`M ${area} Z`} />
          <polyline className="annual-line" points={line} />
          {points.map((point) => (
            <circle
              className="annual-point"
              cx={point.x}
              cy={point.y}
              key={point.year}
              r={point === latest ? 4 : 2}
            />
          ))}
          <text className="annual-y" x={4} y={padding.top + 4}>
            {formatNumber(max)}
          </text>
          <text className="annual-y" x={4} y={padding.top + plotHeight}>
            0
          </text>
          <text className="annual-x" x={first?.x ?? padding.left} y={height - 6}>
            {first?.year}
          </text>
          <text className="annual-x" textAnchor="middle" x={middle?.x ?? width / 2} y={height - 6}>
            {middle?.year}
          </text>
          <text
            className="annual-x"
            textAnchor="end"
            x={latest?.x ?? width - padding.right}
            y={height - 6}
          >
            {latest?.year}
          </text>
        </svg>
      </div>
      <figcaption className="chart-caption">
        Reported disaster count by year, BNPB CKAN province aggregates. Latest year: {latest?.year},{' '}
        {formatNumber(latest?.total ?? 0)}.
      </figcaption>
      <DataTable
        columns={['Year', 'Reported count', 'Provinces']}
        rows={years.map((item) => [
          String(item.year),
          formatNumber(item.total),
          formatNumber(item.regions),
        ])}
        summary="Data table: annual disaster counts"
      />
    </figure>
  );
}

export function ProvinceChart({ provinces }: { provinces: ProvinceStatistic[] }) {
  if (provinces.length === 0) {
    return (
      <div className="chart-empty">
        <strong>No province rows for the latest year</strong>
        <p>The API has no ranked province statistics for this year.</p>
      </div>
    );
  }

  const max = Math.max(...provinces.map((item) => item.value));

  return (
    <div className="province-bars">
      {provinces.map((province, index) => (
        <div className="province-row" key={province.regionCode}>
          <span className="province-rank">{String(index + 1).padStart(2, '0')}</span>
          <span className="province-name">{province.regionName}</span>
          <span className="province-track" aria-hidden="true">
            <span
              className="province-fill"
              style={{ width: `${Math.max(2, (province.value / max) * 100)}%` }}
            />
          </span>
          <span className="province-value">{formatNumber(province.value)}</span>
        </div>
      ))}
    </div>
  );
}

function DataTable({
  columns,
  rows,
  summary,
}: {
  columns: string[];
  rows: string[][];
  summary: string;
}) {
  return (
    <details className="data-table">
      <summary>{summary}</summary>
      <div className="data-table__scroll">
        <table>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row[0]}>
                {columns.map((column, cellIndex) => (
                  <td key={column}>{row[cellIndex]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function aggregateMonthly(
  data: Array<{ date: string; count: number }>,
): Array<{ date: string; count: number }> {
  const months = new Map<string, number>();

  for (const item of data) {
    const month = `${item.date.slice(0, 7)}-01`;
    months.set(month, (months.get(month) ?? 0) + item.count);
  }

  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));
}

function fillDailySeries(
  data: Array<{ date: string; count: number }>,
  from: string | null,
  to: string | null,
): Array<{ date: string; count: number }> {
  if (data.length === 0) {
    return [];
  }

  const counts = new Map(data.map((item) => [item.date, item.count]));
  const start = new Date(`${from?.slice(0, 10) ?? data[0]?.date}T00:00:00.000Z`);
  const end = new Date(`${to?.slice(0, 10) ?? data.at(-1)?.date}T00:00:00.000Z`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return data;
  }

  const series: Array<{ date: string; count: number }> = [];
  const cursor = new Date(start);

  while (cursor <= end && series.length < 730) {
    const date = cursor.toISOString().slice(0, 10);
    series.push({ date, count: counts.get(date) ?? 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return series;
}
