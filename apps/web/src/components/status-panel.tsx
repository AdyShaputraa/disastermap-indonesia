import type { SystemStatus } from '@/lib/status';

const LABELS: Record<string, string> = {
  database: 'PostgreSQL',
  postgis: 'PostGIS',
  redis: 'Redis',
};

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp);

  return Number.isNaN(date.getTime()) ? timestamp : `${date.toISOString().slice(11, 19)} UTC`;
}

export function StatusPanel({ status, apiUrl }: { status: SystemStatus; apiUrl: string }) {
  if (!status.reachable) {
    return (
      <div>
        <p className="status-summary">
          <span className="dot" data-state="down" aria-hidden="true" />
          <span>API unreachable</span>
        </p>
        <p className="notice" data-tone="error">
          {status.error}
        </p>
        <p className="notice">
          The readiness probe at <code>{apiUrl}</code> did not answer. Start the stack or check the
          API logs.
        </p>
      </div>
    );
  }

  const { report } = status;
  const checks = Object.entries(report.checks);

  return (
    <div>
      <p className="status-summary" role="status">
        <span
          className="dot"
          data-state={report.status === 'ok' ? 'up' : 'degraded'}
          aria-hidden="true"
        />
        <span>
          {report.status === 'ok' ? 'All dependencies are reachable' : 'Degraded readiness'}
        </span>
        <span className="meta">
          v{report.version} / uptime {report.uptimeSeconds}s / checked{' '}
          {formatTimestamp(report.timestamp)}
        </span>
      </p>

      {checks.length === 0 ? (
        <p className="notice">The API returned no dependency checks.</p>
      ) : (
        <ul className="checks">
          {checks.map(([key, check]) => (
            <li className="check" key={key}>
              <span className="check-name">{LABELS[key] ?? key}</span>
              <span className="check-detail">
                {check.status === 'up'
                  ? (check.detail ?? 'Reachable')
                  : (check.error ?? 'Not reachable')}
              </span>
              <span className="check-state" data-state={check.status}>
                {check.status === 'up' ? 'Up' : 'Down'}
                <span className="latency"> / {check.latencyMs} ms</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
