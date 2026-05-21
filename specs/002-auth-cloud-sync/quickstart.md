# Quickstart — 002-auth-cloud-sync

본 기능을 개발/검증하기 위해 필요한 준비와 첫 부팅 절차.

---

## 0. 사전 확인 (이미 있는 것)

- `.env.local`에 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`가 존재
  (앞 단계에서 설정됨).
- Supabase MCP가 연결되어 있고 (`mcp__supabase__list_tables` 등 호출 가능),
  대상 프로젝트가 이 두 환경 변수와 같은 프로젝트인 것.

---

## 1. Supabase 프로젝트 측 사전 설정 (대시보드)

본 기능은 다음 두 항목을 Supabase 대시보드에서 한 번 설정해야 한다(코드로는 적용
불가):

### 1.1 이메일 확인(verify) 비활성

`Authentication → Providers → Email → Confirm email` 토글 **OFF**.

근거: research.md R-05 — 데모/수업 시 verify 메일 대기로 흐름이 끊김.

### 1.2 Google OAuth provider 활성

`Authentication → Providers → Google` 활성 + Google Cloud Console에서 발급한
OAuth 클라이언트 ID/Secret 입력.

- Authorized redirect URI(Google 콘솔):
  `https://<your-project-ref>.supabase.co/auth/v1/callback`
- 우리 앱의 콜백: `${origin}/auth/callback` (이 단계에서는 Supabase가 우리에게
  돌려주는 redirect)

근거: research.md R-04.

### 1.3 Site URL & Additional Redirect URLs

`Authentication → URL Configuration`:

- Site URL: `http://localhost:3000` (개발) + 운영 도메인
- Additional Redirect URLs: `http://localhost:3000/auth/callback`,
  `http://localhost:3000/?next=*` 등 — Supabase가 허용하는 redirect 화이트리스트.

---

## 2. 의존성 설치

```bash
npm install @supabase/ssr @supabase/supabase-js
npm install -D @playwright/test
npx playwright install --with-deps chromium
```

`package.json`에 스크립트 추가:

```json
{
  "scripts": {
    "test:e2e": "playwright test",
    "test:e2e:ui": "playwright test --ui"
  }
}
```

---

## 3. DB 마이그레이션 적용 (MCP)

`/speckit-implement` 단계에서 다음 두 호출이 들어간다(설계상 적용 순서):

1. `mcp__supabase__apply_migration`
   - name: `create_tasks_and_profiles`
   - query: [contracts/supabase-schema.sql](./contracts/supabase-schema.sql) 전체
2. `mcp__supabase__apply_migration`
   - name: `enable_rls_and_policies`
   - query: [contracts/rls-policies.sql](./contracts/rls-policies.sql) 전체

검증:

```text
mcp__supabase__list_tables                    → tasks, profiles 존재
mcp__supabase__get_advisors type=security     → RLS Disabled 경고 없음
```

---

## 4. DB 타입 생성

```text
mcp__supabase__generate_typescript_types      → src/lib/supabase/database.types.ts
```

생성된 타입을 `lib/supabase/client.ts`와 `server.ts`의 `createBrowserClient<Database>`,
`createServerClient<Database>`에 제네릭으로 넣어준다.

---

## 5. 개발 부팅

```bash
npm run dev
```

- `/` 진입 → LoginScreen.
- 새 이메일로 가입 → 자동 로그인 → `/main` 도착, 빈 상태.
- 다른 시크릿 창에서 다른 이메일로 가입 → 서로의 할 일이 보이지 않음 (RLS).

---

## 6. 테스트

### 6.1 유닛 + 컴포넌트

```bash
npm test
```

기존 vitest 스위트가 그대로 통과해야 한다. 신규 항목:
`tests/unit/remote.test.ts`, `tests/components/{AuthProvider,LoginForm,SignupForm,
LogoutButton}.test.tsx`.

### 6.2 E2E (Playwright)

`tests/e2e/playwright.config.ts`가 dev 서버를 띄우도록 구성됨. 실행:

```bash
npm run test:e2e
```

기대 통과 시나리오 (spec TR-001~006):

- `01-signup-login-logout.spec.ts` — 회원가입→메인→로그아웃→재로그인 단일 종단
- `02-data-isolation.spec.ts` — 두 brower context로 멀티 사용자 격리
- `03-access-control.spec.ts` — 비로그인 보호 경로 → /로 redirect → 로그인 후 복귀
- `04-oauth-google.spec.ts` — Google OAuth 흐름 모킹
- `05-logout-clears-cache.spec.ts` — A 로그아웃 → 같은 탭 B 로그인 → A 데이터 0건
- `06-todo-crud-regression.spec.ts` — 인증된 사용자의 CRUD가 001-todo-app 동작 유지

### 6.3 E2E 데이터 정리

`tests/e2e/helpers/supabase-fixtures.ts`가 각 spec 실행 전/후로 테스트가 만든 사용자
(`email LIKE 'test+%@%'`)와 그들의 tasks를 service role key로 삭제. service role key는
`SUPABASE_SERVICE_ROLE_KEY` 환경 변수에서 읽고, 앱 번들에는 포함되지 않는다(서버
사이드 헬퍼 전용).

---

## 7. 운영/CI 메모 (정보)

- 본 quickstart는 로컬 개발 + Supabase 단일 프로젝트 기준.
- CI에서 PR마다 격리된 Supabase 브랜치(`mcp__supabase__create_branch`)를 띄우는
  옵션은 research R-08에서 평가됨 — 현재 범위 밖. 채택 시 별도 PR로.

---

## 8. 트러블슈팅

| 증상 | 원인 가능성 | 조치 |
|------|------------|------|
| 가입 후 메인으로 이동 안 함 | "Confirm email" 토글이 켜져 있음 | 1.1 단계로 비활성 |
| Google 버튼이 동의 화면 안 보이고 즉시 오류 | OAuth provider 비활성 또는 redirect URI 미등록 | 1.2 단계 점검 |
| 메인이 빈 상태로만 보임 (할 일이 안 저장됨) | RLS 정책 누락 또는 user_id 미주입 | `get_advisors security` 확인, `remote.ts`의 userId 주입 로그 |
| 비로그인 + `/main` 접근 시 페이지가 잠깐 보임 | 미들웨어 matcher 누락 | `middleware.ts`의 config.matcher 확인 |
| RLS 위반 오류 — 자기 데이터인데 거부 | `auth.uid()` null (anon key를 잘못된 컨텍스트에서 사용) | `createServerClient` cookie 헬퍼가 제대로 연결됐는지 확인 |
