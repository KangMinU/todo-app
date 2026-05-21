// T009 — Verifies the browser supabase client wires env vars to @supabase/ssr.
//
// We mock @supabase/ssr's createBrowserClient so we can assert the args without
// touching the network or holding real session state.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@supabase/ssr', () => ({
  createBrowserClient: vi.fn(() => ({ __mock: 'browser-client' })),
}));

import { createBrowserClient } from '@supabase/ssr';

describe('src/lib/supabase/client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom does not populate process.env from .env.local automatically; the
    // module reads NEXT_PUBLIC_*, which Next's bundler inlines in real builds.
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  });

  it('exports createClient() that wires env vars to createBrowserClient', async () => {
    const mod = await import('@/lib/supabase/client');
    const client = mod.createClient();
    expect(createBrowserClient).toHaveBeenCalledWith(
      'https://test.supabase.co',
      'test-anon-key',
    );
    expect(client).toEqual({ __mock: 'browser-client' });
  });
});
