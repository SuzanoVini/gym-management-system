import { createServerClient } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';

export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            req.cookies.set(name, value);
          }
          res = NextResponse.next({ request: req });
          for (const { name, value, options } of cookiesToSet) {
            res.cookies.set(name, value, options);
          }
        },
      },
    }
  );

  // Verified locally with the project's signing key; also refreshes an expired session.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims.sub);

  const { pathname } = req.nextUrl;
  const isAuthRoute = pathname.startsWith('/login') || pathname.startsWith('/reset-password');

  if (!signedIn && !isAuthRoute) {
    return redirectKeepingCookies(new URL('/login', req.url), res);
  }
  if (signedIn && isAuthRoute) {
    return redirectKeepingCookies(new URL('/', req.url), res);
  }
  return res;
}

/** A refreshed session lives in `res`'s cookies; a redirect must carry them or the next request is signed out. */
function redirectKeepingCookies(url: URL, res: NextResponse) {
  const redirect = NextResponse.redirect(url);
  for (const cookie of res.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  return redirect;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder files (images, etc.)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|brand|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)).*)',
  ],
};
