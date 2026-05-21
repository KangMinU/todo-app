'use client';

// Shared task state — cloud edition.
//
// When a user is signed in, tasks are hydrated from Supabase and every CRUD
// dispatch is mirrored to the server (optimistic update + rollback on error).
// When no user is present, tasks stay empty and CRUD calls are no-ops.
//
// On SIGNED_OUT the in-memory cache is cleared so the next signed-in user
// (US5 cache contract) never sees the previous user's tasks.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import type { CategoryId, Subtask, Task, ViewId } from '@/lib/types';
import { tasksReducer } from '@/lib/store/reducer';
import { TODAY_KEY } from '@/lib/store/dates';
import {
  listTasks,
  upsertTask,
  deleteTask as remoteDeleteTask,
} from '@/lib/store/remote';
import { loadTasks, saveTasks } from '@/lib/store/persistence';
import { SAMPLE_TASKS } from '@/lib/store/sample-data';
import { useAuth } from '@/context/AuthProvider';

interface TasksContextValue {
  tasks: Task[];
  addTask: (title: string, categoryHint: CategoryId | null, view: ViewId) => void;
  updateTask: (id: string, patch: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  toggleDone: (id: string) => void;
  toggleStar: (id: string) => void;
  addSub: (taskId: string, text: string) => void;
  toggleSub: (taskId: string, subId: string) => void;
  deleteSub: (taskId: string, subId: string) => void;
}

const TasksContext = createContext<TasksContextValue | null>(null);

// Task IDs must be valid UUIDs because the `tasks.id` column is `uuid`.
// Subtask IDs live inside the JSONB `subs` column so a short prefixed string
// works fine — keep the human-readable shape there.
const genTaskId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback (shouldn't fire in modern browsers, but keeps SSR happy).
  const r = () => Math.floor(Math.random() * 16).toString(16);
  const seg = (n: number) => Array.from({ length: n }, r).join('');
  return `${seg(8)}-${seg(4)}-4${seg(3)}-${['8', '9', 'a', 'b'][Math.floor(Math.random() * 4)]}${seg(3)}-${seg(12)}`;
};

const genSubId = () => 's' + Math.random().toString(36).slice(2, 8);

export function TasksProvider({ children }: { children: ReactNode }) {
  const { user, client } = useAuth();
  // Legacy mode = there is no real Supabase client (e.g., no AuthProvider in
  // scope, or a test that mocks useAuth without a client). Used by isolated
  // unit-test mounts of MainScreen/SideNav/etc. Production always has
  // AuthProvider wrapping this, so legacyMode is false in production.
  const legacyMode = !client;
  const [tasks, dispatch] = useReducer(
    tasksReducer,
    legacyMode ? SAMPLE_TASKS : [],
  );

  // Mirror current tasks into a ref so async persistence handlers can read
  // the post-dispatch snapshot without re-running the reducer themselves.
  const tasksRef = useRef<Task[]>([]);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  // Legacy localStorage path — kept ONLY for isolated test mounts.
  const legacyReady = useRef(false);
  useEffect(() => {
    if (!legacyMode) return;
    dispatch({ type: 'hydrate', tasks: loadTasks() });
  }, [legacyMode]);
  useEffect(() => {
    if (!legacyMode) return;
    if (!legacyReady.current) {
      legacyReady.current = true;
      return;
    }
    saveTasks(tasks);
  }, [legacyMode, tasks]);

  // Cloud path — hydrate from server whenever the signed-in user changes
  // (incl. SIGNED_OUT, which flips user → null and clears the in-memory cache).
  useEffect(() => {
    if (legacyMode) return;
    if (!user) {
      dispatch({ type: 'hydrate', tasks: [] });
      return;
    }
    let cancelled = false;
    listTasks(client)
      .then((loaded) => {
        if (!cancelled) dispatch({ type: 'hydrate', tasks: loaded });
      })
      .catch(() => {
        if (!cancelled) dispatch({ type: 'hydrate', tasks: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [legacyMode, user, client]);

  // Helpers — every mutation applies optimistically, then upserts/deletes on
  // the server. On error we restore the prior task (or list) to keep client
  // and server in sync.

  // canMutate gates the mutation helpers: legacy unit-test mounts dispatch
  // freely; cloud mode requires a signed-in user (otherwise CRUD is a no-op).
  const canMutate = legacyMode || !!user;

  const persist = useCallback(
    async (task: Task, prev: Task | null) => {
      if (legacyMode || !user) return; // legacy uses the saveTasks effect; no-op when unauth'd
      try {
        await upsertTask(client, task, user.id);
      } catch {
        if (prev) {
          dispatch({ type: 'update', id: task.id, patch: prev });
        } else {
          dispatch({ type: 'delete', id: task.id });
        }
      }
    },
    [legacyMode, user, client],
  );

  const addTask = useCallback(
    (title: string, categoryHint: CategoryId | null, view: ViewId) => {
      if (!canMutate) return;
      const trimmed = title.trim();
      if (!trimmed) return;
      const newTask: Task = {
        id: genTaskId(),
        title: trimmed,
        due: view === 'upcoming' ? '2026-05-18' : TODAY_KEY,
        priority: 'none',
        category: categoryHint ?? 'dev',
        starred: false,
        done: false,
        notes: '',
        subs: [],
      };
      dispatch({
        type: 'add',
        id: newTask.id,
        title: trimmed,
        categoryHint,
        view,
      });
      void persist(newTask, null);
    },
    [canMutate, persist],
  );

  const updateTask = useCallback(
    (id: string, patch: Partial<Task>) => {
      if (!canMutate) return;
      const prev = tasksRef.current.find((t) => t.id === id);
      if (!prev) return;
      const updated: Task = { ...prev, ...patch };
      dispatch({ type: 'update', id, patch });
      void persist(updated, prev);
    },
    [canMutate, persist],
  );

  const deleteTask = useCallback(
    (id: string) => {
      if (!canMutate) return;
      const prev = tasksRef.current.find((t) => t.id === id);
      if (!prev) return;
      dispatch({ type: 'delete', id });
      if (!legacyMode && user) {
        remoteDeleteTask(client, id).catch(() => {
          dispatch({ type: 'hydrate', tasks: [...tasksRef.current, prev] });
        });
      }
    },
    [canMutate, legacyMode, user, client],
  );

  const toggleDone = useCallback(
    (id: string) => {
      const prev = tasksRef.current.find((t) => t.id === id);
      if (!prev) return;
      updateTask(id, { done: !prev.done });
    },
    [updateTask],
  );

  const toggleStar = useCallback(
    (id: string) => {
      const prev = tasksRef.current.find((t) => t.id === id);
      if (!prev) return;
      updateTask(id, { starred: !prev.starred });
    },
    [updateTask],
  );

  const addSub = useCallback(
    (taskId: string, text: string) => {
      if (!canMutate) return;
      const trimmed = text.trim();
      if (!trimmed) return;
      const prev = tasksRef.current.find((t) => t.id === taskId);
      if (!prev) return;
      const newSub: Subtask = { id: genSubId(), text: trimmed, done: false };
      const nextSubs = [...prev.subs, newSub];
      dispatch({
        type: 'addSub',
        taskId,
        subId: newSub.id,
        text: trimmed,
      });
      void persist({ ...prev, subs: nextSubs }, prev);
    },
    [canMutate, persist],
  );

  const toggleSub = useCallback(
    (taskId: string, subId: string) => {
      if (!canMutate) return;
      const prev = tasksRef.current.find((t) => t.id === taskId);
      if (!prev) return;
      const nextSubs = prev.subs.map((s) =>
        s.id === subId ? { ...s, done: !s.done } : s,
      );
      dispatch({ type: 'toggleSub', taskId, subId });
      void persist({ ...prev, subs: nextSubs }, prev);
    },
    [canMutate, persist],
  );

  const deleteSub = useCallback(
    (taskId: string, subId: string) => {
      if (!canMutate) return;
      const prev = tasksRef.current.find((t) => t.id === taskId);
      if (!prev) return;
      const nextSubs = prev.subs.filter((s) => s.id !== subId);
      dispatch({ type: 'deleteSub', taskId, subId });
      void persist({ ...prev, subs: nextSubs }, prev);
    },
    [canMutate, persist],
  );

  const value: TasksContextValue = {
    tasks,
    addTask,
    updateTask,
    deleteTask,
    toggleDone,
    toggleStar,
    addSub,
    toggleSub,
    deleteSub,
  };

  return (
    <TasksContext.Provider value={value}>{children}</TasksContext.Provider>
  );
}

export function useTasks(): TasksContextValue {
  const ctx = useContext(TasksContext);
  if (!ctx) throw new Error('useTasks must be used within a TasksProvider');
  return ctx;
}
