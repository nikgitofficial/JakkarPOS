import { NextResponse, type NextRequest } from 'next/server';

const COOKIE = 'rv_subadmin_token';
const PUBLIC = ['/login', '/register', '/api/auth'];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + '/'))) return NextResponse.next();
  if (req.cookies.get(COOKIE)?.value) return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ success: false, error: { code: 'TOKEN_MISSING', message: 'Please sign in' } }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|logo-mark.png|logo-full.png).*)'] };
