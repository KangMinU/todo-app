// T015 — Verifies src/lib/store/remote.ts wires the right PostgREST calls and
// maps DB rows ↔ domain Task. The Supabase client is mocked; we don't talk to
// the network.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Task } from '@/lib/types';

type Query = {
  select?: ReturnType<typeof vi.fn>;
  order?: ReturnType<typeof vi.fn>;
  upsert?: ReturnType<typeof vi.fn>;
  delete?: ReturnType<typeof vi.fn>;
  eq?: ReturnType<typeof vi.fn>;
  single?: ReturnType<typeof vi.fn>;
};

function makeClient(opts: {
  selectRows?: unknown;
  selectError?: unknown;
  singleRow?: unknown;
  singleError?: unknown;
}) {
  const q: Query = {};
  q.select = vi.fn().mockReturnValue(q);
  q.order = vi.fn().mockResolvedValue({
    data: opts.selectRows ?? [],
    error: opts.selectError ?? null,
  });
  q.upsert = vi.fn().mockResolvedValue({ data: null, error: null });
  q.delete = vi.fn().mockReturnValue(q);
  q.eq = vi.fn().mockResolvedValue({ data: null, error: null });
  q.single = vi.fn().mockResolvedValue({
    data: opts.singleRow ?? null,
    error: opts.singleError ?? null,
  });
  return {
    from: vi.fn(() => q),
    __q: q,
  };
}

const DB_ROW = {
  id: 'task-uuid-1',
  user_id: 'user-uuid-1',
  title: '문서 초안',
  due: '2026-05-15',
  priority: 'high',
  category: 'design',
  starred: false,
  done: false,
  notes: '메모',
  subs: [{ id: 's1', text: '리뷰', done: false }],
  created_at: '2026-05-15T00:00:00Z',
  updated_at: '2026-05-15T00:00:00Z',
};

describe('src/lib/store/remote.ts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listTasks() returns domain Tasks mapped from DB rows', async () => {
    const client = makeClient({ selectRows: [DB_ROW] });
    const { listTasks } = await import('@/lib/store/remote');
    const tasks = await listTasks(client as never);
    expect(client.from).toHaveBeenCalledWith('tasks');
    expect(client.__q.select).toHaveBeenCalledWith('*');
    expect(client.__q.order).toHaveBeenCalledWith('created_at', {
      ascending: false,
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toEqual({
      id: 'task-uuid-1',
      title: '문서 초안',
      due: '2026-05-15',
      priority: 'high',
      category: 'design',
      starred: false,
      done: false,
      notes: '메모',
      subs: [{ id: 's1', text: '리뷰', done: false }],
    });
  });

  it('listTasks() throws when supabase returns an error', async () => {
    const client = makeClient({ selectError: { message: 'boom' } });
    const { listTasks } = await import('@/lib/store/remote');
    await expect(listTasks(client as never)).rejects.toThrow(/boom/);
  });

  it('upsertTask() upserts with user_id injected from current session', async () => {
    const client = makeClient({});
    const { upsertTask } = await import('@/lib/store/remote');
    const task: Task = {
      id: 't1',
      title: 'new',
      due: '',
      priority: 'none',
      category: 'dev',
      starred: false,
      done: false,
      notes: '',
      subs: [],
    };
    await upsertTask(client as never, task, 'user-uuid-1');
    expect(client.from).toHaveBeenCalledWith('tasks');
    expect(client.__q.upsert).toHaveBeenCalledWith({
      id: 't1',
      user_id: 'user-uuid-1',
      title: 'new',
      due: '',
      priority: 'none',
      category: 'dev',
      starred: false,
      done: false,
      notes: '',
      subs: [],
    });
  });

  it('deleteTask() deletes by id only (RLS scopes to current user)', async () => {
    const client = makeClient({});
    const { deleteTask } = await import('@/lib/store/remote');
    await deleteTask(client as never, 't-to-delete');
    expect(client.from).toHaveBeenCalledWith('tasks');
    expect(client.__q.delete).toHaveBeenCalled();
    expect(client.__q.eq).toHaveBeenCalledWith('id', 't-to-delete');
  });

  it('getProfile() returns {theme, display_name} or null', async () => {
    const profileRow = { theme: 'dark', display_name: '민지' };
    const client = makeClient({ singleRow: profileRow });
    const { getProfile } = await import('@/lib/store/remote');
    const profile = await getProfile(client as never);
    expect(client.from).toHaveBeenCalledWith('profiles');
    expect(client.__q.select).toHaveBeenCalledWith('theme, display_name');
    expect(client.__q.single).toHaveBeenCalled();
    expect(profile).toEqual({ theme: 'dark', display_name: '민지' });
  });

  it('getProfile() returns null when the row is missing (PGRST116)', async () => {
    const client = makeClient({
      singleRow: null,
      singleError: { code: 'PGRST116' },
    });
    const { getProfile } = await import('@/lib/store/remote');
    const profile = await getProfile(client as never);
    expect(profile).toBeNull();
  });

  it('upsertProfile() upserts with onConflict user_id', async () => {
    const client = makeClient({});
    const { upsertProfile } = await import('@/lib/store/remote');
    await upsertProfile(
      client as never,
      { theme: 'dark' },
      'user-uuid-1',
    );
    expect(client.from).toHaveBeenCalledWith('profiles');
    expect(client.__q.upsert).toHaveBeenCalledWith(
      { user_id: 'user-uuid-1', theme: 'dark' },
      { onConflict: 'user_id' },
    );
  });
});
