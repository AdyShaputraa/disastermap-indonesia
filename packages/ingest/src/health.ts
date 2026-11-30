import type { PrismaClient } from '@disastermap/database/prisma';
import { IngestionRepository, type ProviderHealthView } from './repository.js';
import { PROVIDER_IDS, type ProviderId } from './types.js';

const EMPTY_HEALTH: Omit<ProviderHealthView, 'provider'> = {
  status: 'unknown',
  checkedAt: null,
  lastSuccessAt: null,
  lastFailureAt: null,
  lastError: null,
  consecutiveFailures: 0,
  latencyMs: null,
};

export class ProviderHealthService {
  private readonly repository: IngestionRepository;

  constructor(prisma: PrismaClient) {
    this.repository = new IngestionRepository(prisma);
  }

  async list(): Promise<ProviderHealthView[]> {
    const stored = await this.repository.listHealth();
    const byProvider = new Map(stored.map((health) => [health.provider, health]));

    return PROVIDER_IDS.map(
      (provider) => byProvider.get(provider) ?? { provider, ...EMPTY_HEALTH },
    );
  }

  async get(provider: ProviderId): Promise<ProviderHealthView> {
    const health = await this.list();
    return (
      health.find((item) => item.provider === provider) ?? { provider, ...EMPTY_HEALTH }
    );
  }
}
