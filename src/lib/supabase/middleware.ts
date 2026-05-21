// Middleware-time Supabase helpers.
//
// updateSession() does two things:
//   1) Refreshes the access token on every request that has one (so server
//      components see an up-to-date session).
//   2) Guards protected paths: unauthenticated visitors of /main, /calendar,
//      or /stats are redirected to '/?next=<original path+search>'.
//
// safeNext() validates the ?next= value to prevent open redirects — it must
// be an internal path that starts with a single '/'.

import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { Database } from './database.types';

const PROTECTED_PREFIXES = ['/main', '/calendar', '/stats'];

function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + '/'),
  );
}

export function safeNext(value: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith('/')) return null;
  if (value.startsWith('//')) return null;
  return value;
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;
  if (!user && isProtected(pathname)) {
    const redirectUrl = new URL('/', request.url);
    redirectUrl.searchParams.set('next', pathname + (search || ''));
    return NextResponse.redirect(redirectUrl);
  }

  return response;
}
