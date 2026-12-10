import { NextRequest } from 'next/server';
import { API_URL, COOKIE, failure } from '@/lib/server';

export const dynamic = 'force-dynamic';

async function forward(req: NextRequest, { params }: { params: { path: string[] } }) {
  const token = req.cookies.get(COOKIE)?.value;
  if (!token) return failure(401, 'UNAUTHORIZED', 'Not signed in');

  const target = `${API_URL}/superadmin/${params.path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const body = hasBody ? await req.text() : undefined;

  let res: Response;
  try {
    res = await fetch(target, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body || undefined,
      cache: 'no-store',
    });
  } catch {
    return failure(502, 'UPSTREAM_UNREACHABLE', 'Cannot reach the API server. Try again shortly.');
  }

  const text = await res.text();
  const out = new Response(text, {
    status: res.status,
    headers: { 'Content-Type': res.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store' },
  });
  // An invalid/expired token should drop the cookie so middleware sends the user to /login.
  if (res.status === 401) out.headers.append('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  return out;
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };
