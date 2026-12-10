import { API_URL, fail } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let b: any;
  try { b = await req.json(); } catch { return fail(400, 'BAD_REQUEST', 'Invalid request'); }
  let r: Response;
  try {
    r = await fetch(`${API_URL}/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ role: 'SUB_ADMIN', name: b.name, email: b.email, password: b.password, phone: b.phone || undefined, businessName: b.businessName }),
    });
  } catch { return fail(502, 'UPSTREAM_DOWN', 'Cannot reach the server. Please try again.'); }
  const j = await r.json().catch(() => null);
  return Response.json(j ?? { success: false, error: { code: 'INTERNAL', message: 'Unexpected response' } }, { status: r.status });
}
