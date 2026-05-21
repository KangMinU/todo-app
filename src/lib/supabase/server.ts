// Server-side Supabase client (Server Components, Route Handlers, Server
// Actions). Wires Next's cookies() store to @supabase/ssr so SSR shares the
// session with the browser client.

import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import type { Database } from './database.types';

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          // In Server Components, `set` may throw — the middleware refreshes
          // the session anyway, so it's safe to swallow here.
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set({ name, value, ...options });
            });
          } catch {
            // no-op
          }
        },
      },
    },
  );
}
