# Implementation Plan: 사용자 인증 & 클라우드 동기화 (auth-cloud-sync)

**Branch**: `002-auth-cloud-sync` | **Date**: 2026-05-21 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/002-auth-cloud-sync/spec.md`

## Summary

데모용 단일 사용자 Todo 앱(001-todo-app)에 **실제 인증**과 **사용자별 클라우드 저장**을
얹는다. 인증 신원·세션 관리·접근 제어를 도입하고, `localStorage` 영속화를 사용자별로
격리된 Postgres 행 저장으로 교체한다. 기존 task store의 공개 API와 화면 동작은
보존하고, 영속화 백엔드만 교체된다.

핵심 기술 접근:

1. **백엔드는 Supabase BaaS** — Postgres + Auth + RLS를 묶어 쓴다. 자체 백엔드 코드는
   추가하지 않는다(Next.js App Router 단일 프로젝트 유지).
2. **세션은 쿠키 기반** — `@supabase/ssr`의 `createServerClient`/`createBrowserClient`/
   middleware 패턴으로 SSR과 클라이언트가 같은 세션을 본다. 보호 화면 진입 시 미들웨어가
   세션을 검증·갱신하므로 보호된 콘텐츠 플래시(spec FR-012)가 발생하지 않는다.
3. **데이터 격리는 RLS로** — 클라이언트가 어떤 우회를 시도해도 Postgres 행 정책이
   `auth.uid() = user_id` 조건으로 거부한다(spec TR-007). 클라이언트 측 필터링만으로는
   격리를 보장하지 않는다.
4. **할 일은 단일 테이블 + 서브태스크 JSONB** — 기존 `Task.subs: Subtask[]` 형태와
   동일한 JSONB 컬럼으로 저장해 기존 reducer/selectors를 그대로 재사용한다.
5. **MCP로 스키마·정책 적용** — `mcp__supabase__apply_migration`으로 테이블·인덱스·RLS
   정책을 적용한다(local CLI 없이도 적용 가능). 마이그레이션 DDL은 `contracts/`에
   체크인한다.
6. **테스트는 3층 구조** — 순수 로직은 기존 Vitest 유닛(변경 최소), 컴포넌트 동작은
   RTL, 인증/접근제어/멀티 사용자 격리/로그아웃 후 캐시 비움은 Playwright E2E. spec의
   TR-001~005가 각 E2E 테스트에 1:1 대응한다.

## Technical Context

**Language/Version**: TypeScript 5.x (strict, 기존 유지), Node.js 20+

**Primary Dependencies** (existing kept):

- Next.js 15 (App Router) · React 18 · Vitest · @testing-library/{react, jest-dom,
  user-event} · jsdom

**Primary Dependencies** (new):

- `@supabase/ssr` — 쿠키 기반 SSR 세션 (`createServerClient` /
  `createBrowserClient` / middleware helper)
- `@supabase/supabase-js` — DB(PostgREST) 액세스 (서버·클라이언트 양쪽에서 사용)
- `@playwright/test` — E2E (멀티 컨텍스트·실제 라우팅·OAuth 모킹)

**Storage**: Supabase Postgres (managed). 테이블: `tasks`(주), `profiles`(테마 설정).
서브태스크는 `tasks.subs` JSONB 컬럼에 임베드. RLS는 모든 테이블에 활성.

**Testing**: Vitest + RTL(유닛/컴포넌트), Playwright(E2E). 외부 의존(Supabase 호출, OAuth
provider 리다이렉트)은 E2E에서 모킹 또는 테스트용 Supabase 프로젝트로 검증.

**Target Platform**: 최신 데스크톱 브라우저 (기존 제약 유지).

**Project Type**: Web application — Next.js App Router 단일 프로젝트. 백엔드는 BaaS
(자체 서버 코드 없음). spec의 `Backend` 항목은 Supabase가 담당한다.

**Performance Goals**:

- 인증 콜백 처리(OAuth 리다이렉트 ↔ 메인 진입): 외부 응답 시간 제외 5초 이내 (SC-007)
- 보호 경로 진입 시 미들웨어 세션 확인은 비차단적(쿠키 검사 + 필요시 토큰 갱신)이며,
  사용자가 체감할 만한 추가 지연을 만들지 않는다.
- 할 일 CRUD는 낙관적 업데이트로 즉시 반영(서버 응답 전 UI에 변경 반영), 실패 시 롤백.
  사용자 체감 지연은 기존 localStorage 수준에 가깝게 유지한다.

**Constraints**:

- 데모 클럭 2026-05-15 고정 유지 (001-todo-app FR-004)
- 보호된 콘텐츠 플래시 금지 (FR-012) — 미들웨어 레벨에서 차단
- last-write-wins 충돌 정책 (FR-018) — 별도 동기화 큐 없음, 단일 UPDATE의 자연스러운
  결과
- 이메일 확인(verify) 비활성 — 가입 즉시 로그인 (Assumption)
- 비밀번호 정책: 최소 8자 (FR-004)
- 첫 가입자 시드 비활성 (FR-019) — 빈 상태로 시작

**Scale/Scope**: 단일 데모 프로젝트 규모. 사용자 ~10~수십 명, 사용자당 할 일 ~수십 건.
대규모 트래픽·샤딩 등은 범위 밖.

## Constitution Check

*GATE: Phase 0 연구 전 통과 필수. Phase 1 설계 후 재확인.*

| 원칙 | 게이트 | 초기 평가 |
|------|--------|----------|
| I. Test-First (NON-NEGOTIABLE) | 모든 새 코드 경로에 구현 전 실패 테스트 | **PASS** — `/speckit-tasks` 단계에서 각 코드 작업에 선행 테스트 작업을 둔다. Auth UI는 RTL, 세션 미들웨어는 미들웨어 단위/통합 테스트, E2E 5종(TR-001~005)은 spec과 1:1 대응. Red→Green→Refactor 강제(TR-008). |
| II. Design Fidelity | 디자인 토큰·시각 출력 그대로, 프로토타입 하네스 배제 | **PASS** — 새 회원가입 폼은 기존 `LoginScreen`의 `login__` 클래스·필드 레이아웃·`Check`·`GoogleIcon` 프리미티브를 재사용. 새 디자인 토큰·새 CSS 프레임워크·새 색 도입 없음. 인라인 오류 메시지는 `--color-danger` 토큰 또는 기존 색상 변수만 사용. |
| III. Simplicity & YAGNI | 백엔드 없음, 추가 추상화 없음 | **VIOLATION (정당화 필요)** — 본 기능이 의도적으로 외부 BaaS(Supabase)를 도입한다. spec이 명시적으로 이 가정(`No backend. Persistence is localStorage only`)을 뒤집는다. 대안 평가는 Complexity Tracking 참조. 구조적으로는 Supabase 외 추가 추상화 레이어(레포지토리 패턴·도메인 서비스 클래스 등)를 두지 않고, store는 기존 reducer를 유지한 채 `persistence.ts` 자리에 `remote.ts`만 갈아 끼운다 — 즉 추가 복잡도는 BaaS 자체로 제한한다. |
| IV. Component Modularity | 화면/공유 컴포넌트 분리, store는 단일 타입드 API | **PASS** — Supabase 클라이언트는 `src/lib/supabase/{client,server,middleware}.ts`로 격리. 인증 컴포넌트는 `src/components/auth/`. AuthProvider는 별도 컨텍스트(`src/context/AuthProvider.tsx`)로 TasksProvider와 분리. 기존 `tasksReducer`는 그대로 — 백엔드 호출은 TasksProvider 안에 가둔다. |
| V. Accessibility | 시맨틱·aria·키보드·포커스 | **PASS** — 회원가입/로그인 폼은 기존 `<label>·<input>·<button>` 패턴 그대로. 인라인 오류는 `role="alert"` + `aria-live="polite"`로 노출. 로그아웃 버튼은 `<button aria-label="로그아웃">`. 로딩 상태는 `aria-busy`로 표기해 키보드/스크린리더가 인지 가능. |

**Post-Design 재확인 (Phase 1 후)**: research.md·data-model.md·contracts/ 작성 후 재평가
— Principle III 외에는 어떤 추가 위반도 발생하지 않았다. 설계는 기존 컴포넌트 모듈
경계를 강화하고(Supabase 격리 디렉터리), 기존 reducer/selectors의 순수성을 보존하며,
RLS로 서버 측 격리를 구조적으로 강제한다. **결과: 단일 정당화된 위반(Principle III)
외에 PASS.**

## Project Structure

### Documentation (this feature)

```text
specs/002-auth-cloud-sync/
├── plan.md                         # 이 파일 (/speckit-plan)
├── spec.md                         # 기능 명세 (/speckit-specify)
├── research.md                     # Phase 0 출력 (/speckit-plan)
├── data-model.md                   # Phase 1 출력 (/speckit-plan)
├── quickstart.md                   # Phase 1 출력 (/speckit-plan)
├── contracts/                      # Phase 1 출력 (/speckit-plan)
│   ├── supabase-schema.sql         # 테이블·인덱스 DDL (MCP가 적용)
│   ├── rls-policies.sql            # RLS 정책 DDL (MCP가 적용)
│   ├── auth-flows.md               # 가입/로그인/OAuth/로그아웃 흐름 계약
│   ├── data-access.md              # 클라이언트 측 Supabase 액세스 표면 계약
│   └── ui-routes.md                # 라우트 + 가드 + 리다이렉트 계약
├── checklists/
│   └── requirements.md             # 명세 품질 체크리스트
└── tasks.md                        # Phase 2 출력 (/speckit-tasks — plan은 안 만듦)
```

### Source Code (repository root)

```text
src/
├── app/
│   ├── layout.tsx                  # MODIFIED — AuthProvider 추가, 기존 ThemeProvider+
│   │                               #            TasksProvider는 그대로 (안에서 세션 인지)
│   ├── page.tsx                    # MODIFIED — 로그인된 사용자는 /main으로 redirect
│   │                               #            (서버 컴포넌트로 전환 또는 server-side check)
│   ├── auth/
│   │   ├── callback/route.ts       # NEW — OAuth 콜백 핸들러 (Supabase 표준 route handler)
│   │   └── signup/page.tsx         # NEW — 회원가입 화면 (시각: LoginScreen 변형)
│   ├── main/page.tsx               # MODIFIED — 비로그인 시 미들웨어가 /로 리다이렉트
│   ├── calendar/page.tsx           # MODIFIED — 동상
│   └── stats/page.tsx              # MODIFIED — 동상
│
├── middleware.ts                   # NEW — Supabase ssr middleware: 세션 갱신·보호
│                                   #       경로 가드 ·"의도 경로 보존"의 redirectTo 파라미터
│
├── lib/
│   ├── supabase/
│   │   ├── client.ts               # NEW — createBrowserClient (브라우저 전용)
│   │   ├── server.ts               # NEW — createServerClient + Next.js cookies() 헬퍼
│   │   ├── middleware.ts           # NEW — middleware에서 쓸 createServerClient + 응답 쿠키
│   │   └── database.types.ts       # NEW — MCP generate_typescript_types로 생성된 DB 타입
│   ├── store/
│   │   ├── dates.ts                # KEEP — 변경 없음
│   │   ├── selectors.ts            # KEEP — 변경 없음 (순수 로직)
│   │   ├── reducer.ts              # KEEP — 순수 로직 유지. add 액션의 ID 생성 규약은
│   │   │                           #         remote.ts와 일치 (uuid 또는 string id)
│   │   ├── sample-data.ts          # KEEP — 시각 미리보기·로그인 화면 hero용으로만 사용
│   │   ├── persistence.ts          # DEPRECATED for tasks — 더 이상 호출되지 않음.
│   │   │                           #         테마 로컬 캐시(FR-020)에 한해 부분 유지 가능.
│   │   └── remote.ts               # NEW — Supabase 액세스: listTasks/upsertTask/deleteTask/
│   │                               #        listProfile/upsertProfile. 모두 user_id 자동 주입.
│   ├── types.ts                    # MODIFIED — Task에 user_id는 도메인 타입에 두지 않음;
│   │                               #            DB row 타입과 도메인 Task 사이에 매퍼 함수 둠
│   └── stats-data.ts               # KEEP — FR-022에 따라 고정 합성값 그대로
│
├── context/
│   ├── AuthProvider.tsx            # NEW — useUser(), useSession(), signIn/Up/Out 헬퍼.
│   │                               #       supabase.auth.onAuthStateChange 구독.
│   ├── TasksProvider.tsx           # MODIFIED — 세션이 있을 때만 remote.ts로 hydrate;
│   │                               #            CRUD는 reducer 즉시 반영 + remote에 영속
│   │                               #            (낙관적 업데이트, 실패 시 reducer rollback)
│   └── ThemeProvider.tsx           # MODIFIED — 세션이 있으면 user profile에 영속·로드,
│                                   #            없으면 기존 anti-FOUC 로컬 캐시만 사용
│
├── components/
│   ├── auth/
│   │   ├── LoginForm.tsx           # NEW — 이메일/비밀번호 + Google 버튼 + 오류 표시
│   │   ├── SignupForm.tsx          # NEW — 이메일/비밀번호(8자+) + 가입
│   │   └── LogoutButton.tsx        # NEW — SideNav footer에 들어감
│   ├── login/
│   │   └── LoginScreen.tsx         # MODIFIED — 폼 동작을 LoginForm으로 위임
│   │                               #            (시각 레이아웃은 유지)
│   ├── shared/
│   │   └── SideNav.tsx             # MODIFIED — footer에 LogoutButton 추가
│   ├── main/                       # KEEP
│   ├── calendar/                   # KEEP
│   └── stats/                      # KEEP
│
└── styles/                         # KEEP — 토큰·todo.css 그대로
    ├── colors_and_type.css
    └── todo.css

