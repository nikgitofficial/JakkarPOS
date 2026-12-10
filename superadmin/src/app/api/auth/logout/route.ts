import { COOKIE } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function POST() {
  const out = Response.json({ success: true, data: { loggedOut: true } });
  out.headers.append('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  return out;
}
