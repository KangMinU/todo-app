// Integration coverage for the persistence + theme mechanism, exercised
// through the real provider + screen composition with a *mocked* Supabase
// backend (since the original localStorage path was replaced by cloud).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@/context/ThemeProvider';
import { TasksProvider } from '@/context/TasksProvider';
import { MainScreen } from '@/components/main/MainScreen';
import type { Task } from '@/lib/types';

const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ push: nav.push }),
}));

// In-memory "cloud db" that persists across remounts within a single test.
const cloud = vi.hoisted(() => ({
  tasks: [] as Task[],
  profileTheme: 'light' as 'light' | 'dark',
}));

vi.mock('@/lib/store/remote', () => ({
  listTasks: vi.fn(async () => [...cloud.tasks]),
  upsertTask: vi.fn(async (_c: unknown, task: Task) => {
    const idx = cloud.tasks.findIndex((t) => t.id === task.id);
    if (idx >= 0) cloud.tasks[idx] = task;
    else cloud.tasks.unshift(task);
  }),
  deleteTask: vi.fn(async (_c: unknown, id: string) => {
    cloud.tasks = cloud.tasks.filter((t) => t.id !== id);
  }),
  getProfile: vi.fn(async () => ({
    theme: cloud.profileTheme,
    display_name: null,
  })),
  upsertProfile: vi.fn(
    async (_c: unknown, patch: { theme?: 'light' | 'dark' }) => {
      if (patch.theme) cloud.profileTheme = patch.theme;
    },
  ),
}));

// Stable references — returning a fresh object each call would re-fire every
// useEffect that depends on `user` or `client`, looping forever.
const AUTH = vi.hoisted(() => ({
  user: { id: 'u1', email: 'a@b.com' },
  client: { __mock: 'client' } as object,
}));
vi.mock('@/context/AuthProvider', () => ({
  useAuth: () => AUTH,
}));

beforeEach(() => {
  nav.params = new URLSearchParams();
  document.documentElement.removeAttribute('data-theme');
  cloud.tasks = [];
  cloud.profileTheme = 'light';
  localStorage.clear();
});

function App() {
  return (
    <ThemeProvider>
      <TasksProvider>
        <MainScreen />
      </TasksProvider>
    </ThemeProvider>
  );
}

describe('app integration — cloud persistence & theme', () => {
  it('starts with an empty list when the cloud has no tasks (FR-019)', async () => {
    render(<App />);
    await waitFor(() =>
      expect(
        screen.queryByText(/Q4 디자인 시스템 토큰/),
      ).not.toBeInTheDocument(),
    );
  });

  it('persists an added task across a remount via the cloud', async () => {
    const { unmount } = render(<App />);
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText(/할 일을 추가하세요/),
      ).toBeInTheDocument(),
    );
    await userEvent.type(
      screen.getByPlaceholderText(/할 일을 추가하세요/),
      '영속성 테스트 작업{Enter}',
    );
    await waitFor(() =>
      expect(screen.getByText('영속성 테스트 작업')).toBeInTheDocument(),
    );
    expect(cloud.tasks.some((t) => t.title === '영속성 테스트 작업')).toBe(true);

    unmount();
    render(<App />);
    await waitFor(() =>
      expect(screen.getByText('영속성 테스트 작업')).toBeInTheDocument(),
    );
  });

  it('persists the theme across a remount via the user profile', async () => {
    const { unmount } = render(<App />);
    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('light'),
    );

    await userEvent.click(screen.getByRole('switch', { name: /테마/ }));
    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('dark'),
    );
    expect(cloud.profileTheme).toBe('dark');

    unmount();
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    render(<App />);
    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('dark'),
    );
  });
});
