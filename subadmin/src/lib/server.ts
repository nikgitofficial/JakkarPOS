export const API_URL = (process.env.API_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '');
export const COOKIE = 'rv_subadmin_token';
export const cookieOpts = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: 60 * 60 * 8,
};
export const fail = (status: number, code: string, message: string) =>
  Response.json({ success: false, error: { code, message } }, { status });
