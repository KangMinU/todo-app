// T020 — SignupForm: client-side pw>=8 check, calls signUpWithPassword, shows
// duplicate-email error, pushes /main on success.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(),
}));

const auth = vi.hoisted(() => ({
  signUpWithPassword: vi.fn(),
  signInWithGoogle: vi.fn(),
}));
vi.mock('@/context/AuthProvider', () => ({
  useAuth: () => auth,
}));

import { SignupForm } from '@/components/auth/SignupForm';

// Stub window.location.assign — the form uses a full reload on success so the
// server middleware sees the freshly-set Supabase cookie.
const assign = vi.fn();
Object.defineProperty(window, 'location', {
  configurable: true,
  value: { ...window.location, assign },
});

describe('<SignupForm />', () => {
  beforeEach(() => {
    push.mockClear();
    assign.mockClear();
    auth.signUpWithPassword.mockReset();
    auth.signInWithGoogle.mockReset();
  });

  it('blocks submission and shows inline error when password < 8 chars', async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    await user.type(screen.getByLabelText('이메일'), 'a@b.com');
    await user.type(screen.getByLabelText(/비밀번호/), 'short');
    await user.click(screen.getByRole('button', { name: '회원가입' }));
    expect(auth.signUpWithPassword).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/8자/);
  });

  it('calls signUpWithPassword and full-reloads to /main on success', async () => {
    auth.signUpWithPassword.mockResolvedValueOnce({
      error: null,
      needsEmailConfirmation: false,
    });
    const user = userEvent.setup();
    render(<SignupForm />);
    await user.type(screen.getByLabelText('이메일'), 'new@user.com');
    await user.type(screen.getByLabelText(/비밀번호/), 'longenough');
    await user.click(screen.getByRole('button', { name: '회원가입' }));
    expect(auth.signUpWithPassword).toHaveBeenCalledWith(
      'new@user.com',
      'longenough',
    );
    expect(assign).toHaveBeenCalledWith('/main');
  });

  it('shows the "이메일 확인" message when signUp succeeds without a session', async () => {
    auth.signUpWithPassword.mockResolvedValueOnce({
      error: null,
      needsEmailConfirmation: true,
    });
    const user = userEvent.setup();
    render(<SignupForm />);
    await user.type(screen.getByLabelText('이메일'), 'new@user.com');
    await user.type(screen.getByLabelText(/비밀번호/), 'longenough');
    await user.click(screen.getByRole('button', { name: '회원가입' }));
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/확인 메일/);
  });

  it('shows "이미 가입된 이메일" message on duplicate-email response', async () => {
    auth.signUpWithPassword.mockResolvedValueOnce({
      error: 'User already registered',
    });
    const user = userEvent.setup();
    render(<SignupForm />);
    await user.type(screen.getByLabelText('이메일'), 'dup@user.com');
    await user.type(screen.getByLabelText(/비밀번호/), 'longenough');
    await user.click(screen.getByRole('button', { name: '회원가입' }));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/이미 가입된 이메일/);
  });

  it('shows a generic error for other failures', async () => {
    auth.signUpWithPassword.mockResolvedValueOnce({
      error: 'Network broken',
    });
    const user = userEvent.setup();
    render(<SignupForm />);
    await user.type(screen.getByLabelText('이메일'), 'a@b.com');
    await user.type(screen.getByLabelText(/비밀번호/), 'longenough');
    await user.click(screen.getByRole('button', { name: '회원가입' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/다시 시도/);
  });
});
