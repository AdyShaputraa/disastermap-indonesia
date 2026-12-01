import { Router } from 'express';
import type { DisasterService } from '../services/disaster-service.js';
import { createDisasterRouter } from './disaster.js';

export interface V1RouterOptions {
  service: string;
  version: string;
  environment: string;
  startedAt: number;
  cacheMaxAgeSeconds?: number;
  disaster?: DisasterService;
}

export function createV1Router(options: V1RouterOptions): Router {
  const router = Router();

  router.get('/meta', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      service: options.service,
      version: options.version,
      environment: options.environment,
      apiVersion: 'v1',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round((Date.now() - options.startedAt) / 1000),
      capabilities: options.disaster
        ? ['events', 'filters', 'summary', 'analytics', 'layers', 'spatial-analysis']
        : [],
    });
  });

  if (options.disaster) {
    router.use(
      createDisasterRouter(options.disaster, {
        maxAgeSeconds: options.cacheMaxAgeSeconds ?? 15,
      }),
    );
  }

  return router;
}
