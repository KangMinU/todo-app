# Phase 1 — Data Model: 사용자 인증 & 클라우드 동기화

본 문서는 본 기능이 도입하는 데이터 엔티티와 관계, 도메인 ↔ DB 매핑 규칙을 기술한다.
실제 DDL은 [contracts/supabase-schema.sql](./contracts/supabase-schema.sql), 행 정책은
[contracts/rls-policies.sql](./contracts/rls-policies.sql)에 있다.

---

## 엔티티 개요

```text
auth.users          (Supabase 관리, 우리는 참조만)
   │
   │ 1:N
   ▼
public.tasks        (할 일, 서브태스크 JSONB 임베드)
   
auth.users
   │
   │ 1:1
   ▼
public.profiles     (테마 등 사용자별 환경설정)
```

---

## Entity: `auth.users` (Supabase 관리)

Supabase Auth가 자동으로 관리하는 테이블. 직접 DDL을 작성하지 않는다.

| 컬럼 | 타입 | 비고 |
|------|------|------|
| `id` | uuid | PK. RLS의 `auth.uid()`가 이 값을 반환. |
| `email` | text | 이메일/비번 가입 시 입력, OAuth는 provider가 제공 |
| `encrypted_password` | text | 우리가 직접 읽지 않음 |
| `email_confirmed_at` | timestamptz | verify 비활성 정책에서는 가입 즉시 채워짐 |
| `created_at` | timestamptz | |
| `raw_user_meta_data` | jsonb | OAuth provider가 채운 표시 이름·아바타 URL 등 |

도메인 코드에서는 이 행을 직접 다루지 않고 `supabase.auth.getUser()` / 세션 객체를
경유한다.

---

## Entity: `public.tasks` (NEW)

본 기능의 핵심 테이블. 도메인 `Task` (1:1) + 임베드 `Subtask[]`.

| 컬럼 | 타입 | 제약 | 의미 / 도메인 매핑 |
|------|------|------|---------------------|
| `id` | uuid | PK, default `gen_random_uuid()` | Task.id (string으로 노출) |
| `user_id` | uuid | NOT NULL, FK→`auth.users.id` ON DELETE CASCADE | RLS의 격리 키 |
| `title` | text | NOT NULL, length 1..200 (체크) | Task.title |
| `due` | text | NOT NULL DEFAULT '' | Task.due. 빈 문자열은 "마감일 없음". 기존 도메인 규약 유지(YYYY-MM-DD 또는 빈 문자열). |
| `priority` | text | NOT NULL DEFAULT 'none', CHECK in ('high','med','low','none') | Task.priority |
| `category` | text | NOT NULL DEFAULT 'dev', CHECK in ('design','dev','meeting','plan','personal') | Task.category |
| `starred` | boolean | NOT NULL DEFAULT false | Task.starred |
| `done` | boolean | NOT NULL DEFAULT false | Task.done |
| `notes` | text | NOT NULL DEFAULT '' | Task.notes |
| `subs` | jsonb | NOT NULL DEFAULT '[]'::jsonb | Subtask[]. 형식: `[{id, text, done}]` |
| `created_at` | timestamptz | NOT NULL DEFAULT `now()` | 정보용 |
| `updated_at` | timestamptz | NOT NULL DEFAULT `now()` | last-write-wins 디버그용. 트리거로 자동 갱신. |

### `subs` JSONB 스키마

```json
[
  {"id": "s-abc123", "text": "초안 작성", "done": false},
  {"id": "s-def456", "text": "리뷰 요청", "done": true}
]
```

- 도메인 `Subtask` shape와 정확히 일치. 매퍼 변환 불필요.
- `id`는 클라이언트가 생성(`'s' + 짧은 랜덤`) — 기존 reducer와 호환.

### Validation Rules (FR 매핑)

- `title` 길이 1 이상: 빈 제목 차단. (`001-todo-app` FR-011 + 본 기능 회귀 TR-006)
- `priority`/`category`/`due` 값 형식 일치: 도메인 enum/형식과 일치.
- `subs` 항목 `text` 비어 있지 않음: 클라이언트 reducer가 보장(addSub 전 trim), DB는
  추가 강제하지 않음(데이터 손상 방지가 아닌 일관성 보장 — 비어 있어도 행 자체는 무결).

### Indexes

```sql
CREATE INDEX idx_tasks_user_id ON public.tasks (user_id);
CREATE INDEX idx_tasks_user_done ON public.tasks (user_id, done);
CREATE INDEX idx_tasks_user_due ON public.tasks (user_id, due) WHERE due <> '';
```

- 모든 쿼리는 `user_id` 필터를 동반(RLS로 강제됨) → 첫 인덱스로 충분.
- `user_id + done`은 "완료" 뷰 빠른 분리.
- `user_id + due`는 캘린더/오늘/예정 뷰의 날짜 정렬·필터.

### State Transitions

| from → to | 트리거 | 영향 |
|-----------|--------|------|
| (없음) → INSERT | reducer `add` 액션 + remote.upsertTask | `created_at = updated_at = now()` |
| 임의 컬럼 변경 | reducer `update/toggleDone/toggleStar/*Sub` + remote.upsertTask | `updated_at = now()` (트리거) |
| DELETE | reducer `delete` + remote.deleteTask | 행 사라짐. 캐스케이드 없음(서브태스크 임베드) |
| `auth.users` 삭제 | FK ON DELETE CASCADE | 사용자의 모든 task 삭제 |

