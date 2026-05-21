// Browser-side Supabase client. Use this in client components / hooks.
// The server-side variant lives in `./server.ts` and uses Next's cookies()
// helper so SSR sees the same session.

import { createBrowserClient } from '@supabase/ssr';
import type { Database } from './database.types';

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
