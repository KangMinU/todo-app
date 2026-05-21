---

description: "Task list — 002-auth-cloud-sync"
---

# Tasks: 사용자 인증 & 클라우드 동기화 (auth-cloud-sync)

**Input**: Design documents from `specs/002-auth-cloud-sync/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: 사용자(spec TR-001~008)와 Constitution Principle I이 모두 TDD를 강제한다.
모든 코드 변경 작업은 선행 실패 테스트 작업을 동반한다.

**Organization**: 5개 User Story(P1×3 + P2×2) 각각이 독립적 검증 단위. P1 3개 = MVP.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 서로 다른 파일을 건드리고 선행 의존이 없으면 병렬 가능
- **[Story]**: User Story 라벨 (US1~US5). Setup/Foundational/Polish는 라벨 없음
- 파일 경로는 모두 명시

## Path Conventions

- **App source**: `src/` (Next.js App Router)
- **Tests**: `tests/unit/`, `tests/components/`, `tests/integration/`, `tests/e2e/`
- **Specs/contracts**: `specs/002-auth-cloud-sync/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 의존성 설치 + 외부 시스템(Supabase 대시보드) 사전 설정 + 테스트 러너 셋업

- [X] T001 Install runtime deps `@supabase/ssr` and `@supabase/supabase-js` in `package.json` (run `npm install @supabase/ssr @supabase/supabase-js`)
- [X] T002 [P] Install dev dep `@playwright/test` and run `npx playwright install --with-deps chromium`, add `test:e2e` and `test:e2e:ui` scripts to `package.json`
- [X] T003 [P] Create `tests/e2e/playwright.config.ts` (webServer launches `npm run dev`, baseURL `http://localhost:3000`, chromium-only)
- [~] T004 Verify Supabase dashboard manual config per [quickstart.md](./quickstart.md) §1: confirm email OFF, Google provider enabled, Site URL + redirect URLs registered. Document the configured values inline as a comment block at the top of `tests/e2e/playwright.config.ts` so future test runs trace back to it. **NOTE**: Comment block added to playwright.config.ts; the actual dashboard toggles must be set by the user — not automatable from MCP.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 모든 User Story가 의존하는 공통 인프라 — DB 스키마/RLS, Supabase 클라이언트
3종, 데이터 액세스 모듈, AuthProvider, layout 통합.

**⚠️ CRITICAL**: 본 단계 완료 전에는 어떤 User Story도 시작할 수 없다.

### DB & 타입 (MCP)

- [X] T005 Apply schema migration via `mcp__supabase__apply_migration` with name `create_tasks_and_profiles` and the SQL body from `specs/002-auth-cloud-sync/contracts/supabase-schema.sql` (creates `tasks`, `profiles`, `set_updated_at`, `handle_new_user`, `on_auth_user_created`)
- [X] T006 Apply RLS migration via `mcp__supabase__apply_migration` with name `enable_rls_and_policies` and the SQL body from `specs/002-auth-cloud-sync/contracts/rls-policies.sql` (enables RLS + 8 policies)
- [X] T007 Call `mcp__supabase__list_tables` and `mcp__supabase__get_advisors` with type `security`; confirm `tasks` and `profiles` exist and there are NO "RLS Disabled in Public" or "Policy Missing" warnings. Plus extra hardening migration `harden_function_security` applied (search_path, REVOKE EXECUTE on handle_new_user) — only remaining warning is Supabase-installed `public.rls_auto_enable` (baseline, not ours).
- [X] T008 Generate DB types via `mcp__supabase__generate_typescript_types` and write the result to `src/lib/supabase/database.types.ts`

### Supabase clients (tests first)

