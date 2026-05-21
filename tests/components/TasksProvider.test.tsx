// T033 — TasksProvider: cloud edition.
//
// - When no user: tasks stay empty and CRUD calls are no-ops.
// - When user present: hydrates from listTasks, mirrors mutations through
//   upsertTask/deleteTask (optimistic), rolls back on failure.
// - On user → null (SIGNED_OUT): in-memory cache clears.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Task } from '@/lib/types';

const remote = vi.hoisted(() => ({
  listTasks: vi.fn(),
  upsertTask: vi.fn(),
  deleteTask: vi.fn(),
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

import { TasksProvider, useTasks } from '@/context/TasksProvider';

function Probe() {
  const {
    tasks,
    addTask,
    toggleDone,
    deleteTask,
    updateTask,
    addSub,
    toggleSub,
    deleteSub,
  } = useTasks();
  const first = tasks[0];
  return (
    <div>
      <span data-testid="count">{tasks.length}</span>
      <span data-testid="first-title">{first?.title}</span>
      <span data-testid="first-done">{String(first?.done)}</span>
      <span data-testid="first-subs">{first?.subs.length}</span>
      <button onClick={() => addTask('새 작업', null, 'today')}>add</button>
      <button onClick={() => first && toggleDone(first.id)}>toggleDone</button>
      <button onClick={() => first && deleteTask(first.id)}>delete</button>
      <button onClick={() => first && updateTask(first.id, { title: '수정됨' })}>
        update
      </button>
      <button onClick={() => first && addSub(first.id, '새 서브')}>addSub</button>
      <button onClick={() => first && first.subs[0] && toggleSub(first.id, first.subs[0].id)}>
        toggleSub
      </button>
      <button onClick={() => first && first.subs[0] && deleteSub(first.id, first.subs[0].id)}>
        deleteSub
      </button>
    </div>
  );
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-cloud-1',
    title: '클라우드 작업',
    due: '2026-05-15',
    priority: 'none',
    category: 'dev',
    starred: false,
    done: false,
    notes: '',
    subs: [{ id: 's1', text: '하위', done: false }],
    ...overrides,
  };
}

beforeEach(() => {
  remote.listTasks.mockReset();
  remote.upsertTask.mockReset();
  remote.deleteTask.mockReset();
  remote.listTasks.mockResolvedValue([]);
  remote.upsertTask.mockResolvedValue(undefined);
  remote.deleteTask.mockResolvedValue(undefined);
  auth.current = { user: null, client: { __mock: 'client' } };
});

describe('TasksProvider (cloud)', () => {
  it('starts empty and ignores CRUD when no user is signed in', async () => {
    render(
      <TasksProvider>
        <Probe />
      </TasksProvider>,
    );
    expect(screen.getByTestId('count').textContent).toBe('0');
    await userEvent.click(screen.getByText('add'));
    expect(remote.upsertTask).not.toHaveBeenCalled();
    expect(screen.getByTestId('count').textContent).toBe('0');
  });

  it('hydrates tasks from listTasks when a user becomes available', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    remote.listTasks.mockResolvedValueOnce([makeTask({ id: 't1', title: '첫 작업' })]);
    render(
      <TasksProvider>
        <Probe />
      </TasksProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('count').textContent).toBe('1'),
    );
    expect(screen.getByTestId('first-title').textContent).toBe('첫 작업');
    expect(remote.listTasks).toHaveBeenCalledWith({ __mock: 'client' });
  });

  it('addTask dispatches locally and upserts to the cloud with user.id', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    render(
      <TasksProvider>
        <Probe />
      </TasksProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('0'));
    await userEvent.click(screen.getByText('add'));
    expect(screen.getByTestId('count').textContent).toBe('1');
    expect(screen.getByTestId('first-title').textContent).toBe('새 작업');
    await waitFor(() => expect(remote.upsertTask).toHaveBeenCalledTimes(1));
    const args = remote.upsertTask.mock.calls[0];
    expect(args[2]).toBe('u1');
    expect((args[1] as Task).title).toBe('새 작업');
  });

  it('toggleDone applies locally and upserts the updated task', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    remote.listTasks.mockResolvedValueOnce([makeTask({ id: 't1' })]);
    render(
      <TasksProvider>
        <Probe />
      </TasksProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('1'));
    await userEvent.click(screen.getByText('toggleDone'));
    expect(screen.getByTestId('first-done').textContent).toBe('true');
    await waitFor(() => expect(remote.upsertTask).toHaveBeenCalled());
    expect((remote.upsertTask.mock.calls[0][1] as Task).done).toBe(true);
  });

  it('deleteTask removes locally and calls remote deleteTask', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    remote.listTasks.mockResolvedValueOnce([makeTask({ id: 't1' })]);
    render(
      <TasksProvider>
        <Probe />
      </TasksProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('1'));
    await userEvent.click(screen.getByText('delete'));
    expect(screen.getByTestId('count').textContent).toBe('0');
    await waitFor(() => expect(remote.deleteTask).toHaveBeenCalledWith(
      { __mock: 'client' },
      't1',
    ));
  });

  it('addSub / toggleSub / deleteSub mutate locally and upsert the parent task', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    remote.listTasks.mockResolvedValueOnce([makeTask({ id: 't1' })]);
    render(
      <TasksProvider>
        <Probe />
      </TasksProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('1'));

    await userEvent.click(screen.getByText('addSub'));
    expect(screen.getByTestId('first-subs').textContent).toBe('2');
    await waitFor(() => expect(remote.upsertTask).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByText('toggleSub'));
    await waitFor(() => expect(remote.upsertTask).toHaveBeenCalledTimes(2));

    await userEvent.click(screen.getByText('deleteSub'));
    expect(screen.getByTestId('first-subs').textContent).toBe('1');
    await waitFor(() => expect(remote.upsertTask).toHaveBeenCalledTimes(3));
  });

  it('clears in-memory tasks when user becomes null (SIGNED_OUT contract)', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    remote.listTasks.mockResolvedValueOnce([makeTask({ id: 't1' })]);
    const { rerender } = render(
      <TasksProvider>
        <Probe />
      </TasksProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('1'));

    // Simulate SIGNED_OUT by flipping user to null and re-rendering.
    await act(async () => {
      auth.current = { user: null, client: { __mock: 'client' } };
      rerender(
        <TasksProvider>
          <Probe />
        </TasksProvider>,
      );
    });
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('0'));
  });

  it('rolls back an optimistic add when upsertTask rejects', async () => {
    auth.current = {
      user: { id: 'u1', email: 'a@b.com' },
      client: { __mock: 'client' },
    };
    remote.upsertTask.mockRejectedValueOnce(new Error('boom'));
    render(
      <TasksProvider>
        <Probe />
      </TasksProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('0'));
    await userEvent.click(screen.getByText('add'));
    // After the optimistic add + failed upsert + rollback settle, count is 0.
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('0'));
    expect(remote.upsertTask).toHaveBeenCalledTimes(1);
  });
});
