import { HttpException } from '@nestjs/common';

/** Every expected failure in the API. `code` is the stable machine-readable string the apps switch on. */
export class AppError extends HttpException {
  constructor(
    public readonly httpStatus: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super({ code, message, details }, httpStatus);
  }
}
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const badRequest = (msg: string, code = 'BAD_REQUEST', details?: unknown) => new AppError(400, code, msg, details);
export const conflict = (msg: string, code = 'CONFLICT', details?: unknown) => new AppError(409, code, msg, details);
export const forbidden = (msg = 'Forbidden', code = 'FORBIDDEN') => new AppError(403, code, msg);
export const unauthorized = (msg = 'Unauthorized', code = 'UNAUTHORIZED') => new AppError(401, code, msg);
