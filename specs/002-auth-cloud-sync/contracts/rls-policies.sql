-- =============================================================================
-- 002-auth-cloud-sync :: rls-policies.sql
-- =============================================================================
-- 본 마이그레이션은 tasks/profiles 두 테이블에 RLS를 활성화하고, 사용자별
-- 데이터 격리(spec FR-014~016, TR-007)를 강제하는 정책을 만든다.
--
-- 적용 방법: MCP apply_migration
--   name : enable_rls_and_policies
--   query: 본 파일 내용 그대로
--
-- 적용 전제: create_tasks_and_profiles 마이그레이션이 먼저 적용되어 있을 것.
-- =============================================================================

-- 1) RLS 활성화 (테이블별)
alter table public.tasks    enable row level security;
alter table public.profiles enable row level security;

-- 2) tasks 정책 4세트 (SELECT / INSERT / UPDATE / DELETE)
--    모두 auth.uid() = user_id 만족 시 허용.

drop policy if exists tasks_select_own on public.tasks;
create policy tasks_select_own
  on public.tasks
  for select
  using (auth.uid() = user_id);

drop policy if exists tasks_insert_own on public.tasks;
create policy tasks_insert_own
  on public.tasks
  for insert
  with check (auth.uid() = user_id);

drop policy if exists tasks_update_own on public.tasks;
create policy tasks_update_own
  on public.tasks
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists tasks_delete_own on public.tasks;
create policy tasks_delete_own
  on public.tasks
  for delete
  using (auth.uid() = user_id);

-- 3) profiles 정책 4세트
--    INSERT 정책은 handle_new_user 트리거(security definer)와 공존.

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles
  for select
  using (auth.uid() = user_id);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own
  on public.profiles
  for insert
  with check (auth.uid() = user_id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists profiles_delete_own on public.profiles;
create policy profiles_delete_own
  on public.profiles
  for delete
  using (auth.uid() = user_id);

-- =============================================================================
-- 검증 (수동/MCP)
--   mcp__supabase__get_advisors type=security
--     → "RLS Disabled in Public" / "Policy Missing" 경고 없어야 함
--
-- 행동 검증 (통합 테스트 TR-007에서 자동화):
--   사용자 A 토큰으로 select from tasks where user_id = B.id  → 0 rows
--   사용자 A 토큰으로 update tasks set ... where id = B.task_id → 0 rows affected
--   사용자 A 토큰으로 insert into tasks (user_id=B.id, ...)  → RLS WITH CHECK 위반
-- =============================================================================
