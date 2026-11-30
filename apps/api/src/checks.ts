import type { DependencyCheck } from '@disastermap/shared';

export interface HealthChecks {
  database: (timeoutMs?: number) => Promise<DependencyCheck>;
  postgis: (timeoutMs?: number) => Promise<DependencyCheck>;
  redis: (timeoutMs?: number) => Promise<DependencyCheck>;
}
