// T010 — Verifies the server supabase client wires Next's cookies() helpers
// (getAll / setAll) to @supabase/ssr's createServerClient.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const cookieStore = {
  getAll: vi.fn(() => [
    { name: 'sb-token', value: 'abc' },
  ]),
  set: vi.fn(),
};

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => cookieStore),
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn((_url, _key, opts) => ({
    __mock: 'server-client',
    __opts: opts,
  })),
}));

import { createServerClient } from '@supabase/ssr';

describe('src/lib/supabase/server', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  });

  it('createClient() passes URL+anon key and cookie helpers', async () => {
    const mod = await import('@/lib/supabase/server');
    const client = await mod.createClient();
    expect(createServerClient).toHaveBeenCalledTimes(1);
    const args = (createServerClient as unknown as { mock: { calls: unknown[][] } }).mock
      .calls[0];
    expect(args[0]).toBe('https://test.supabase.co');
    expect(args[1]).toBe('test-anon-key');
    const opts = args[2] as { cookies: { getAll: () => unknown; setAll: (c: unknown) => void } };
    expect(typeof opts.cookies.getAll).toBe('function');
    expect(typeof opts.cookies.setAll).toBe('function');
    expect(client).toMatchObject({ __mock: 'server-client' });
  });

  it('cookies.getAll() returns the cookie store contents', async () => {
    const mod = await import('@/lib/supabase/server');
    await mod.createClient();
    const opts = (createServerClient as unknown as { mock: { calls: unknown[][] } }).mock
      .calls[0][2] as {
      cookies: { getAll: () => Array<{ name: string; value: string }> };
    };
    const all = opts.cookies.getAll();
    expect(all).toEqual([{ name: 'sb-token', value: 'abc' }]);
  });

  it('cookies.setAll() forwards every cookie via store.set()', async () => {
    const mod = await import('@/lib/supabase/server');
    await mod.createClient();
    const opts = (createServerClient as unknown as { mock: { calls: unknown[][] } }).mock
      .calls[0][2] as {
      cookies: {
        setAll: (
          cookies: Array<{ name: string; value: string; options: object }>,
        ) => void;
      };
    };
    opts.cookies.setAll([
      { name: 'a', value: '1', options: { path: '/' } },
      { name: 'b', value: '2', options: { httpOnly: true } },
    ]);
    expect(cookieStore.set).toHaveBeenCalledTimes(2);
    expect(cookieStore.set).toHaveBeenNthCalledWith(1, {
      name: 'a',
      value: '1',
      path: '/',
    });
    expect(cookieStore.set).toHaveBeenNthCalledWith(2, {
      name: 'b',
      value: '2',
      httpOnly: true,
    });
  });
});
