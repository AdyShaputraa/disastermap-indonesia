import pino, { type Logger, type LoggerOptions } from 'pino';

const DEFAULT_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'password',
  'token',
  'accessToken',
  'refreshToken',
];

export interface CreateLoggerOptions {
  name: string;
  level?: string;
  pretty?: boolean;
  base?: Record<string, unknown>;
  redact?: string[];
}

export function createLogger(options: CreateLoggerOptions): Logger {
  const pretty = options.pretty ?? process.env.NODE_ENV !== 'production';
  const redactPaths = [...new Set([...DEFAULT_REDACT_PATHS, ...(options.redact ?? [])])];

  const loggerOptions: LoggerOptions = {
    level: options.level ?? 'info',
    base: { service: options.name, ...options.base },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: redactPaths,
      censor: '[redacted]',
    },
  };

  if (pretty) {
    loggerOptions.transport = {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname',
      },
    };
  }

  return pino(loggerOptions);
}
