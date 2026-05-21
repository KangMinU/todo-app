// Next.js Edge middleware — delegates to lib/supabase/middleware.ts which
// refreshes the Supabase session cookie and gates protected paths.

import type { NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  // Run on everything except Next internals and static assets. updateSession
  // itself decides which paths to gate (protected: /main, /calendar, /stats).
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
