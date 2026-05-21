# Contract: Client Data Access (`src/lib/store/remote.ts`)

기존 `persistence.ts`(localStorage)의 자리를 차지하는 Supabase 데이터 액세스 표면.
도메인 코드(reducer·selectors·providers)는 본 모듈의 5개 함수만 의존한다. Supabase
client API의 상세는 본 모듈 내부에 격리된다.

본 문서는 함수 시그니처 + 의미 + 오류 의미만 정의한다. 구현은 `/speckit-implement`
단계 책임.

---

## 모듈 export 표면

```ts
import type { Task, Theme } from '@/lib/types';

/** 로그인된 사용자의 모든 할 일을 가져온다. RLS가 격리를 보장. */
export async function listTasks(client: SupabaseClient): Promise<Task[]>;

/**
 * 할 일을 등록(insert) 또는 갱신(update)한다. id로 분기.
 * - id가 DB에 없으면 INSERT (user_id는 호출 측에서 채워야 함).
 * - id가 DB에 있으면 UPDATE.
 * 호출 측 책임: 도메인 Task에 id가 항상 채워져 있어야 함 (reducer가 보장).
 */
export async function upsertTask(
  client: SupabaseClient,
  task: Task,
  userId: string,
): Promise<void>;

/** 할 일을 삭제한다. */
export async function deleteTask(
  client: SupabaseClient,
  taskId: string,
): Promise<void>;

/** 사용자 프로파일(테마 등)을 가져온다. 없으면 null. */
export async function getProfile(
  client: SupabaseClient,
): Promise<{ theme: Theme; display_name: string | null } | null>;

/** 테마 설정을 upsert. */
export async function upsertProfile(
  client: SupabaseClient,
  patch: { theme?: Theme; display_name?: string | null },
  userId: string,
): Promise<void>;
```

---

## 의미 (Semantics)

### `listTasks`

- `select` 쿼리: `from('tasks').select('*').order('created_at', { ascending: false })`.
- RLS가 자동으로 `user_id = auth.uid()` 적용 — 우리는 `where user_id`를 명시하지 않음.
- 반환값은 `rowToTask` 매핑 결과의 배열.
- 빈 결과는 `[]` 반환. 오류는 throw.

### `upsertTask`

- `from('tasks').upsert(taskToRow(task, userId))`.
- RLS의 `with check`가 `user_id`를 검증 — 다른 user_id 주입은 거부됨.
- 낙관적 업데이트 패턴: 호출 측(TasksProvider)이 reducer로 메모리 상태를 먼저 갱신
  하고, 본 함수의 응답을 대기. 실패 시 호출 측이 reducer로 롤백(역방향 액션 또는
  마지막 listTasks 결과로 재hydrate).
- 반환값: `void`. 실패는 throw.

### `deleteTask`

- `from('tasks').delete().eq('id', taskId)`.
- RLS가 다른 사용자의 task 삭제를 0 rows로 만든다.
- 클라이언트는 0 rows affected를 성공으로 취급(이미 다른 클라이언트가 지웠을 수
  있음 — last-write-wins).

### `getProfile`

- `from('profiles').select('theme, display_name').single()`.
- 트리거가 가입 시 자동 생성하므로 정상 흐름에선 항상 행 존재. `null`은 오류
  시나리오(트리거 실패 등)의 안전 폴백.

### `upsertProfile`

- `from('profiles').upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' })`.
- 새 컬럼이 추가되어도 클라이언트는 `patch`에 든 값만 보낸다.

---

## 오류 의미

| 상황 | 본 모듈의 처리 | 호출 측 처리 |
|------|--------------|-------------|
| RLS 위반 | Supabase가 빈 결과/0 rows 또는 정책 오류 반환. 본 모듈이 그대로 throw. | TasksProvider가 catch → 사용자 알림 + 메모리 롤백 |
| 네트워크 실패 | fetch 예외 그대로 throw | TasksProvider가 catch → 알림 + 롤백 |
| 401 (세션 만료) | 그대로 throw | TasksProvider/공통 인터셉터가 `signOut()` + `/`로 강제 이동 (auth-flows.md F-05) |
| 데이터 형식 오류 (CHECK 위반) | Postgres 오류 throw | 일반 알림. 정상 흐름에선 도메인 검증이 우선 거름. |

---

## 호출자

| 호출자 | 사용 함수 | 시점 |
|--------|----------|------|
| `TasksProvider` (mount) | `listTasks` | 세션이 처음 인식될 때 / 로그인 직후 |
| `TasksProvider` (각 action dispatch 직후) | `upsertTask` / `deleteTask` | reducer 적용 후, 동기로 호출(awaited) |
| `ThemeProvider` (mount) | `getProfile` | 세션이 처음 인식될 때 |
| `ThemeProvider` (toggle) | `upsertProfile` | 사용자가 테마 토글할 때 |

---

## 테스트 (TR-007 일부)

`tests/unit/remote.test.ts`에서:

- Supabase client를 모킹(`@supabase/supabase-js` mock)해 listTasks/upsertTask 등의
  호출 인자를 검증.
- 별도 통합 테스트(또는 Playwright E2E의 보조)에서 실제 두 사용자 토큰으로 RLS 거부를
  관찰:
  - 사용자 A 클라이언트로 사용자 B의 task `id`를 알고 있어도 `select` 결과 0건.
  - 사용자 A 클라이언트로 `user_id: B.id`인 INSERT 시도 → throw.
  - `update`/`delete`는 0 rows.

---

## 변경 정책

- 새 컬럼을 도메인에 추가하면 매퍼 두 함수(`rowToTask`/`taskToRow`)도 같이 갱신.
- RLS 정책은 본 contract와 함께 변경. 정책 변경은 `rls-policies.sql`을 새 마이그
  레이션으로 추가하는 방식(기존 마이그레이션 수정 금지).
