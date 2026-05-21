-- =============================================================================
-- 002-auth-cloud-sync :: supabase-schema.sql
-- =============================================================================
-- 본 마이그레이션은 demodev Tasks의 클라우드 저장 계층을 만든다.
-- 의도된 적용 방법: /speckit-implement 단계에서 MCP apply_migration 호출
--   name : create_tasks_and_profiles
--   query: 본 파일 내용 그대로
--
-- 적용 후 별도 마이그레이션 rls-policies.sql 적용 필요 (RLS 활성 + 정책).
-- =============================================================================

-- 1) updated_at 자동 갱신 트리거 함수
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 2) tasks 테이블
create table if not exists public.tasks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  title         text not null check (length(title) between 1 and 200),
  due           text not null default ''
                check (due = '' or due ~ '^\d{4}-\d{2}-\d{2}$'),
  priority      text not null default 'none'
                check (priority in ('high','med','low','none')),
  category      text not null default 'dev'
                check (category in ('design','dev','meeting','plan','personal')),
  starred       boolean not null default false,
  done          boolean not null default false,
  notes         text not null default '',
  subs          jsonb not null default '[]'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_tasks_user_id
  on public.tasks (user_id);

create index if not exists idx_tasks_user_done
  on public.tasks (user_id, done);

create index if not exists idx_tasks_user_due
  on public.tasks (user_id, due)
  where due <> '';

drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- 3) profiles 테이블 (사용자별 환경설정 1:1)
create table if not exists public.profiles (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  theme          text not null default 'light' check (theme in ('light','dark')),
  display_name   text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- 4) 신규 사용자 가입 시 profiles 행 자동 생성
--    raw_user_meta_data.full_name이 OAuth에서 채워졌다면 display_name으로 옮긴다.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =============================================================================
-- 적용 검증 (수동/MCP)
--   mcp__supabase__list_tables                 → tasks, profiles 존재 확인
--   mcp__supabase__get_advisors type=security  → RLS 누락 경고를 다음 마이그레이션
--                                                (rls-policies.sql) 적용 후 해소
-- =============================================================================
