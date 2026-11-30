import { StatusPanel } from '@/components/status-panel';
import { getWebEnv } from '@/lib/env';
import { getSystemStatus } from '@/lib/status';

export const dynamic = 'force-dynamic';

const WIRED = [
  'pnpm workspace with three apps and five shared packages',
  'Next.js 16 frontend with an operator status page',
  'Express 5 API with versioned routes and structured logging',
  'Worker process with a liveness and readiness server',
  'PostgreSQL 17 and PostGIS provisioned by Docker Compose',
  'Redis 8 connection shared by the API and worker',
  'Nginx gateway in front of the web app and API',
  'Zod environment validation at every process boundary',
  'GitHub Actions CI for lint, types, tests, builds, and a stack smoke test',
];

const PENDING = [
  'Domain schema and versioned database migrations',
  'Hazard, report, and shelter data models',
  'Map rendering and spatial queries',
  'Authentication and role management',
  'Background job handlers on Redis',
];

export default async function HomePage() {
  const env = getWebEnv();
  const status = await getSystemStatus();

  return (
    <main className="shell">
      <header className="masthead">
        <p className="eyebrow">DisasterMap Indonesia / platform scaffold</p>
        <h1>Platform foundation for a national disaster map.</h1>
        <p className="lede">
          The web app, API, worker, and shared packages are wired to PostgreSQL with PostGIS, Redis,
          and an Nginx gateway. Business features are intentionally not implemented yet.
        </p>
        <p className="masthead-meta">
          <span>Version {env.SERVICE_VERSION}</span>
          <span>Mode {env.NODE_ENV}</span>
          <span>API {env.INTERNAL_API_URL}</span>
        </p>
      </header>

      <section className="section" aria-labelledby="runtime-heading">
        <div className="section-head">
          <h2 className="section-label" id="runtime-heading">
            <span>01</span>
            Runtime status
          </h2>
          <a className="refresh" href="/">
            Refresh status
          </a>
        </div>
        <StatusPanel status={status} apiUrl={env.INTERNAL_API_URL} />
      </section>

      <section className="section" aria-labelledby="scope-heading">
        <div className="section-head">
          <h2 className="section-label" id="scope-heading">
            <span>02</span>
            Scaffold scope
          </h2>
        </div>
        <div className="scope">
          <div>
            <h3>Wired now</h3>
            <ul>
              {WIRED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Not implemented yet</h3>
            <ul>
              {PENDING.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <footer>
        <span className="footer-note">
          Browser API requests use <code>{env.NEXT_PUBLIC_API_BASE_URL}</code> through the gateway.
        </span>
        <span className="footer-note">
          Architecture and workflow notes: <code>docs/architecture.md</code>,{' '}
          <code>docs/development.md</code>.
        </span>
      </footer>
    </main>
  );
}
