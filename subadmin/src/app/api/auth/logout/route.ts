import { cookies } from 'next/headers';
import { COOKIE } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function POST() {
  cookies().delete(COOKIE);
  return Response.json({ success: true, data: { loggedOut: true } });
}
