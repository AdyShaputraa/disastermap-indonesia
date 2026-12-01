import { API_PREFIX, REQUEST_ID_HEADER } from '@disastermap/shared';
import cors from 'cors';
import express, { type Request } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { HealthChecks } from './checks.js';
import { createErrorHandler, notFoundHandler } from './middleware/errors.js';
import { createRateLimiter, type RateLimitOptions } from './middleware/rate-limit.js';
import { requestId } from './middleware/request-id.js';
import { createHealthRouter } from './routes/health.js';
import { createV1Router } from './routes/v1.js';
import type { DisasterService } from './services/disaster-service.js';

export interface AppDependencies {
  logger: Logger;
  service: string;
  version: string;
  environment: string;
  corsOrigins: string[];
  trustProxy: boolean | number;
  exposeErrors: boolean;
  startedAt: number;
  healthTimeoutMs: number;
  checks: HealthChecks;
  disaster?: DisasterService;
  rateLimit?: RateLimitOptions;
  cacheMaxAgeSeconds?: number;
}

export function createApp(deps: AppDependencies): express.Express {
  const app = express();
  const allowAnyOrigin = deps.corsOrigins.includes('*');

  app.disable('x-powered-by');
  // `true` means one trusted proxy hop (Nginx). Use a number for a longer
  // trusted chain, or false when clients connect directly.
  app.set('trust proxy', deps.trustProxy === true ? 1 : deps.trustProxy);

  app.use(requestId());
  app.use(
    pinoHttp({
      logger: deps.logger,
      genReqId: (req) => (req as unknown as Request).id,
      autoLogging: {
        ignore: (req) => req.url?.startsWith('/health') ?? false,
      },
      customLogLevel: (_req, res, error) => {
        if (error || res.statusCode >= 500) {
          return 'error';
        }
        return res.statusCode >= 400 ? 'warn' : 'info';
      },
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: allowAnyOrigin ? '*' : deps.corsOrigins,
      credentials: false,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', REQUEST_ID_HEADER],
      exposedHeaders: [
        REQUEST_ID_HEADER,
        'RateLimit-Limit',
        'RateLimit-Remaining',
        'RateLimit-Reset',
        'Retry-After',
      ],
      maxAge: 86_400,
    }),
  );
  app.use(
    createRateLimiter(
      deps.rateLimit ?? {
        enabled: false,
        windowMs: 60_000,
        max: 300,
      },
    ),
  );
  app.use(express.json({ limit: '1mb', type: ['application/json', 'application/*+json'] }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.get('/', (_req, res) => {
    res.json({
      service: deps.service,
      version: deps.version,
      environment: deps.environment,
      endpoints: {
        liveness: '/health/live',
        readiness: '/health/ready',
        api: API_PREFIX,
      },
    });
  });

  app.use(
    '/health',
    createHealthRouter({
      service: deps.service,
      version: deps.version,
      startedAt: deps.startedAt,
      timeoutMs: deps.healthTimeoutMs,
      checks: deps.checks,
    }),
  );

  app.use(
    API_PREFIX,
    createV1Router({
      service: deps.service,
      version: deps.version,
      environment: deps.environment,
      startedAt: deps.startedAt,
      ...(deps.cacheMaxAgeSeconds === undefined
        ? {}
        : { cacheMaxAgeSeconds: deps.cacheMaxAgeSeconds }),
      ...(deps.disaster ? { disaster: deps.disaster } : {}),
    }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger: deps.logger, exposeErrors: deps.exposeErrors }));

  return app;
}
