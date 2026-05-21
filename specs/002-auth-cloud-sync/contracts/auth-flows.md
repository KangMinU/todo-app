# Contract: Auth Flows

`@supabase/ssr` 기반의 인증 흐름 계약. 각 흐름은 spec User Story와 1:1 대응하며,
구현 단계의 RTL/Playwright 테스트가 본 문서의 시나리오를 그대로 검증한다.

---

## F-01 회원가입 (이메일/비밀번호) — spec US1

**Trigger**: `/auth/signup` 페이지에서 `SignupForm` 제출.

**Pre-conditions**: 비로그인 상태.

**Steps**:

1. 클라이언트 검증: 이메일 형식 + 비밀번호 길이 ≥ 8. 실패 시 인라인 오류, 호출 안 함.
2. `supabase.auth.signUp({ email, password })` 호출.
3. 응답 분기:
   - 성공 (`data.user` 존재, `data.session` 존재) → 세션 쿠키가 설정됨.
     `router.push('/main')`.
   - 실패 — `error.message`가 "User already registered" 패턴 → "이미 가입된 이메일"
     문구로 인라인 오류.
   - 실패 — 그 외 → "잠시 후 다시 시도해 주세요" 문구로 일반 오류.
4. 회원가입 직후 `auth.users` insert → `handle_new_user` 트리거 → `profiles` 자동
   생성. 이 흐름은 클라이언트가 인지하지 않아도 됨.

**Post-conditions**:

- 세션 쿠키 설정됨, 사용자가 `/main`에 있음.
- 메인 화면은 빈 상태(시드 없음, FR-019).

**Error cases**:

- 같은 이메일 재가입 시도 — 새 행 생성 안 됨(Supabase가 거부), 사용자에게 알림 후
  로그인 화면 유지.
- 비밀번호 < 8자 — 폼이 제출되지 않음(클라이언트), 만약 우회되어도 Supabase가 거부.

---

## F-02 로그인 (이메일/비밀번호) — spec US1

**Trigger**: `/` (로그인 화면)에서 `LoginForm` 제출.

**Pre-conditions**: 비로그인 상태.

**Steps**:

1. 클라이언트 검증: 두 필드 비어 있지 않음.
2. `supabase.auth.signInWithPassword({ email, password })` 호출.
3. 응답 분기:
   - 성공 → `next` 쿼리 파라미터(URL `?next=/calendar` 등)가 있고 안전(`/`로 시작
     + `//` 아님)하면 그곳, 아니면 `/main`으로 `router.push`. (R-10, 의도 경로 보존)
   - 실패 (`error.status` 400 또는 메시지 "Invalid login credentials") → "이메일 또는
     비밀번호가 올바르지 않습니다" 단일 메시지. **계정 존재 여부를 구별 노출하지
     않는다** (spec FR-006).
   - 네트워크/그 외 오류 → "잠시 후 다시 시도해 주세요".

**Post-conditions**:

- 세션 쿠키 설정됨.
- 사용자가 의도 경로(또는 `/main`)에 있음.

---

## F-03 Google OAuth 로그인/가입 — spec US4

**Trigger**: 로그인 또는 회원가입 화면의 "Google로 계속" 버튼.

**Steps**:

1. `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo:
   ${origin}/auth/callback${next ? '?next=' + encodeURIComponent(next) : ''} } })`
   호출.
2. Supabase가 Google OAuth URL로 리다이렉트. 사용자가 동의/취소.
3. Google → Supabase 콜백 → 우리 앱의 `/auth/callback?code=...`로 리다이렉트.
4. `app/auth/callback/route.ts` (Route Handler):

   ```ts
   export async function GET(request: Request) {
     const { searchParams, origin } = new URL(request.url);
     const code = searchParams.get('code');
     const next = searchParams.get('next');
     if (code) {
       const supabase = createServerClient(/* cookies helper */);
       await supabase.auth.exchangeCodeForSession(code);
     }
     return NextResponse.redirect(`${origin}${safeNext(next) ?? '/main'}`);
   }
   ```

5. 성공 시 사용자가 의도 경로(또는 `/main`)에 있음.

**Error cases**:

- 사용자가 Google에서 권한 거부/취소 → 콜백 URL에 `error` 파라미터 도착. 핸들러는
  `/`(로그인 화면)로 redirect하고, 옵션으로 `?auth_error=oauth_cancelled`를 붙여
  LoginForm이 알림을 띄움.
