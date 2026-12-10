import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/** Correlation id + access log (warnings for 4xx/5xx and slow requests only — keeps logs useful and cheap). */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly log = new Logger('HTTP');

  use(req: Request & { id?: string }, res: Response, next: NextFunction) {
    const incoming = req.headers['x-request-id'];
    req.id = typeof incoming === 'string' && /^[\w\-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', req.id);
    res.setHeader('Cache-Control', 'no-store'); // authenticated, per-user data must never sit in a shared cache
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      const line = `[${req.id}] ${req.method} ${req.path} ${res.statusCode} ${ms.toFixed(0)}ms`;
      if (res.statusCode >= 500) this.log.error(line);
      else if (res.statusCode >= 400 || ms > 1000) this.log.warn(line);
    });
    next();
  }
}
