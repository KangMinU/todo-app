// Cloud persistence — replaces persistence.ts for tasks. Each function takes
// a Supabase client (browser or server) and lets RLS scope rows to the current
// session. user_id is never accepted from caller input: write functions take
// it as a separate argument that callers must source from useAuth()/getUser().

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  CategoryId,
  PriorityId,
  Subtask,
  Task,
  Theme,
} from '@/lib/types';
import type { Database } from '@/lib/supabase/database.types';

type TaskRow = Database['public']['Tables']['tasks']['Row'];
type TaskInsert = Database['public']['Tables']['tasks']['Insert'];
type DBClient = SupabaseClient<Database>;

function rowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    due: row.due,
    priority: row.priority as PriorityId,
    category: row.category as CategoryId,
    starred: row.starred,
    done: row.done,
    notes: row.notes,
    subs: (row.subs as unknown as Subtask[]) ?? [],
  };
}

function taskToRow(task: Task, userId: string): TaskInsert {
  return {
    id: task.id,
    user_id: userId,
    title: task.title,
    due: task.due,
    priority: task.priority,
    category: task.category,
    starred: task.starred,
    done: task.done,
    notes: task.notes,
    subs: task.subs as never,
  };
}

export async function listTasks(client: DBClient): Promise<Task[]> {
  const { data, error } = await client
    .from('tasks')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message ?? 'listTasks failed');
  return (data ?? []).map(rowToTask);
}

export async function upsertTask(
  client: DBClient,
  task: Task,
  userId: string,
): Promise<void> {
  const { error } = await client.from('tasks').upsert(taskToRow(task, userId));
  if (error) throw new Error(error.message ?? 'upsertTask failed');
}

export async function deleteTask(
  client: DBClient,
  taskId: string,
): Promise<void> {
  const { error } = await client.from('tasks').delete().eq('id', taskId);
  if (error) throw new Error(error.message ?? 'deleteTask failed');
}

export interface ProfileSnapshot {
  theme: Theme;
  display_name: string | null;
}

export async function getProfile(
  client: DBClient,
): Promise<ProfileSnapshot | null> {
  const { data, error } = await client
    .from('profiles')
    .select('theme, display_name')
    .single();
  if (error) {
    // PGRST116 = "No rows returned" from single(); treat as missing profile.
    if ((error as { code?: string }).code === 'PGRST116') return null;
    throw new Error(error.message ?? 'getProfile failed');
  }
  if (!data) return null;
  return {
    theme: (data.theme === 'dark' ? 'dark' : 'light') as Theme,
    display_name: data.display_name,
  };
}

export async function upsertProfile(
  client: DBClient,
  patch: { theme?: Theme; display_name?: string | null },
  userId: string,
): Promise<void> {
  const { error } = await client
    .from('profiles')
    .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' });
  if (error) throw new Error(error.message ?? 'upsertProfile failed');
}
