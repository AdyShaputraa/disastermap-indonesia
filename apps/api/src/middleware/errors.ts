import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';

interface ErrorWithStatus {
  status?: unknown;
  statusCode?: unknown;
  type?: unknown;
}

function resolveStatus(error: unknown): number {
  if (typeof error !== 'object' || error === null) {
    return 500;
  }

  const candidate = error as ErrorWithStatus;
  const status = candidate.status ?? candidate.statusCode;

  return typeof status === 'number' && status >= 400 && status <= 599 ? status : 500;
}

function resolveCode(error: unknown, status: number): string {
  if (status >= 500) {
    return 'internal_error';
  }

  if (typeof error === 'object' && error !== null) {
    const type = (error as ErrorWithStatus).type;

    if (type === 'entity.too.large') {
      return 'payload_too_large';
    }
    if (type === 'entity.parse.failed') {
      return 'invalid_json';
    }
  }

  return 'request_failed';
}

function resolveMessage(error: unknown, status: number, exposeErrors: boolean): string {
  if (status >= 500 && !exposeErrors) {
    return 'Internal server error';
  }

  if (typeof error === 'object' && error !== null) {
    const type = (error as ErrorWithStatus).type;

    if (type === 'entity.too.large') {
      return 'Request body is too large';
    }
    if (type === 'entity.parse.failed') {
      return 'Request body is not valid JSON';
    }
  }

  return error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : 'Request failed';
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(404).json({
    error: {
      code: 'not_found',
      message: `No route for ${req.method} ${req.originalUrl}`,
      requestId: req.id,
    },
  });
};

export function createErrorHandler(options: {
  logger: Logger;
  exposeErrors: boolean;
}): ErrorRequestHandler {
  return (error, req, res, _next) => {
    const status = resolveStatus(error);
    const message = resolveMessage(error, status, options.exposeErrors);

    if (status >= 500) {
      options.logger.error(
        { err: error, requestId: req.id, method: req.method, path: req.originalUrl },
        'request failed',
      );
    } else {
      options.logger.warn(
        { requestId: req.id, method: req.method, path: req.originalUrl, status },
        'request rejected',
      );
    }

    res.set('Cache-Control', 'no-store');
    res.status(status).json({
      error: {
        code: resolveCode(error, status),
        message,
        requestId: req.id,
      },
    });
  };
}
