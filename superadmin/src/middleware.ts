import { NextResponse, type NextRequest } from 'next/server';

const COOKIE = 'rv_sa_token';

/** Cheap expiry check (signature is verified by the backend on every call). */
function alive(token: string | undefined) {
  if (!token) return false;
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp !== 'number' || payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const authed = alive(req.cookies.get(COOKIE)?.value);

  if (pathname.startsWith('/login')) {
    return authed ? NextResponse.redirect(new URL('/dashboard', req.url)) : NextResponse.next();
  }
  if (!authed) {
    const url = new URL('/login', req.url);
    if (pathname !== '/') url.searchParams.set('next', pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

// API routes handle their own auth (the proxy answers 401 JSON).
export const config = { matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'] };
