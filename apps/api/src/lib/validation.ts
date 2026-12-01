import type { Request } from 'express';
import type { ZodType } from 'zod';
import { HttpError } from './http-error.js';

export function parseQuery<T>(schema: ZodType<T>, request: Request): T {
  const result = schema.safeParse(request.query);

  if (!result.success) {
    const message = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'query'}: ${issue.message}`)
      .join('; ');

    throw new HttpError(400, message);
  }

  return result.data;
}
