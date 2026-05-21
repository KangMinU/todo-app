// T017 — AuthProvider subscribes to onAuthStateChange and exposes the helpers.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

type AuthCallback = (
  event: string,
  session: { user: { id: string; email: string } } | null,
) => void;
const captured: { cb?: AuthCallback } = {};

const authMock = {
  getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
  onAuthStateChange: vi.fn((cb: AuthCallback) => {
    captured.cb = cb;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  }),
  signInWithPassword: vi.fn(async () => ({ data: {}, error: null })),
  signUp: vi.fn(async () => ({ data: {}, error: null })),
  signInWithOAuth: vi.fn(async () => ({ data: {}, error: null })),
  signOut: vi.fn(async () => ({ error: null })),
};

vi.mock('@/lib/supabase/client', () => ({
  createClient: vi.fn(() => ({ auth: authMock })),
}));

import { AuthProvider, useAuth } from '@/context/AuthProvider';

function Probe() {
  const { user, signInWithPassword, signOut } = useAuth();
  return (
    <div>
      <span data-testid="user">{user ? user.email : 'anonymous'}</span>
      <button onClick={() => signInWithPassword('a@b.com', 'pw12345678')}>
        sign-in
      </button>
      <button onClick={() => signOut()}>sign-out</button>
    </div>
  );
}

describe('<AuthProvider />', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    captured.cb = undefined;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  });

  it('starts with no user and subscribes to auth state changes', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(screen.getByTestId('user').textContent).toBe('anonymous');
    expect(authMock.onAuthStateChange).toHaveBeenCalledTimes(1);
  });

  it('flips to the signed-in user when SIGNED_IN fires', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await act(async () => {
      captured.cb!('SIGNED_IN', {
        user: { id: 'u1', email: 'a@b.com' },
      });
    });
    expect(screen.getByTestId('user').textContent).toBe('a@b.com');
  });

  it('flips back to anonymous on SIGNED_OUT', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await act(async () => {
      captured.cb!('SIGNED_IN', { user: { id: 'u1', email: 'a@b.com' } });
    });
    await act(async () => {
      captured.cb!('SIGNED_OUT', null);
    });
    expect(screen.getByTestId('user').textContent).toBe('anonymous');
  });

  it('signInWithPassword calls supabase.auth.signInWithPassword', async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await user.click(screen.getByText('sign-in'));
    expect(authMock.signInWithPassword).toHaveBeenCalledWith({
      email: 'a@b.com',
      password: 'pw12345678',
    });
  });

  it('signOut calls supabase.auth.signOut', async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await user.click(screen.getByText('sign-out'));
    expect(authMock.signOut).toHaveBeenCalledTimes(1);
  });
});
