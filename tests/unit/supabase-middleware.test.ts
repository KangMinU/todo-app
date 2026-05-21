// T011 — updateSession() should:
//   - Pass-through for unprotected paths
//   - Redirect unauthenticated visitors of /main, /calendar, /stats to
//     '/?next=<original path+search>'
//   - Pass-through for authenticated visitors of protected paths
// safeNext() should accept internal paths and reject //, https://, etc.

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Build a minimal NextRequest stand-in that updateSession() can consume.
function makeRequest(pathname: string, search = '') {
  const url = `http://localhost:3000${pathname}${search}`;
  return {
    nextUrl: { pathname, search, href: url },
    url,
    cookies: { getAll: () => [], set: vi.fn() },
    headers: new Headers(),
  };
}

const supabaseAuthMock = {
  getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
};

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({ auth: supabaseAuthMock })),
}));

// Mock next/server's NextResponse with a tiny class so we can inspect what was
// returned without booting Next.
vi.mock('next/server', () => {
  class FakeResponse {
    static next(opts?: { request?: unknown }) {
      return { type: 'next', opts };
    }
    static redirect(url: URL | string) {
      return { type: 'redirect', url: url.toString() };
    }
  }
  return { NextResponse: FakeResponse };
});

describe('src/lib/supabase/middleware — safeNext()', () => {
  it('accepts a normal internal path', async () => {
    const { safeNext } = await import('@/lib/supabase/middleware');
    expect(safeNext('/calendar')).toBe('/calendar');
    expect(safeNext('/main?view=today')).toBe('/main?view=today');
  });

  it('rejects protocol-relative and absolute external URLs', async () => {
    const { safeNext } = await import('@/lib/supabase/middleware');
    expect(safeNext('//evil')).toBeNull();
    expect(safeNext('https://evil/')).toBeNull();
    expect(safeNext('http://evil/')).toBeNull();
  });

  it('rejects empty / null / non-leading-slash inputs', async () => {
    const { safeNext } = await import('@/lib/supabase/middleware');
    expect(safeNext('')).toBeNull();
    expect(safeNext(null)).toBeNull();
    expect(safeNext('relative/path')).toBeNull();
  });
});

describe('src/lib/supabase/middleware — updateSession()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  });

  it('redirects unauthenticated /main to /?next=/main', async () => {
    supabaseAuthMock.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: null,
    });
    const { updateSession } = await import('@/lib/supabase/middleware');
    const res = await updateSession(makeRequest('/main') as never);
    expect(res).toMatchObject({ type: 'redirect' });
    expect((res as { url: string }).url).toContain('/?next=%2Fmain');
  });

  it('preserves the search string in next= for /calendar?view=today', async () => {
    supabaseAuthMock.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: null,
    });
    const { updateSession } = await import('@/lib/supabase/middleware');
    const res = await updateSession(makeRequest('/calendar', '?view=today') as never);
    expect(res).toMatchObject({ type: 'redirect' });
    expect((res as { url: string }).url).toContain(
      'next=%2Fcalendar%3Fview%3Dtoday',
    );
  });

  it('passes through unauthenticated visits to / (login page)', async () => {
    supabaseAuthMock.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: null,
    });
    const { updateSession } = await import('@/lib/supabase/middleware');
    const res = await updateSession(makeRequest('/') as never);
    expect(res).toMatchObject({ type: 'next' });
  });

  it('passes through authenticated visits to /main', async () => {
    supabaseAuthMock.getUser.mockResolvedValueOnce({
      data: { user: { id: 'u1' } as never },
      error: null,
    });
    const { updateSession } = await import('@/lib/supabase/middleware');
    const res = await updateSession(makeRequest('/main') as never);
    expect(res).toMatchObject({ type: 'next' });
  });
});
