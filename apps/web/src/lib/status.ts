import type { HealthReport } from '@disastermap/shared';
import { getWebEnv } from './env';

export type SystemStatus =
  | { reachable: true; report: HealthReport }
  | { reachable: false; error: string };

export async function getSystemStatus(): Promise<SystemStatus> {
  const env = getWebEnv();

  try {
    const response = await fetch(`${env.INTERNAL_API_URL}/health/ready`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(2500),
    });

    const report = (await response.json()) as HealthReport;

    if (
      typeof report !== 'object' ||
      report === null ||
      typeof report.status !== 'string' ||
      typeof report.checks !== 'object'
    ) {
      throw new Error(`Unexpected readiness response (HTTP ${response.status})`);
    }

    return { reachable: true, report };
  } catch (error) {
    return {
      reachable: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
