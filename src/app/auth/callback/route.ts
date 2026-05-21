// OAuth callback Route Handler.
//
// Supabase redirects here with `?code=...` after the user completes the
// provider flow. We exchange the code for a session and forward to the
// originally-intended path (validated by safeNext to block open redirects).

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { safeNext } from '@/lib/supabase/middleware';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = safeNext(searchParams.get('next')) ?? '/main';
  const errorParam = searchParams.get('error');

  if (errorParam) {
    return NextResponse.redirect(
      `${origin}/?auth_error=oauth_${encodeURIComponent(errorParam)}`,
    );
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/?auth_error=oauth_missing_code`);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(`${origin}/?auth_error=oauth_failed`);
  }

  return NextResponse.redirect(`${origin}${next}`);
}