tests/
├── unit/                           # KEEP — 기존 dates/selectors/reducer/persistence 유지
│   ├── ... (기존 4개)
│   └── remote.test.ts              # NEW — Supabase client 모킹, listTasks/upsertTask 등
├── components/                     # KEEP + 신규
│   ├── ... (기존)
│   ├── AuthProvider.test.tsx       # NEW — onAuthStateChange 구독·signIn 동작
│   ├── LoginForm.test.tsx          # NEW — 입력 검증·오류 표시·성공 라우팅
│   ├── SignupForm.test.tsx         # NEW — 비밀번호 정책·중복 이메일 오류
│   └── LogoutButton.test.tsx       # NEW — 클릭→signOut→ /로 redirect
└── e2e/                            # NEW — Playwright (별도 디렉터리·러너)
    ├── playwright.config.ts
    ├── helpers/
    │   ├── auth.ts                 # signUp/signIn 헬퍼 (테스트 격리용 임시 이메일 생성)
    │   └── supabase-fixtures.ts    # 테스트 종료 시 사용자 데이터 정리
    ├── 01-signup-login-logout.spec.ts   # TR-001
    ├── 02-data-isolation.spec.ts        # TR-002 (두 browser context)
    ├── 03-access-control.spec.ts        # TR-003
    ├── 04-oauth-google.spec.ts          # TR-004 (OAuth 응답 모킹)
    ├── 05-logout-clears-cache.spec.ts   # TR-005
    └── 06-todo-crud-regression.spec.ts  # TR-006 (인증된 단일 사용자 컨텍스트에서
                                         #         001-todo-app US1/US2/US6 핵심 흐름)

