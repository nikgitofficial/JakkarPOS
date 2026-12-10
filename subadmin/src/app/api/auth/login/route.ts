import { cookies } from 'next/headers';
import { API_URL, COOKIE, cookieOpts, fail } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return fail(400, 'BAD_REQUEST', 'Invalid request'); }
  let r: Response;
  try {
    r = await fetch(`${API_URL}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ email: body.email, password: body.password, app: 'subadmin' }),
    });
  } catch { return fail(502, 'UPSTREAM_DOWN', 'Cannot reach the server. Please try again.'); }
  const j: any = await r.json().catch(() => null);
  if (!r.ok || !j?.success) return Response.json(j ?? { success: false, error: { code: 'LOGIN_FAILED', message: 'Login failed' } }, { status: r.status || 500 });
  cookies().set(COOKIE, j.data.accessToken, cookieOpts); // JWT stays server-side: httpOnly cookie
  return Response.json({ success: true, data: { account: j.data.account } });
}
