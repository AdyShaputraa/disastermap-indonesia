export const SERVICE_NAMES = {
  api: 'disastermap-api',
  web: 'disastermap-web',
  worker: 'disastermap-worker',
} as const;

export type ServiceName = (typeof SERVICE_NAMES)[keyof typeof SERVICE_NAMES];

export const API_PREFIX = '/api/v1';

export const HEALTH_PATHS = {
  live: '/health/live',
  ready: '/health/ready',
} as const;

export const REQUEST_ID_HEADER = 'x-request-id';
