import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  buildHealthReport,
  buildLivenessReport,
  type DependencyCheck,
  HEALTH_PATHS,
  type HealthReport,
  healthHttpStatus,
} from '@disastermap/shared';

export interface WorkerChecks {
  database: (timeoutMs?: number) => Promise<DependencyCheck>;
  postgis: (timeoutMs?: number) => Promise<DependencyCheck>;
  redis: (timeoutMs?: number) => Promise<DependencyCheck>;
}

export interface WorkerHealthServerOptions {
  service: string;
  version: string;
  startedAt: number;
  checks: WorkerChecks;
  getProviderHealth?: () => Promise<unknown>;
  onError?: (error: Error) => void;
}

function uptimeSeconds(startedAt: number): number {
  return Math.round((Date.now() - startedAt) / 1000);
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);

  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(payload);
}

async function readiness(options: WorkerHealthServerOptions): Promise<HealthReport> {
  const [database, postgis, redis] = await Promise.all([
    options.checks.database(),
    options.checks.postgis(),
    options.checks.redis(),
  ]);

  return buildHealthReport({
    service: options.service,
    version: options.version,
    uptimeSeconds: uptimeSeconds(options.startedAt),
    checks: { database, postgis, redis },
  });
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: WorkerHealthServerOptions,
): Promise<void> {
  const path = new URL(request.url ?? '/', 'http://worker.local').pathname;

  if (request.method !== 'GET') {
    response.setHeader('allow', 'GET');
    sendJson(response, 405, {
      error: { code: 'method_not_allowed', message: `${request.method} is not allowed` },
    });
    return;
  }

  if (path === HEALTH_PATHS.live) {
    sendJson(
      response,
      200,
      buildLivenessReport({
        service: options.service,
        version: options.version,
        uptimeSeconds: uptimeSeconds(options.startedAt),
      }),
    );
    return;
  }

  if (path === HEALTH_PATHS.ready) {
    const report = await readiness(options);
    sendJson(response, healthHttpStatus(report), report);
    return;
  }

  if (path === '/providers') {
    if (!options.getProviderHealth) {
      sendJson(response, 404, {
        error: { code: 'not_found', message: 'Provider health is not configured' },
      });
      return;
    }

    const providers = await options.getProviderHealth();
    sendJson(response, 200, { providers });
    return;
  }

  sendJson(response, 404, {
    error: { code: 'not_found', message: `No route for GET ${path}` },
  });
}

export function createWorkerHealthServer(options: WorkerHealthServerOptions): Server {
  const server = createServer((request, response) => {
    handleRequest(request, response, options).catch((error: unknown) => {
      const normalized = error instanceof Error ? error : new Error(String(error));
      options.onError?.(normalized);

      if (response.headersSent) {
        response.destroy();
        return;
      }

      sendJson(response, 500, {
        error: { code: 'internal_error', message: 'Internal server error' },
      });
    });
  });

  server.requestTimeout = 10_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5000;
  server.maxHeadersCount = 100;

  return server;
}
