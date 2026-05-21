// T021 — LoginForm: calls signInWithPassword, shows single generic error on
// any failure (FR-006: no account-existence disclosure), routes to /main on
// success, reads `next` query and respects safeNext().

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const push = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ value: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => search.value,
}));

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signInWithGoogle: vi.fn(),
}));
vi.mock('@/context/AuthProvider', () => ({
  useAuth: () => auth,
}));

import { LoginForm } from '@/components/auth/LoginForm';

// Stub window.location.assign — same rationale as SignupForm.
const assign = vi.fn();
Object.defineProperty(window, 'location', {
  configurable: true,
  value: { ...window.location, assign },
});

describe('<LoginForm />', () => {
  beforeEach(() => {
    push.mockClear();
    assign.mockClear();
    auth.signInWithPassword.mockReset();
    auth.signInWithGoogle.mockReset();
    search.value = new URLSearchParams();
  });

  it('calls signInWithPassword and routes to /main on success', async () => {
    auth.signInWithPassword.mockResolvedValueOnce({ error: null });
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.type(screen.getByLabelText('이메일'), 'a@b.com');
    await user.type(screen.getByLabelText('비밀번호'), 'pw12345678');
    await user.click(screen.getByRole('button', { name: '로그인' }));
    expect(auth.signInWithPassword).toHaveBeenCalledWith(
      'a@b.com',
      'pw12345678',
    );
    expect(assign).toHaveBeenCalledWith('/main');
  });

  it('shows the FR-006 generic error on Invalid login credentials', async () => {
    auth.signInWithPassword.mockResolvedValueOnce({
      error: 'Invalid login credentials',
    });
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.type(screen.getByLabelText('이메일'), 'a@b.com');
    await user.type(screen.getByLabelText('비밀번호'), 'wrong');
    await user.click(screen.getByRole('button', { name: '로그인' }));
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      /이메일 또는 비밀번호가 올바르지 않습니다/,
    );
  });

  it('shows the same generic error on any other auth failure', async () => {
    auth.signInWithPassword.mockResolvedValueOnce({
      error: 'rate limited',
    });
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.type(screen.getByLabelText('이메일'), 'a@b.com');
    await user.type(screen.getByLabelText('비밀번호'), 'pw12345678');
    await user.click(screen.getByRole('button', { name: '로그인' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('Google button calls signInWithGoogle (wiring exists from US1; OAuth completes in US4)', async () => {
    auth.signInWithGoogle.mockResolvedValueOnce({ error: null });
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.click(screen.getByRole('button', { name: /Google/ }));
    expect(auth.signInWithGoogle).toHaveBeenCalledTimes(1);
  });

  it('pushes safeNext(?next=) on success when present', async () => {
    auth.signInWithPassword.mockResolvedValueOnce({ error: null });
    search.value = new URLSearchParams('?next=/calendar');
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.type(screen.getByLabelText('이메일'), 'a@b.com');
    await user.type(screen.getByLabelText('비밀번호'), 'pw12345678');
    await user.click(screen.getByRole('button', { name: '로그인' }));
    expect(assign).toHaveBeenCalledWith('/calendar');
  });

  it('falls back to /main when ?next= is unsafe (protocol-relative)', async () => {
    auth.signInWithPassword.mockResolvedValueOnce({ error: null });
    search.value = new URLSearchParams('?next=//evil');
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.type(screen.getByLabelText('이메일'), 'a@b.com');
    await user.type(screen.getByLabelText('비밀번호'), 'pw12345678');
    await user.click(screen.getByRole('button', { name: '로그인' }));
    expect(assign).toHaveBeenCalledWith('/main');
  });
});
