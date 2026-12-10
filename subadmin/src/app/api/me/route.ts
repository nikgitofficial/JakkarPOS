import { cookies } from 'next/headers';
import { API_URL, COOKIE, fail } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const t = cookies().get(COOKIE)?.value;
  if (!t) return fail(401, 'TOKEN_MISSING', 'Please sign in');
  try {
    const r = await fetch(`${API_URL}/auth/me/subadmin`, { headers: { authorization: `Bearer ${t}` }, cache: 'no-store' });
    const j = await r.json().catch(() => null);
    return Response.json(j ?? { success: false, error: { code: 'INTERNAL', message: 'Unexpected response' } }, { status: r.status });
  } catch { return fail(502, 'UPSTREAM_DOWN', 'Cannot reach the server.'); }
}