# 환경 설정
.env.local                          # KEEP — NEXT_PUBLIC_SUPABASE_URL / ANON_KEY (이미 존재)
.env.test                           # NEW — 테스트용 Supabase URL/KEY (선택)
package.json                        # MODIFIED — 신규 deps + e2e 스크립트
playwright.config.ts                # NEW (또는 tests/e2e/ 내부)
```

**Structure Decision**: 단일 Next.js 프로젝트 유지. App Router는 그대로 두고, 세션 가드는
미들웨어로, 데이터 격리는 RLS로 처리한다. 도메인 로직(reducer·selectors)은 **변경
없이** 유지하고, 영속화 모듈만 `persistence.ts`(local)에서 `remote.ts`(Supabase)로
교체한다 — 이로써 Principle IV(컴포넌트 모듈성)와 기존 유닛 테스트의 재사용성을 모두
보존한다. 새 디렉터리는 `src/lib/supabase/`, `src/context/AuthProvider`, `src/components/
auth/`, `tests/e2e/`의 4곳뿐이다.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|--------------------------------------|
| Principle III ("No backend") 위반 — 외부 BaaS(Supabase) 도입 | spec FR-014~018 (사용자별 격리·다중 기기 동기화·last-write-wins) 및 FR-009~013 (서버 검증된 세션·접근 제어)가 클라이언트 단독 영속화로는 원천적으로 충족 불가능. spec이 명시적으로 단일 사용자/no-backend 가정을 뒤집는다고 선언함. | **(A) 클라이언트 P2P 동기화** — 사용자별 격리·진짜 인증 신원이 불가능. **(B) 사용자별 localStorage 네임스페이스** — 같은 브라우저 안에서만 멀티 사용자 시뮬레이션이 가능하고, 다른 기기에서 같은 계정 접근 불가 → spec 목표 "친구에게 링크 보내서 각자 관리" 미충족. **(C) 자체 백엔드 구축** — 인증·DB·세션 쿠키·RLS를 모두 직접 구현 → 본 데모 규모에서 추가 복잡도가 BaaS 대비 훨씬 큼. Supabase BaaS는 Auth/Postgres/RLS/SSR helper를 묶어 제공해 최소 코드로 spec을 충족한다. |

**Recommended follow-up**: 본 plan을 채택하면 `/speckit-constitution`을 호출해 Principle
III를 MINOR 개정(v1.0.0 → v1.1.0)하기를 권장한다. 개정 문구 제안: *"단일 사용자 가정이
적용되지 않는 명시적 기능(사용자 인증·클라우드 동기화 등)에서는 외부 BaaS 사용을
허용한다. 단, BaaS 외 추가 추상화 계층은 도입하지 않는다."*

## Phase 0 — Outline

→ [research.md](./research.md) 참조. 결정된 항목:

1. **@supabase/ssr 쿠키 세션 패턴** — Next.js App Router 공식 권장 패턴 채택.
2. **테이블 모델: `tasks` 단일 + `subs` JSONB** vs **`subtasks` 별도 테이블** — 단일
   테이블 + JSONB 채택. 근거 research.md.
3. **테마 영속화: `profiles` 테이블** — `auth.users`를 외래키로 1:1.
4. **OAuth provider: Google** — `signInWithOAuth({ provider: 'google' })`.
5. **이메일 확인(verify) 비활성** — Supabase Auth 설정에서 confirm email 끔(데모
   편의), Assumption 명시.
6. **충돌 정책: last-write-wins** — 별도 동기화 큐 없이 단일 UPDATE가 자연스럽게
   달성. updated_at는 정보용으로 둠.
7. **E2E 러너: Playwright** — 멀티 컨텍스트(두 사용자 격리 검증)와 OAuth 응답 모킹이
   필요하므로 Vitest 단독 불가.
8. **데이터 정리 전략 (테스트)** — 각 E2E 테스트 종료 시 service role key로 생성된
   테스트 사용자 행 삭제, 또는 PR별 임시 Supabase 브랜치(Supabase Branches)를 사용.

## Phase 1 — Design & Contracts

→ [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Entities**: `auth.users`(Supabase 관리), `tasks`, `profiles`. `subtasks`는 `tasks.subs`
JSONB에 임베드.

**Contracts**:

- [contracts/supabase-schema.sql](./contracts/supabase-schema.sql) — `tasks`·`profiles`
  DDL + 인덱스
- [contracts/rls-policies.sql](./contracts/rls-policies.sql) — `auth.uid() = user_id`
  기반 SELECT/INSERT/UPDATE/DELETE 정책 4세트 × 2 테이블 = 8개 정책
- [contracts/auth-flows.md](./contracts/auth-flows.md) — 이메일/비밀번호 가입/로그인,
  Google OAuth 콜백 흐름, 로그아웃, 세션 만료 처리
- [contracts/data-access.md](./contracts/data-access.md) — `remote.ts`의 5개 공개 함수
  서명과 의미 (listTasks, upsertTask, deleteTask, getProfile, upsertProfile)
- [contracts/ui-routes.md](./contracts/ui-routes.md) — `/`·`/auth/signup`·`/auth/callback`·
  `/main`·`/calendar`·`/stats` 라우트의 인증 요구·리다이렉트 규칙

**Constitution Check (post-design)**: Phase 1 산출물 작성 후 재평가 — Principle III
위반은 Complexity Tracking에 등재된 그대로 유지(설계로 해소되지 않는 본질적 결정). 그
외 원칙은 모두 PASS, 새 위반 없음.

## 다음 단계

`/speckit-tasks`를 호출해 Phase 2 작업 분해를 생성한다. 작업 순서 가이드(테스트
우선·러닝 그린 유지):

1. **Schema·Policy 적용** — MCP `apply_migration`으로 `supabase-schema.sql` +
   `rls-policies.sql` 적용 (clean DB 위에서 한 번에).
2. **DB 타입 생성** — `mcp__supabase__generate_typescript_types`로 `database.types.ts`
   생성, 커밋.
3. **Supabase 클라이언트 3종** — `client.ts`/`server.ts`/middleware helper. 작은
   단위 테스트로 cookie 헬퍼 동작 확인.
4. **`remote.ts` + 테스트** — Red-Green: list/upsert/delete가 RLS 위반 시 거부되는지
   통합 테스트(TR-007 일부).
5. **AuthProvider + 테스트** — onAuthStateChange 구독·signIn/Up/Out.
6. **LoginForm·SignupForm·LogoutButton + RTL 테스트** — 시각 출력은 기존 LoginScreen
   변형.
7. **middleware.ts + 통합 테스트** — 보호 경로 가드·로그인된 사용자의 `/` 우회·의도
   경로 보존.
8. **TasksProvider 리팩터** — `persistence.ts` 호출 제거, `remote.ts` 결과로 hydrate,
   낙관적 업데이트 + 실패 롤백.
9. **ThemeProvider 리팩터** — `profiles` upsert/load.
10. **Playwright 셋업 + E2E 6종** — TR-001~006 1:1 매핑.
11. **기존 유닛/컴포넌트 테스트 회귀** — 모두 통과 확인 (TR-006 회귀의 단위 수준 짝).
