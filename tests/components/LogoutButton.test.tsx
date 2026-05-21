// T022 — LogoutButton: renders an accessible button, calls signOut, routes /.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

const auth = vi.hoisted(() => ({
  signOut: vi.fn(),
}));
vi.mock('@/context/AuthProvider', () => ({
  useAuth: () => auth,
}));

import { LogoutButton } from '@/components/auth/LogoutButton';

describe('<LogoutButton />', () => {
  beforeEach(() => {
    push.mockClear();
    auth.signOut.mockReset();
    auth.signOut.mockResolvedValue(undefined);
  });

  it('renders a button with an accessible name', () => {
    render(<LogoutButton />);
    expect(
      screen.getByRole('button', { name: '로그아웃' }),
    ).toBeInTheDocument();
  });

  it('calls signOut then router.push("/")', async () => {
    const user = userEvent.setup();
    render(<LogoutButton />);
    await user.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/');
  });
});