- `exchangeCodeForSession` 실패 → 동일하게 `/?auth_error=oauth_failed`.

**Account linking**: 같은 Google 계정의 두 번째 로그인은 Supabase가 자동으로 같은
`auth.users.id`에 연결 → 기존 `tasks`가 그대로 보임 (spec US4 #3).

---

## F-04 로그아웃 — spec US5

**Trigger**: SideNav footer의 `LogoutButton` 클릭.

**Steps**:

1. `supabase.auth.signOut()` 호출.
2. AuthProvider의 `onAuthStateChange` 콜백이 `SIGNED_OUT` 이벤트를 받음.
3. TasksProvider가 같은 콜백을 들어 `dispatch({ type: 'hydrate', tasks: [] })`로
   메모리 캐시 비움.
4. ThemeProvider는 사용자 선택을 비우지 않음(다음 사용자가 다른 테마면 그 사용자
   로그인 후 hydrate되며 덮어씀). anti-FOUC 로컬 캐시도 유지(다음 사용자가 첫 페인트
   전 dark면 dark).
5. `router.push('/')`.

**Post-conditions**:

- 세션 쿠키 삭제됨.
- 클라이언트 메모리에 이전 사용자의 task가 0건.
- 보호 경로 재진입 시 미들웨어가 `/`로 리다이렉트.

---

## F-05 세션 만료 / 강제 sign-out — spec US3 #3 (Acceptance)

**Trigger**: 보호 경로에서 Supabase 호출이 `401`을 반환(예: 토큰 만료 + refresh 실패).

**Steps**:

1. `remote.ts`의 호출 헬퍼가 401을 감지하면 `supabase.auth.signOut()`을 호출 +
   `window.location.assign('/?session_expired=1')`로 강제 이동.
2. 미들웨어가 다음 진입에서 비로그인 처리.
3. LoginForm은 `session_expired` 쿼리를 보고 "세션이 만료되어 다시 로그인해 주세요"
   알림을 표시.

---

## F-06 비로그인 사용자의 보호 경로 진입 — spec US3 #1, #2

미들웨어 [middleware.ts](../../src/middleware.ts) 책임.

**Matcher**: `/main`, `/calendar`, `/stats`로 시작하는 모든 경로.

**Logic**:

```ts
// pseudo
const { supabase, response } = createMiddlewareClient(request);
const { data: { user } } = await supabase.auth.getUser();
if (!user) {
  const redirectTo = new URL('/', request.url);
  redirectTo.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(redirectTo);
}
return response;
```

**보호된 콘텐츠 플래시 없음 (FR-012)**: 미들웨어가 응답 직전에 304/302를 내므로
브라우저는 보호 페이지 HTML을 받지 않음.

---

## F-07 로그인된 사용자의 `/` 진입 — spec US3 #4

**Trigger**: `GET /` (서버 컴포넌트로 처리).

**Logic** (`app/page.tsx`를 서버 컴포넌트로 전환):

```tsx
// app/page.tsx (서버 컴포넌트)
import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase/server';
import { LoginScreen } from '@/components/login/LoginScreen';

export default async function Page() {
  const supabase = createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect('/main');
  return <LoginScreen />;
}
```

이미 로그인된 사용자에게 로그인 폼을 다시 보여주지 않는다.

---

## 세션 갱신 (refresh) — 백그라운드 책임

미들웨어가 매 요청에서 `supabase.auth.getUser()`를 호출하면 `@supabase/ssr`이 만료
임박 토큰을 자동으로 갱신하고 응답 쿠키에 새 토큰을 실어 보낸다. 명시적 갱신 호출
불필요.

---

## 보안 가드 요약

| 가드 | 위치 | 우회 가능? |
|------|------|-----------|
| 클라이언트 폼 검증 (8자, 이메일 형식) | LoginForm/SignupForm | UX 가드 — DevTools로 우회 가능, 다음 가드가 잡음 |
| 비밀번호 정책 | Supabase Auth 설정 | 우회 불가 |
| 보호 경로 진입 | `middleware.ts` | 우회 불가 (서버 응답 단계) |
| 데이터 격리 | RLS 정책 | 우회 불가 (Postgres 단계) |
| Open redirect | LoginForm/auth callback의 `safeNext()` | 우회 불가 — `/`로 시작 + `//` 아님 강제 |