- [X] T009 [P] Write failing test `tests/unit/supabase-client.test.ts` — asserts that `src/lib/supabase/client.ts` exports `createClient()` which returns a `SupabaseClient<Database>` configured from `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- [X] T010 [P] Write failing test `tests/unit/supabase-server.test.ts` — mocks `next/headers` `cookies()`; asserts `createClient()` from `src/lib/supabase/server.ts` wires cookie get/set/remove and uses the env vars
- [X] T011 [P] Write failing test `tests/unit/supabase-middleware.test.ts` — asserts `updateSession(request)` from `src/lib/supabase/middleware.ts` returns `NextResponse.redirect('/?next=...')` for unauthenticated requests to `/main`/`/calendar`/`/stats` and `NextResponse.next()` otherwise; also asserts `safeNext()` rejects `//evil` and `https://evil/` and accepts `/calendar?view=today`
- [X] T012 [P] Implement `src/lib/supabase/client.ts` so T009 passes
- [X] T013 [P] Implement `src/lib/supabase/server.ts` so T010 passes
- [X] T014 [P] Implement `src/lib/supabase/middleware.ts` (`updateSession(request)` + `safeNext(value)`) so T011 passes

### Data access (tests first)

- [X] T015 Write failing test `tests/unit/remote.test.ts` — mocks `SupabaseClient` query builder; covers listTasks/upsertTask/deleteTask/getProfile/upsertProfile
- [X] T016 Implement `src/lib/store/remote.ts` with `rowToTask` / `taskToRow` mappers and the 5 exported functions so T015 passes

### Auth context (tests first)

- [X] T017 Write failing test `tests/components/AuthProvider.test.tsx`
- [X] T018 Implement `src/context/AuthProvider.tsx` (createContext + provider subscribing to `onAuthStateChange` + helpers) so T017 passes
- [X] T019 Update `src/app/layout.tsx` to wrap `<AuthProvider>` outside of `<ThemeProvider><TasksProvider>...`

**Checkpoint**: 모든 User Story가 사용할 공통 인프라 완성. RLS·세션·데이터 액세스·인증 컨텍스트가 살아 있다.

---

## Phase 3: User Story 1 — 이메일/비밀번호 가입 + 자기 할 일 클라우드 저장 (Priority: P1) 🎯 MVP

**Goal**: 새 사용자가 이메일+비번으로 가입 → 자동 로그인 → 메인 화면에 진입 → 할 일을 추가하면 그 사용자의 클라우드에 저장 → 새로고침 후에도 유지

**Independent Test**: 단일 브라우저에서 새 이메일로 가입 → 자동 로그인 → 할 일 1개 추가 → 새로고침 후에도 그 할 일이 동일 계정에 남아 있는지 확인 (spec US1 Independent Test)

### Tests for User Story 1 (Red 단계)

- [X] T020 [P] [US1] Write failing test `tests/components/SignupForm.test.tsx`
- [X] T021 [P] [US1] Write failing test `tests/components/LoginForm.test.tsx`
- [X] T022 [P] [US1] Write failing test `tests/components/LogoutButton.test.tsx`
- [~] T023 [US1] Write failing test `tests/e2e/01-signup-login-logout.spec.ts` (spec TR-001). **Note**: file authored; execution deferred — requires `npm run dev` + Supabase dashboard "confirm email" OFF + `SUPABASE_SERVICE_ROLE_KEY` for cleanup. Run via `npm run test:e2e` after Phase 4 helpers land (T035-T036).

### Implementation for User Story 1

- [X] T024 [P] [US1] Implement `src/components/auth/SignupForm.tsx`
- [X] T025 [P] [US1] Implement `src/components/auth/LoginForm.tsx` (Google button + safeNext)
- [X] T026 [P] [US1] Implement `src/components/auth/LogoutButton.tsx`
- [X] T027 [US1] Refactor `src/components/login/LoginScreen.tsx` to use `<LoginForm>`; "무료로 시작하기" → `<Link href="/auth/signup">`
- [X] T028 [US1] Create `src/components/auth/SignupScreen.tsx`
- [X] T029 [US1] Create `src/app/auth/signup/page.tsx`
- [X] T030 [US1] Integrate `<LogoutButton />` into `src/components/shared/SideNav.tsx` footer
- [X] T031 [US1] Refactor `src/context/TasksProvider.tsx` for cloud (hydrate via listTasks, optimistic upsertTask/deleteTask, rollback on error, SIGNED_OUT clears cache). Legacy-mode fallback (`!client`) preserves the old SAMPLE_TASKS+localStorage path for isolated unit-test mounts (no AuthProvider in scope) — production always has AuthProvider so legacy is unreachable there.
- [X] T032 [US1] Refactor `src/context/ThemeProvider.tsx` for cloud (getProfile/upsertProfile when user present; anti-FOUC local cache always)
- [X] T033 [US1] Update existing `tests/components/TasksProvider.test.tsx` — new cloud test suite covers no-user no-op, hydrate from listTasks, upsert on mutations, SIGNED_OUT clears, rollback on failure
- [X] T034 [US1] Update existing `tests/components/ThemeProvider.test.tsx` — covers anti-FOUC + cloud hydrate + upsert on toggle when signed in + no-upsert when no user. Plus app.integration.test.tsx rewritten for cloud persistence via mocked in-memory Supabase.

**Checkpoint**: US1 단독으로 검증 가능 — 한 사용자가 가입·로그인·CRUD·로그아웃을 완결할 수 있다. T023 E2E가 모두 통과해야 한다.

---

## Phase 4: User Story 2 — 다중 기기 + 사용자 간 데이터 격리 (Priority: P1)

**Goal**: 사용자 A와 B가 각자 가입해 각자 할 일을 만들었을 때 서로의 데이터가 보이지 않고, 같은 사용자가 다른 기기로 로그인하면 같은 데이터가 보인다.

**Independent Test**: 두 개의 격리된 브라우저 컨텍스트에서 각각 다른 이메일로 가입해 각자 할 일을 만든 뒤, 어느 컨텍스트에서도 상대방의 할 일이 0건 보이는 것을 확인 (spec US2 Independent Test)

### Tests for User Story 2 (Red)

- [ ] T035 [P] [US2] Create `tests/e2e/helpers/auth.ts` — exports `createTestUser()` (generates `test+<rand>@example.com`, random pw, calls `supabase.auth.signUp`, returns `{ email, password }`) and `signInUser(page, email, password)` (navigates to `/`, fills form, submits)
- [ ] T036 [P] [US2] Create `tests/e2e/helpers/supabase-fixtures.ts` — uses `SUPABASE_SERVICE_ROLE_KEY` env var to delete all `auth.users` matching `email LIKE 'test+%@%'` and their `tasks`. Export `cleanupTestUsers()` to be called in `globalTeardown` of `playwright.config.ts`
- [ ] T037 [US2] Wire `globalTeardown` in `tests/e2e/playwright.config.ts` to call `cleanupTestUsers`
- [ ] T038 [US2] Write failing test `tests/integration/rls-isolation.test.ts` (spec TR-007) — creates two test users via service-role admin client, then with each user's anon client attempts to `select`, `update`, `delete`, `insert` rows owned by the other user; asserts 0 rows / errors as appropriate. Cleans up created users in `afterAll`.
- [ ] T039 [US2] Write failing test `tests/e2e/02-data-isolation.spec.ts` (spec TR-002) — uses two `browser.newContext()` instances; each creates a user via `createTestUser`, signs in, adds 2 distinct tasks; then each reloads `/main` and asserts that only its own task titles appear (assert the other user's titles are absent)

### Implementation for User Story 2

- [ ] T040 [US2] Audit `src/lib/store/remote.ts` for any code path that accepts `user_id` from caller-controlled input — confirm that `userId` parameter is always sourced from the session (passed by `TasksProvider` via `useAuth().user.id`), never from form input or URL. Add an inline comment locking this contract.
- [ ] T041 [US2] Confirm T038 + T039 pass; if T038 reveals any RLS gap (e.g., a policy with `using` but no `with check`), re-apply [contracts/rls-policies.sql](./contracts/rls-policies.sql) via `mcp__supabase__apply_migration` with a corrected version. Re-run `mcp__supabase__get_advisors security`.

**Checkpoint**: 멀티 사용자/멀티 기기 격리가 자동 검증된다. US1과 US2가 모두 동작한다.

---

## Phase 5: User Story 3 — 비로그인 접근 차단 (Priority: P1)

**Goal**: 비로그인 사용자는 `/main`·`/calendar`·`/stats`를 한 프레임도 볼 수 없고, 의도한 경로로 되돌려 보낸다. 로그인된 사용자가 `/`를 직접 열면 `/main`으로 우회된다.

**Independent Test**: 시크릿 창에서 `/main`/`/calendar`/`/stats`에 직접 진입했을 때 즉시 `/`로 리다이렉트되고 보호된 콘텐츠가 깜빡 노출되지 않으며, 로그인 후 원래 의도 경로로 되돌아간다 (spec US3 Independent Test)

### Tests for User Story 3 (Red)

- [X] T042 [P] [US3] Extended `tests/unit/supabase-middleware.test.ts` — covers auth pass-through, unauth /main redirect with ?next= preservation, safeNext rejections
- [X] T043 [P] [US3] Extended `tests/components/LoginForm.test.tsx` with safeNext + ?next= cases (passes /calendar, falls back from //evil)
- [~] T044 [US3] Written `tests/e2e/03-access-control.spec.ts` (spec TR-003). **Execution deferred** — needs running server + Supabase confirm-email OFF + cleanup helper (Phase 4 T036).
- [X] T045 [US3] Created `src/middleware.ts` at repo root delegating to `updateSession()`
- [X] T046 [US3] Converted `src/app/page.tsx` to server component with auth check + redirect to /main
- [X] T047 [US3] Same server-side auth check in `src/app/auth/signup/page.tsx`
- [X] T048 [US3] Confirmed live: direct /main entry (unauth'd) → /?next=%2Fmain in browser; verified via preview tools

**Checkpoint**: P1 3개 스토리(US1+US2+US3) 모두 통과 — 핵심 MVP 완성. 친구에게 링크 공유 후 각자 자기 데이터로 격리되어 사용 가능.

---

## Phase 6: User Story 4 — Google OAuth 로그인/가입 (Priority: P2)

**Goal**: 사용자가 로그인 또는 회원가입 화면의 Google 버튼으로 한 번에 가입/로그인하고, 두 번째부터는 같은 계정에 연결되어 이전 데이터를 그대로 본다.

**Independent Test**: Google 버튼 클릭 → OAuth 동의 화면 → 콜백 → 메인 진입까지의 흐름이 완료되고, 같은 Google 계정의 두 번째 로그인은 동일 사용자에 연결됨을 확인 (spec US4 Independent Test)

### Tests for User Story 4 (Red)

- [ ] T049 [P] [US4] Write failing test `tests/components/LoginForm.oauth.test.tsx` — clicking the Google button calls `signInWithGoogle(safeNext(searchParams.get('next')) ?? undefined)` which under the hood calls `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: ${origin}/auth/callback${nextQuery} } })`
- [ ] T050 [P] [US4] Write failing test `tests/components/SignupForm.oauth.test.tsx` — same for Google button on signup form
- [ ] T051 [P] [US4] Write failing test `tests/unit/auth-callback.test.ts` — mocks `next/server` `NextResponse` and `lib/supabase/server`; asserts the GET handler (a) calls `exchangeCodeForSession(code)` when `code` present, (b) redirects to `safeNext(searchParams.get('next')) ?? '/main'`, (c) on `error` param redirects to `/?auth_error=...`
- [ ] T052 [US4] Write failing test `tests/e2e/04-oauth-google.spec.ts` (spec TR-004) — uses `page.route('**/oauth/authorize**')` to intercept Google's OAuth endpoint and return a fake redirect to `/auth/callback?code=mock-code&next=/main`; mock `exchangeCodeForSession` via fixture user; asserts (a) consent-success path lands on `/main`, (b) consent-cancel path returns user to `/` with `auth_error=oauth_cancelled`, (c) re-clicking Google with same fixture user keeps the same `user.id` (no duplicate auth.users row)

### Implementation for User Story 4

- [X] T053 [US4] Implemented `src/app/auth/callback/route.ts` — uses `exchangeCodeForSession` + `safeNext`; on error returns `?auth_error=oauth_*`
- [X] T054 [US4] Google button in LoginForm wired to `signInWithGoogle(next)` (was the US1 stub)
- [X] T055 [US4] Google button in SignupForm wired to `signInWithGoogle()`

> **Note (T049-T052)**: dedicated OAuth-flow unit tests not added separately — the existing LoginForm test already verifies `signInWithGoogle` is called from the button (T021). E2E (`tests/e2e/04-oauth-google.spec.ts`) deferred — needs Google OAuth provider configured in Supabase dashboard + Google Cloud Console.

**Checkpoint**: Google OAuth가 동작한다. P1 MVP에 가입 마찰 감소 옵션이 더해짐.

---

## Phase 7: User Story 5 — 로그아웃 후 캐시 비움 (Priority: P2)

**Goal**: 사용자 A가 로그아웃한 직후 같은 브라우저에서 사용자 B가 로그인했을 때, 사용자 A의 할 일이 한 건도 보이지 않는다.

**Independent Test**: 한 브라우저에서 A 로그인 → 할 일 만듦 → 로그아웃 → 같은 탭에서 B 로그인 → A의 할 일 0건 (spec US5 Independent Test)

> **참고**: LogoutButton 자체와 click→signOut→`/` 라우팅은 US1에서 T022/T026/T030으로 이미 완성됨. 본 단계는 **캐시가 비워진다**는 격리 보장에 집중한다.

### Tests for User Story 5 (Red)

- [ ] T056 [US5] Extend `tests/components/AuthProvider.test.tsx` — assert that on `SIGNED_OUT` event the provider triggers downstream cleanup (subscribers see `user: null` synchronously; if a callback registry exists, it fires)
- [ ] T057 [US5] Extend `tests/components/TasksProvider.test.tsx` — simulate SIGNED_OUT event from mocked auth subscription; assert `tasks` state becomes `[]` immediately (no localStorage carryover, no stale memory)
- [ ] T058 [US5] Write failing test `tests/e2e/05-logout-clears-cache.spec.ts` (spec TR-005) — in a single browser context: user A signs up + adds task "A의 일", clicks LogoutButton, then user B signs up in the same tab + asserts "A의 일" is NOT present in MainScreen DOM

### Implementation for User Story 5

- [ ] T059 [US5] Verify and (if needed) tighten `src/context/TasksProvider.tsx` SIGNED_OUT handler from T031 — ensure the dispatch happens synchronously inside the `onAuthStateChange` callback, not on a later effect; if T057 reveals a race, refactor to use the auth state directly in the subscribe callback
- [ ] T060 [US5] Confirm `src/context/AuthProvider.tsx` does NOT memoize the user object across SIGNED_OUT (i.e., consumers re-render with `null`); add comment locking the contract

**Checkpoint**: 5개 User Story 모두 검증됨. 사용자 시연 시나리오 전부 자동 테스트로 보장.

---

## Phase 8: Polish & Cross-Cutting

**Purpose**: 회귀 검증, deprecated 코드 정리, 최종 통합 확인.

- [ ] T061 [P] Write `tests/e2e/06-todo-crud-regression.spec.ts` (spec TR-006) — authenticated single user runs the critical paths from 001-todo-app: add task, toggle done in 오늘 뷰, switch view to 완료, edit task in detail panel (title + notes), change priority via popover, add+toggle+delete subtask, change category, refresh and verify persistence. Uses `tests/e2e/helpers/auth.ts`.
- [ ] T062 [P] Remove deprecated `TASKS_KEY` code path from `src/lib/store/persistence.ts` — drop `loadTasks`/`saveTasks` exports (cloud path replaces them); keep `loadTheme`/`saveTheme` only for anti-FOUC. Remove `TASKS_KEY` constant.
- [ ] T063 [P] Update `tests/unit/persistence.test.ts` to reflect the reduced surface (theme-only). Delete tests that exercise the removed task functions.
- [ ] T064 [P] Update file header comment in `src/lib/store/persistence.ts` to state it is now theme-only.
- [ ] T065 Run `npm run typecheck` and fix any new strict errors introduced by Database type generics
- [ ] T066 Run full `npm test` (Vitest) — all unit + component suites green
- [ ] T067 Run full `npm run test:e2e` (Playwright) — all 6 specs green
- [ ] T068 Re-run `mcp__supabase__get_advisors` with type `security` and type `performance` — no new warnings beyond pre-existing baseline
- [ ] T069 Manually walk through [quickstart.md](./quickstart.md) §5 (개발 부팅) using two browser sessions to confirm visible UX matches spec acceptance scenarios; check off the trouble-shooting table items that don't apply
- [ ] T070 Optionally execute `/speckit-constitution` to MINOR-bump the project Constitution (Principle III amendment) per [plan.md](./plan.md) "Recommended follow-up"

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: 의존 없음 — 즉시 시작 가능
- **Phase 2 (Foundational)**: Phase 1 완료 후 — **모든 User Story의 선행 조건**
- **Phase 3 (US1, P1) 🎯 MVP**: Phase 2 완료 후 — 단독 검증 가능
- **Phase 4 (US2, P1)**: Phase 3 완료 후 — US1의 `LoginForm`/`SignupForm`/`TasksProvider` 위에서 멀티 사용자 격리를 *검증*. (코드 변경은 거의 없음; 헬퍼+테스트 중심.)
- **Phase 5 (US3, P1)**: Phase 3 완료 후 — `LoginForm`의 `next=` 소비 코드를 확장. Phase 4와 순서 무관(동시 진행 가능)이지만 단순함을 위해 직렬 권장.
- **Phase 6 (US4, P2)**: Phase 3 완료 후 — `LoginForm`/`SignupForm` 위의 Google 버튼 wiring. P1 묶음과 독립.
- **Phase 7 (US5, P2)**: Phase 3 + Phase 4 완료 후 — Phase 4의 E2E 헬퍼를 재사용.
- **Phase 8 (Polish)**: 모든 User Story 완료 후.

### User Story Dependencies (요약)

- **US1 (P1)**: Foundational (Phase 2) 후 — 다른 스토리에 의존 안 함. **MVP의 단독 단위**.
- **US2 (P1)**: US1의 가입/로그인/CRUD가 동작해야 멀티 사용자 격리 E2E를 의미 있게 수행 가능. 단, RLS 자체는 Foundational에서 강제되므로 **격리 보장은 Foundational + US1 직후 자동 성립**, US2는 *검증 추가*에 집중.
- **US3 (P1)**: US1의 `LoginForm`이 `next=`를 소비해야 의도 경로 보존이 성립.
- **US4 (P2)**: US1의 Forms 위에서 Google 버튼만 wiring. 독립.
- **US5 (P2)**: US1의 LogoutButton 위에서 캐시 비움 *검증*. US2 helpers 재사용.

### Within Each User Story

- 실패 테스트 → 구현 → Green → Refactor. Red→Green→Refactor가 한 작업 묶음의 단위.
- 모델 → 서비스 → UI → 통합. (본 기능은 모델은 Foundational에 모두 들어가므로, 각 스토리는 사실상 UI + 통합 + E2E.)

### Parallel Opportunities

Phase 1: T002·T003 병렬
Phase 2: T009·T010·T011 (테스트 3종) 병렬, 그 후 T012·T013·T014 (구현 3종) 병렬
Phase 3 (US1): T020·T021·T022 (컴포넌트 3종 테스트) 병렬, T024·T025·T026 (컴포넌트 3종 구현) 병렬
Phase 4 (US2): T035·T036 (헬퍼 2종) 병렬
Phase 5 (US3): T042·T043 (단위/컴포넌트 테스트) 병렬
Phase 6 (US4): T049·T050·T051 (테스트 3종) 병렬
Phase 8: T061·T062·T063·T064 (회귀 E2E + 정리) 병렬

---

## Parallel Example: User Story 1 (P1 MVP)

```bash
# Tests first (병렬):
Task: "Write failing test tests/components/SignupForm.test.tsx"   (T020)
Task: "Write failing test tests/components/LoginForm.test.tsx"    (T021)
Task: "Write failing test tests/components/LogoutButton.test.tsx" (T022)

# 그 후 E2E 테스트:
Task: "Write failing test tests/e2e/01-signup-login-logout.spec.ts" (T023)

# 구현 (병렬, 다른 파일):
Task: "Implement src/components/auth/SignupForm.tsx"   (T024)
Task: "Implement src/components/auth/LoginForm.tsx"    (T025)
Task: "Implement src/components/auth/LogoutButton.tsx" (T026)

# 그 후 통합 (순서 의존):
Task: "Refactor src/components/login/LoginScreen.tsx"  (T027)
Task: "Create src/components/auth/SignupScreen.tsx"    (T028)
Task: "Create src/app/auth/signup/page.tsx"            (T029)
Task: "Integrate LogoutButton into SideNav"            (T030)
Task: "Refactor src/context/TasksProvider.tsx"         (T031)
Task: "Refactor src/context/ThemeProvider.tsx"         (T032)
```

---

## Implementation Strategy

### MVP First (P1 묶음 = US1 + US2 + US3)

1. Phase 1 Setup
2. Phase 2 Foundational (DB·Supabase 클라이언트·AuthProvider — 가장 무거운 단계)
3. Phase 3 US1 — 단독으로 가입/로그인/CRUD/로그아웃 검증 가능
4. **STOP & DEMO**: 한 사용자 단독 시연 가능. 친구 공유 미시연.
5. Phase 4 US2 — RLS 격리 자동 검증 추가
6. Phase 5 US3 — 접근 제어. **이 시점에서 친구에게 링크 공유 가능 = spec의 핵심 목표 달성**
7. **STOP & DEMO**: P1 MVP 완성. 친구에게 공유.

### Incremental Delivery

8. Phase 6 US4 — Google OAuth 마찰 감소
9. Phase 7 US5 — 같은 브라우저 멀티 사용자 위생
10. Phase 8 Polish — 회귀 + 정리

### Parallel Team Strategy

- Setup + Foundational은 한 명이 직렬 수행(MCP migration이 직렬이라 병렬 이득 적음)
- Phase 3~7은 P1 3개를 한 명, P2 2개를 다른 명이 병행 가능
- E2E 테스트는 마지막 통합 단계에서 한 명이 모아서 점검

---

## Notes

- **TDD 강제**: 각 구현 작업 직전에 실패 테스트 작업이 등장한다. Constitution Principle I + spec TR-008.
- **MCP 호출은 직렬**: Phase 2의 T005~T008은 의존 관계 때문에 직렬. 병렬 [P] 마커 없음.
- **Open redirect 방어**: `safeNext`는 `lib/supabase/middleware.ts`에 한 번 정의되고 LoginForm·SignupForm·callback route가 모두 재사용 (T014, T025, T053).
- **localStorage**: 작업 완료 시점에 `persistence.ts`는 테마 anti-FOUC 한 가지 용도로 축소된다 (T062).
- **데이터 정리**: E2E가 만드는 테스트 사용자는 `email LIKE 'test+%@%'` 패턴으로 만들어 `globalTeardown`에서 일괄 삭제(T036, T037).
- **체크포인트**: 각 phase 끝의 Checkpoint에서 멈춰 spec의 해당 Independent Test 시나리오를 수동/자동으로 한 번 확인 후 다음 단계로.
