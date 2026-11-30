import { Router } from 'express';

export interface V1RouterOptions {
  service: string;
  version: string;
  environment: string;
  startedAt: number;
}

export function createV1Router(options: V1RouterOptions): Router {
  const router = Router();

  router.get('/meta', (_req, res) => {
    res.json({
      service: options.service,
      version: options.version,
      environment: options.environment,
      apiVersion: 'v1',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round((Date.now() - options.startedAt) / 1000),
    });
  });

  return router;
}
