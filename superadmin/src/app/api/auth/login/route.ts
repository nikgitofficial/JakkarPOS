import { NextRequest } from 'next/server';
import { API_URL, COOKIE, COOKIE_MAX_AGE, failure } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  let body: { email?: unknown; password?: unknown };
  try { body = await req.json(); } catch { return failure(400, 'VALIDATION', 'Invalid request'); }

  let res: Response;
  try {
    res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: body.email, password: body.password, app: 'superadmin' }),
      cache: 'no-store',
    });
  } catch {
    return failure(502, 'UPSTREAM_UNREACHABLE', 'Cannot reach the API server. Try again shortly.');
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success || !json.data?.accessToken) {
    return Response.json(json ?? { success: false, error: { code: 'ERROR', message: 'Login failed' } }, { status: res.ok ? 502 : res.status });
  }
  if (json.data.account?.role !== 'SUPER_ADMIN') {
    return failure(403, 'WRONG_APP', 'Only super admin accounts can sign in here.');
  }

  const out = Response.json({ success: true, data: { account: json.data.account } });
  const secure = process.env.NODE_ENV === 'production';
  out.headers.append(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(json.data.accessToken)}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
  );
  return out;
}
