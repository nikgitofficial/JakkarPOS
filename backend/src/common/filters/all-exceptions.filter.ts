import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors';

interface Envelope { code: string; message: string; details?: unknown }

/**
 * ONE place that turns every failure into the API's error envelope:
 *   { success: false, error: { code, message, details?, requestId } }
 * Internals (stack traces, SQL, constraint text) never reach the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Exceptions');

  catch(err: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request & { id?: string }>();
    const { status, error } = this.map(err);
    if (status >= 500) {
      this.log.error(`[${req.id ?? '-'}] ${req.method} ${req.path} → ${status}: ${(err as Error)?.stack ?? err}`);
    }
    if (res.headersSent) return;
    res.status(status).json({ success: false, error: { ...error, requestId: req.id } });
  }

  private map(err: unknown): { status: number; error: Envelope } {
    if (err instanceof ZodError) {
      const fe = err.flatten().fieldErrors as Record<string, string[] | undefined>;
      const msg = Object.entries(fe).map(([k, v]) => `${k}: ${(v ?? []).join(', ')}`).join('; ') || err.issues[0]?.message || 'Invalid input';
      return { status: 400, error: { code: 'VALIDATION', message: msg, details: { fieldErrors: fe } } };
    }
    if (err instanceof AppError) return { status: err.httpStatus, error: { code: err.code, message: err.message, details: err.details } };

    // Postgres errors (SQLSTATE)
    const pg = err as { code?: string; constraint?: string; name?: string };
    if (typeof pg?.code === 'string' && /^[0-9A-Z]{5}$/.test(pg.code)) {
      switch (pg.code) {
        case '23505': return { status: 409, error: { code: 'DUPLICATE', message: 'That value already exists', details: { constraint: pg.constraint } } };
        case '23514': return { status: 409, error: { code: 'CONSTRAINT', message: 'Not allowed (would break a data rule, e.g. negative stock)', details: { constraint: pg.constraint } } };
        case '23503': return { status: 409, error: { code: 'IN_USE', message: 'This record is referenced by other data and cannot be changed this way' } };
        case '22P02': case '22003': case '22007': return { status: 400, error: { code: 'BAD_REQUEST', message: 'Invalid value' } };
        case '57014': return { status: 503, error: { code: 'TIMEOUT', message: 'The request took too long. Narrow the date range and try again.' } };
      }
    }

    if (err instanceof HttpException) {
      const status = err.getStatus();
      if (status === 429) return { status, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again in a minute.' } };
      if (status === 404) return { status, error: { code: 'NOT_FOUND', message: 'Route not found' } };
      const r = err.getResponse();
      const message = typeof r === 'string' ? r : ((r as { message?: string | string[] }).message ?? err.message);
      return { status, error: { code: status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN' : 'BAD_REQUEST', message: Array.isArray(message) ? message.join('; ') : String(message) } };
    }

    // body-parser / http-errors (invalid JSON, payload too large …)
    const he = err as { status?: number; statusCode?: number; type?: string };
    const s = he?.status ?? he?.statusCode;
    if (typeof s === 'number' && s >= 400 && s < 500) {
      if (he.type === 'entity.too.large') return { status: 413, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } };
      if (he.type === 'entity.parse.failed') return { status: 400, error: { code: 'BAD_REQUEST', message: 'Invalid JSON body' } };
      return { status: s, error: { code: 'BAD_REQUEST', message: 'Bad request' } };
    }
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, error: { code: 'INTERNAL', message: 'Something went wrong' } };
  }
}
