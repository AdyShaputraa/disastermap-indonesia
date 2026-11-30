import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';

interface ErrorWithStatus {
  status?: unknown;
  statusCode?: unknown;
}

function resolveStatus(error: unknown): number {
  if (typeof error !== 'object' || error === null) {
    return 500;
  }

  const candidate = error as ErrorWithStatus;
  const status = candidate.status ?? candidate.statusCode;

  return typeof status === 'number' && status >= 400 && status <= 599 ? status : 500;
}

export const notFoundHandler: RequestHandler = (req, res) => {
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
    const message =
      error instanceof Error ? error.message : typeof error === 'string' ? error : 'Request failed';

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

    res.status(status).json({
      error: {
        code: status >= 500 ? 'internal_error' : 'request_failed',
        message: status >= 500 && !options.exposeErrors ? 'Internal server error' : message,
        requestId: req.id,
      },
    });
  };
}
