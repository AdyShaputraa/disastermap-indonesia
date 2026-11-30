export type DependencyStatus = 'up' | 'down';

export interface DependencyCheck {
  status: DependencyStatus;
  latencyMs: number;
  detail?: string;
  error?: string;
}

export type HealthStatus = 'ok' | 'degraded';

export interface HealthReport {
  status: HealthStatus;
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  checks: Record<string, DependencyCheck>;
}

export interface LivenessReport {
  status: 'ok';
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface RunCheckOptions {
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 2000;

export async function runCheck(
  check: () => Promise<string | undefined>,
  options: RunCheckOptions = {},
): Promise<DependencyCheck> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const startedAt = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const detail = await Promise.race([
      check(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Check timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
      }),
    ]);

    return {
      status: 'up',
      latencyMs: Math.round(performance.now() - startedAt),
      ...(detail ? { detail } : {}),
    };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Math.round(performance.now() - startedAt),
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export function buildHealthReport(input: {
  service: string;
  version: string;
  uptimeSeconds: number;
  checks: Record<string, DependencyCheck>;
  timestamp?: string;
}): HealthReport {
  const degraded = Object.values(input.checks).some((check) => check.status !== 'up');

  return {
    status: degraded ? 'degraded' : 'ok',
    service: input.service,
    version: input.version,
    timestamp: input.timestamp ?? new Date().toISOString(),
    uptimeSeconds: input.uptimeSeconds,
    checks: input.checks,
  };
}

export function buildLivenessReport(input: {
  service: string;
  version: string;
  uptimeSeconds: number;
  timestamp?: string;
}): LivenessReport {
  return {
    status: 'ok',
    service: input.service,
    version: input.version,
    timestamp: input.timestamp ?? new Date().toISOString(),
    uptimeSeconds: input.uptimeSeconds,
  };
}

export function healthHttpStatus(report: HealthReport): 200 | 503 {
  return report.status === 'ok' ? 200 : 503;
}
