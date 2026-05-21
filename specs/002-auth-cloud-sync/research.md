# Phase 0 — Research: 사용자 인증 & 클라우드 동기화

본 문서는 본 기능 구현을 위해 결정한 기술적 선택과 그 근거를 기록한다. 모든 항목은
이후 plan.md 및 contracts/의 산출물에 반영된다.

---

## R-01: 인증/세션 패턴

**Decision**: `@supabase/ssr` 패키지의 쿠키 기반 SSR 세션 모델 채택.

- 브라우저: `createBrowserClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY)`
- 서버 컴포넌트·route handler: `createServerClient(...)` + Next.js `cookies()` 헬퍼
- 미들웨어: 응답 객체에 쿠키를 같이 들고 다니는 `createServerClient(...)` 변형

**Rationale**:

- Next.js App Router의 SSR/서버 컴포넌트에서 같은 세션이 보여야 보호 경로 가드를
  미들웨어 레벨에서 처리할 수 있고, 그래야 spec FR-012 "보호된 콘텐츠 플래시 없음"이
  지켜진다.
- `@supabase/auth-helpers-nextjs`(레거시)는 deprecate 경향이라 신규 프로젝트에 부적합.
  공식 가이드도 `@supabase/ssr`을 가리킨다.
- 사용자가 명시적으로 `@supabase/ssr` 사용을 요청했다.

**Alternatives considered**:

- **localStorage 토큰 + 클라이언트 단독 검증**: 미들웨어에서 세션 읽기 불가 → 보호된
  콘텐츠 플래시 발생, FR-012 위반.
- **NextAuth.js**: 추가 추상화 레이어. Supabase Postgres를 쓰면서 NextAuth를 끼우면
  두 개의 세션 모델이 생긴다 → Principle III(추가 추상화 금지) 위반 증가.
- **자체 JWT + 쿠키 발급**: 모든 책임을 직접 구현해야 함 → 본 데모 규모에서 과잉.

---

## R-02: 서브태스크 모델 (단일 테이블 + JSONB vs 별도 테이블)

**Decision**: `tasks.subs JSONB` 컬럼에 임베드. 별도 `subtasks` 테이블 만들지 않음.

**Rationale**:

- 기존 도메인 모델(`Task.subs: Subtask[]`, [types.ts](../../src/lib/types.ts))이
  이미 임베드 형태. 정규화하면 도메인 → DB 매퍼 양쪽 변환 코드와 N+1 쿼리·트랜잭션·
  부분 업데이트 로직이 늘어남.
- 한 할 일의 서브태스크는 항상 그 할 일과 함께 읽고 함께 저장된다. 독립 조회·필터링
  요구사항 없음.
- RLS 정책 수가 절반(테이블 1개)으로 줄어 검증 표면이 작아진다.
- Postgres JSONB는 인덱싱·부분 갱신(`jsonb_set`) 모두 지원하므로 미래 확장도 가능.

**Alternatives considered**:

- **`subtasks` 별도 테이블**: 표준 정규화. 별도 RLS 정책·외래키·트랜잭션 필요.
  본 데모 규모(할 일당 서브태스크 평균 < 10)에서 정규화 이득보다 복잡도 비용이 큼.

---

## R-03: 테마(라이트/다크) 영속화

**Decision**: `profiles` 테이블에 `theme TEXT NOT NULL DEFAULT 'light'`. 클라이언트는
로컬 캐시(`document.documentElement.dataset.theme`)를 anti-FOUC용으로만 유지하고,
세션이 있을 때 서버 값으로 hydrate 후 후속 변경을 서버에 upsert.

**Rationale**:

- spec FR-020이 "사용자별로 묶여야 함 + 다른 기기에서도 같은 테마로 시작"을 요구.
- `profiles`는 `auth.users.id`와 1:1 외래키. `theme` 외에 추후 디스플레이 이름·아바타
  URL 등을 같이 둘 수 있는 자연스러운 자리.
- anti-FOUC를 위해 로컬 캐시는 유지(첫 페인트 전에 dark면 dark 적용). 충돌 시 서버
  값으로 갱신.

**Alternatives considered**:

- **테마를 별도 테이블 `user_preferences`로 둠**: 미래에 다른 환경설정이 추가되면
  자연스러우나, 지금은 `profiles` 한 테이블로도 충분. YAGNI.
- **테마를 클라이언트 only 유지**: FR-020(다른 기기에서도 같은 테마) 미충족.

---

## R-04: OAuth provider — Google

**Decision**: Supabase Auth의 `signInWithOAuth({ provider: 'google', options: { redirectTo: SITE_URL + '/auth/callback' } })`. 콜백은 `app/auth/callback/route.ts`에서
`supabase.auth.exchangeCodeForSession(code)` 호출 후 원래 경로로 리다이렉트.

**Rationale**:

- spec US4가 Google 단일 provider를 명시.
- Supabase Auth가 OAuth 흐름을 거의 다 처리. 자체 OAuth 토큰 교환 코드 불필요.
- 동일 Google 계정의 두 번째 로그인은 Supabase가 자동으로 같은 user_id에 연결 (spec
  US4 #3 충족).

**Alternatives considered**:

- **NextAuth Google provider + Supabase DB**: 인증과 DB가 두 시스템으로 갈라짐 →
  복잡도 증가, 정당화 불가.
- **GitHub 등 추가 provider**: spec 범위 밖.

**Operational note**: Supabase 대시보드에서 Google OAuth provider 활성화 + Google
Cloud Console에서 OAuth 클라이언트 ID/secret 발급이 선행 필요. 본 기능의 사전 수동
설정 단계로 quickstart.md에 명시.

---

## R-05: 이메일 확인(verify) 활성/비활성

**Decision**: Supabase Auth 설정에서 "Confirm email" 비활성. 가입 즉시 로그인 상태로
진입.

**Rationale**:

- spec Assumption: 학생/친구 데모 시나리오에서 verify 메일을 기다리면 데모가 끊긴다.
- 본 앱은 비공개 정보 처리·결제 기능 등이 없어 verify의 보안 이득보다 사용성 손해가
  크다.
- 추후 운영형 전환 시 Supabase 설정 토글만으로 활성 가능(코드 변경 없음).

**Alternatives considered**:

- **Verify 활성**: 더 안전하지만 데모/친구 공유 사용성 큰 손해, 학생용 시연이 끊김.

---

## R-06: 동시 편집 충돌 정책

**Decision**: Last-write-wins. 별도 충돌 감지·CRDT·동기화 큐 없음.

**Rationale**:

- spec FR-018·SC 정의가 "last-write-wins로 한 결과만 남기고 데이터 손상 없음"을
  요구. CRDT(Yjs 등) 수준의 협업은 명시적으로 범위 밖.
- 일반 `UPDATE tasks SET ... WHERE id = ?`는 자연히 last-write-wins. Postgres가
  보장.
- `updated_at TIMESTAMPTZ DEFAULT now()`는 디버그·정보용으로만 유지. 분쟁 해결에
  쓰지 않음.

**Alternatives considered**:

- **낙관적 잠금 (version 컬럼)**: 충돌 시 사용자에게 머지를 요구. 단일 사용자가
  여러 기기에서 자기 데이터 편집 시나리오에는 과한 UX 비용.
- **CRDT/Yjs**: 본 범위 밖. 추후 협업 기능 추가 시 별도 검토.

---

## R-07: E2E 테스트 러너

**Decision**: Playwright (`@playwright/test`).

**Rationale**:

- TR-002(두 사용자 데이터 격리)는 두 개의 격리된 브라우저 컨텍스트가 필요 →
  Playwright `browser.newContext()`로 자연스럽게 표현 가능.
- TR-003(접근 제어)에서 직접 URL 진입 + 미들웨어 리다이렉트 확인 + 후속 의도 경로
  보존 검증은 실제 브라우저 라우팅이 필요.
- TR-004(OAuth)는 외부 provider 응답 모킹이 필요 — Playwright `page.route()`로
  가능.
- Vitest + RTL은 단일 사용자 단일 라우트 단위 검증에는 충분하지만 다중 컨텍스트·
  실제 미들웨어·실제 라우팅 통합 확인에는 부적합.

**Alternatives considered**:

- **Cypress**: 가능하나 다중 브라우저 컨텍스트 표현이 Playwright보다 어색.
- **Vitest + jsdom 단독**: 미들웨어·라우팅을 부분 모킹하면 검증 효력이 약함 — spec이
  E2E를 명시했으므로 부적합.

---

## R-08: 테스트 데이터 정리

**Decision**:

- **로컬 dev DB**: 개발자가 일회용 Supabase 프로젝트(또는 PR마다 `create_branch`로
  생성한 임시 브랜치)를 쓰고, 끝나면 폐기.
- **CI E2E**: 각 spec 시작/종료 시 service role key로 테스트가 만든 사용자·할 일을
  `delete from auth.users where email like 'test+%@%'`처럼 정리. helper 함수
  `tests/e2e/helpers/supabase-fixtures.ts`로 캡슐화.

**Rationale**:

- E2E가 누적 데이터를 남기면 후속 실행이 비결정적이 된다.
- Supabase가 제공하는 브랜치 기능(`create_branch`)을 PR 단위로 쓰면 격리가 가장
  강하지만, 데모/수업 규모에는 과한 운영. 단일 dev 프로젝트 + 명시적 cleanup이
  실용적.

**Alternatives considered**:

- **PR마다 Supabase 브랜치**: 가장 강한 격리, 운영 비용·시간 소요·MCP 비용 큼. 본
  데모에서는 과잉.
- **테스트 종료 시 정리 안 함**: DB 오염 누적, E2E 비결정성 ↑.

---

## R-09: 비밀번호 정책 강제 위치

**Decision**: 클라이언트 폼 검증(최소 8자) + Supabase Auth 설정의 비밀번호 최소 길이
8자. 양쪽에 같은 정책을 둠.

**Rationale**:

- 클라이언트 검증만 두면 사용자가 우회 가능 → 서버 검증 필수.
- 서버만 두면 UX가 나빠짐(타이핑 후 제출 → 오류 → 다시) → 클라이언트 즉시 피드백이
  필요.

**Alternatives considered**:

- **클라이언트 only**: 우회 가능, 부적합.
- **서버 only**: UX 손해.

---

## R-10: 의도 경로 보존 (login → 원래 경로 복귀)

**Decision**: 미들웨어가 비로그인 사용자를 보호 경로에서 `/`로 redirect할 때 쿼리
파라미터로 `?next=<원래 path>`를 붙임. 로그인 폼은 성공 후 `searchParams.get('next')`
이 있으면 그곳으로, 없으면 `/main`으로 push.

**Rationale**:

- spec US3 #2: "거기서 정상적으로 로그인을 마치면, **원래 가려던 경로로 되돌아간다**"
- 쿠키·세션 상태·서버에 저장하지 않고 URL 파라미터로만 전달 → 상태 누수 없음, 새
  탭/공유에도 안전.
- 검증: 쿼리값을 그대로 redirect 대상으로 쓰면 open redirect 취약점이 될 수 있으므로,
  로그인 성공 핸들러는 `next` 값이 `/`로 시작하고 `//`가 아닌지(즉 외부 URL이 아닌지)
  확인 후에만 사용. 검증 실패 시 `/main` 폴백.

**Alternatives considered**:

- **쿠키에 의도 경로 저장**: 탭 간 간섭 가능, 만료 처리 추가 필요.
- **무조건 `/main`으로**: spec US3 #2 미충족.

---

## R-11: 환경 변수 & MCP 적용 흐름

**Decision**:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`는 [.env.local](../../.env.local)
  에 이미 존재. 클라이언트·서버·미들웨어 helper 모두 이 두 값을 사용.
- service role key는 **앱 코드에서 사용하지 않음**. 테스트 cleanup 등 운영 작업에서만
  로컬/CI 환경 변수로 보유.
- 테이블 DDL과 RLS 정책은 [contracts/supabase-schema.sql](./contracts/supabase-schema.sql)
  과 [contracts/rls-policies.sql](./contracts/rls-policies.sql)에 SQL 그대로 체크인.
- `/speckit-implement` 단계에서 MCP `apply_migration`으로 적용. local Supabase CLI
  불필요.

**Rationale**:

- 사용자가 MCP로 자동 적용을 명시. CLI 의존 줄이는 게 데모/수업 환경에 유리.
- DDL을 SQL로 체크인하면 재현 가능성 확보(다른 환경/브랜치에서도 동일 적용 가능).
- service role key를 앱 코드에 두면 한 번이라도 클라이언트 번들에 노출될 위험이 있다
  — 격리 유지.

**Alternatives considered**:

- **Supabase CLI 마이그레이션 폴더 + GitHub Action**: 정석이나, 본 수업/데모 환경에는
  무거움. 추후 운영형 전환 시 채택 가능.
- **앱 부팅 시 ensureSchema()**: 런타임 마이그레이션. 안티패턴(권한·idempotency).

---

## 결정 요약 표

| # | 항목 | 결정 | 영향 산출물 |
|---|---|---|---|
| R-01 | Auth/세션 패턴 | @supabase/ssr 쿠키 + 미들웨어 | `lib/supabase/*`, `middleware.ts`, `contracts/auth-flows.md` |
| R-02 | 서브태스크 모델 | `tasks.subs` JSONB 임베드 | `contracts/supabase-schema.sql`, `data-model.md` |
| R-03 | 테마 영속화 | `profiles` 테이블 1:1 | `contracts/supabase-schema.sql` |
| R-04 | OAuth provider | Google (`signInWithOAuth`) | `contracts/auth-flows.md`, `auth/callback/route.ts` |
| R-05 | 이메일 verify | 비활성 (Supabase 설정) | `quickstart.md` |
| R-06 | 충돌 정책 | last-write-wins | `contracts/data-access.md` |
| R-07 | E2E 러너 | Playwright | `tests/e2e/`, `playwright.config.ts` |
| R-08 | 테스트 데이터 정리 | service role key cleanup | `tests/e2e/helpers/supabase-fixtures.ts` |
| R-09 | 비밀번호 정책 위치 | 클라이언트 + 서버 양쪽 | `LoginForm/SignupForm`, Supabase 설정 |
| R-10 | 의도 경로 보존 | `?next=` 쿼리 + 검증 | `middleware.ts`, `LoginForm` |
| R-11 | 환경변수/MCP 적용 | MCP apply_migration | `quickstart.md`, contracts SQL |

## 잔여 NEEDS CLARIFICATION

없음. spec에서 결정된 가정을 모두 본 research가 받아 구체화함.
