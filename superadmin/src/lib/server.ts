import 'server-only';

export const API_URL = (process.env.API_URL ?? 'http://localhost:4000/api/v1').replace(/\/+$/, '');
export const COOKIE = 'rv_sa_token';
export const COOKIE_MAX_AGE = 60 * 60 * 8; // 8h

export const failure = (status: number, code: string, message: string) =>
  Response.json({ success: false, error: { code, message } }, { status });