---

## Entity: `public.profiles` (NEW)

사용자별 환경설정. 현재는 테마 한 가지지만 표시 이름·아바타 등을 같이 들기 위한 자리
이기도 함.

| 컬럼 | 타입 | 제약 | 의미 |
|------|------|------|------|
| `user_id` | uuid | PK, FK→`auth.users.id` ON DELETE CASCADE | 1:1 매핑. PK 겸 FK. |
| `theme` | text | NOT NULL DEFAULT 'light', CHECK in ('light','dark') | ThemePreference |
| `display_name` | text | NULL 허용 | OAuth provider가 제공한 이름 또는 사용자 입력. 향후 확장. |
| `created_at` | timestamptz | NOT NULL DEFAULT `now()` | |
| `updated_at` | timestamptz | NOT NULL DEFAULT `now()` | 트리거 자동 갱신 |

### Auto-Provision

신규 사용자가 가입하면 `auth.users` 행이 만들어진다. `public.profiles` 행을 같이
만드는 두 가지 방법:

1. **DB trigger** (`on auth.users insert` → `insert into profiles`): 서버 측 보장.
2. **클라이언트 upsert**: 첫 로그인 시 `upsertProfile({ theme: 'light' })` 호출.

**Decision**: **DB trigger** 채택. 근거:

- 클라이언트가 누락하면 `theme` 로드 실패 → 첫 로그인 UX 깜빡임.
- 트리거 1줄로 끝나고 RLS와 충돌하지 않음(트리거는 SECURITY DEFINER로 실행).

트리거 본체는 [contracts/supabase-schema.sql](./contracts/supabase-schema.sql)에 포함.

---

## 도메인 ↔ DB 매핑

### `Task` (도메인) ↔ `tasks` (DB)

도메인 [types.ts](../../src/lib/types.ts)의 `Task`는 `user_id`를 갖지 않는다 — 클라이언트
관점에서 "내 할 일"이라는 함의가 컨텍스트(인증된 세션)로 표현되기 때문이다. 매핑은
`src/lib/store/remote.ts`의 두 함수가 담당:

```ts
// DB row → 도메인 Task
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
    subs: row.subs as Subtask[],
  };
}

// 도메인 Task → DB row (insert/update payload)
//   user_id는 호출 시점의 세션에서 자동 주입 (remote.ts 내부)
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
    subs: task.subs,
  };
}
```

### `ThemePreference` (도메인) ↔ `profiles.theme` (DB)

도메인 타입 `Theme = 'light' | 'dark'` 그대로. 단일 컬럼 매핑이라 매퍼 함수 불필요.

---

## 격리 & 보안 모델 요약 (FR-014~016 + TR-007)

- 모든 SELECT/INSERT/UPDATE/DELETE는 RLS 정책으로 `auth.uid() = user_id` 강제.
- 클라이언트는 절대 `user_id`를 신뢰 입력으로 받지 않음 — `remote.ts`가 항상 현재
  세션의 `auth.uid()` 또는 동등한 헬퍼(서버: `supabase.auth.getUser()`, 클라이언트:
  `useUser()`)로 주입.
- 우회 검증: 사용자 A의 토큰으로 사용자 B의 `id`를 가진 UPDATE를 시도 → PostgREST가
  RLS로 `0 rows affected`. 같은 토큰으로 다른 user_id INSERT 시도 → RLS WITH CHECK
  거부. (TR-007 통합 테스트가 이를 검증한다.)

---

## 인덱스/쿼리 패턴 요약

| UI 위치 | 쿼리 (개념) | 인덱스 |
|---------|------------|--------|
| 메인 초기 로드 | `select * from tasks where user_id=$1` | `idx_tasks_user_id` |
| "완료" 뷰 | client-side `selectors.filterTasks` (메모리 필터) | — (전체 로드 후 필터) |
| 캘린더 월간 | client-side `groupTasks` (메모리 그룹) | — |
| 단건 갱신 | `update tasks set ... where id=$1 and user_id=$2` (RLS가 후자를 강제) | PK + RLS 정책 인덱스 |
| 삭제 | `delete from tasks where id=$1` | PK |
| 프로파일 로드 | `select theme from profiles where user_id=$1` | PK |

**참고**: 본 데모 규모에서는 사용자의 모든 할 일을 한 번에 로드해 클라이언트에서
필터·그룹·정렬한다(기존 selectors.ts 재사용). 사용자당 할 일 수가 수십~수백 단위라
서버 페이지네이션은 불필요. 추후 규모가 커지면 `user_id + due` 인덱스를 활용한 윈도우
쿼리로 전환 가능.

---

## 마이그레이션 적용 순서 (구현 단계 참조)

`/speckit-implement`에서 MCP `apply_migration`을 다음 순서로 호출:

1. `create_tasks_and_profiles` — [supabase-schema.sql](./contracts/supabase-schema.sql)
2. `enable_rls_and_policies` — [rls-policies.sql](./contracts/rls-policies.sql)

각 마이그레이션 후 `mcp__supabase__get_advisors(type='security')` 호출로 RLS 누락
경고가 없는지 확인.
