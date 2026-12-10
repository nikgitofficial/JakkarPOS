import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { API_URL, COOKIE, fail } from '@/lib/server';

export const dynamic = 'force-dynamic';

async function handler(req: NextRequest, { params }: { params: { path: string[] } }) {
  const token = cookies().get(COOKIE)?.value;
  if (!token) return fail(401, 'TOKEN_MISSING', 'Please sign in');
  const url = `${API_URL}/subadmin/${params.path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: req.headers.get('accept') ?? '*/*' };
  let body: string | undefined;
  if (!['GET', 'HEAD'].includes(req.method)) {
    body = await req.text();
    headers['content-type'] = 'application/json';
    if (!body) body = '{}';
  }
  let r: Response;
  try { r = await fetch(url, { method: req.method, headers, body, cache: 'no-store' }); }
  catch { return fail(502, 'UPSTREAM_DOWN', 'Cannot reach the server. Please try again.'); }

  const ct = r.headers.get('content-type') ?? '';
  const out = new Headers();
  if (ct) out.set('content-type', ct);
  const cd = r.headers.get('content-disposition');
  if (cd) out.set('content-disposition', cd);
  out.set('cache-control', 'no-store');
  return new Response(await r.arrayBuffer(), { status: r.status, headers: out });
}
export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE };
