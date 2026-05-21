// T034 — ThemeProvider: anti-FOUC localStorage path stays intact, plus the
// cloud path hydrates from profiles and upserts on toggle when signed in.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { THEME_KEY } from '@/lib/store/persistence';

const remote = vi.hoisted(() => ({
  getProfile: vi.fn(),
  upsertProfile: vi.fn(),
}));
vi.mock('@/lib/store/remote', () => remote);

const auth = vi.hoisted(() => ({
  current: {
    user: null as null | { id: string; email: string },
    client: { __mock: 'client' } as object,
  },
}));
vi.mock('@/context/AuthProvider', () => ({
  useAuth: () => auth.current,
}));

import { ThemeProvider, useTheme } from '@/context/ThemeProvider';

function ThemeProbe() {
  const { theme, toggleTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <button onClick={toggleTheme}>toggle</button>
    </div>
  );
}

function setup() {
  return render(
    <ThemeProvider>
      <ThemeProbe />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  remote.getProfile.mockReset();
  remote.upsertProfile.mockReset();
  remote.getProfile.mockResolvedValue(null);
  remote.upsertProfile.mockResolvedValue(undefined);
  auth.current = { user: null, client: { __mock: 'client' } };
  document.documentElement.removeAttribute('data-theme');
});

describe('ThemeProvider', () => {
  it('defaults to light and applies data-theme', () => {
    setup();
    expect(screen.getByTestId('theme')).toHaveTextContent('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('toggleTheme flips the theme, applies data-theme, and persists to localStorage', async () => {
    setup();
    await userEvent.click(screen.getByText('toggle'));
    expect(screen.getByTestId('theme')).toHaveTextContent('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  it('hydrates the stored theme on mount (no user, anti-FOUC path)', () => {
    localStorage.setItem(THEME_KEY, 'dark');
    setup();
    expect(screen.getByTestId('theme')).toHaveTextContent('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('hydrates from profiles.theme when a user is signed in', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    remote.getProfile.mockResolvedValueOnce({ theme: 'dark', display_name: null });
    setup();
    await waitFor(() =>
      expect(screen.getByTestId('theme')).toHaveTextContent('dark'),
    );
  });

  it('upserts the new theme to profiles on toggle when signed in', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    setup();
    // Wait for any initial async hydrate to settle (getProfile returns null).
    await waitFor(() => expect(remote.getProfile).toHaveBeenCalled());
    await userEvent.click(screen.getByText('toggle'));
    expect(remote.upsertProfile).toHaveBeenCalledWith(
      { __mock: 'client' },
      { theme: 'dark' },
      'u1',
    );
  });

  it('does NOT call upsertProfile when there is no user (toggle stays local-only)', async () => {
    setup();
    await userEvent.click(screen.getByText('toggle'));
    expect(remote.upsertProfile).not.toHaveBeenCalled();
  });
});
