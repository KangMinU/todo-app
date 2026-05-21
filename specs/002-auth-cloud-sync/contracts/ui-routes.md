# Contract: UI Routes & Guards

본 기능 적용 후의 App Router 라우트 맵, 인증 요구, 리다이렉트 규칙.

---

## 라우트 표

| 경로 | 종류 | 인증 요구 | 비로그인 진입 시 | 로그인 진입 시 |
|------|------|----------|------------------|---------------|
| `/` | 페이지 (서버 컴포넌트) | — | LoginScreen 표시 | `redirect('/main')` |
| `/auth/signup` | 페이지 (서버 컴포넌트) | — | SignupForm 표시 | `redirect('/main')` |
| `/auth/callback` | Route Handler (GET) | — | `code` 교환 + redirect | 동상 (idempotent) |
| `/main` | 페이지 (클라이언트) | **YES** | `redirect('/?next=/main')` | MainScreen |
| `/calendar` | 페이지 (클라이언트) | **YES** | `redirect('/?next=/calendar')` | CalendarScreen |
| `/stats` | 페이지 (클라이언트) | **YES** | `redirect('/?next=/stats')` | StatsScreen |

---

## 가드 구현 위치

### 1) `middleware.ts` (루트) — 보호 경로 진입 차단

```ts
import { type NextRequest, NextResponse } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  // 정적 자원·이미지·기본 Next.js 내부 제외
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
```

`updateSession`이 protected 경로(`/main`, `/calendar`, `/stats`)에서 세션 없으면 `/`
+ `?next=...`로 redirect, 그 외 경로는 통과시킨다.

### 2) `app/page.tsx` (서버 컴포넌트) — 로그인된 사용자의 `/` 진입 우회

```tsx
import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase/server';
import { LoginScreen } from '@/components/login/LoginScreen';

export default async function Page() {
  const supabase = createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect('/main');
  return <div className="app"><LoginScreen /></div>;
}
```

### 3) `app/auth/signup/page.tsx` (서버 컴포넌트) — 동일 패턴

```tsx
import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase/server';
import { SignupScreen } from '@/components/auth/SignupScreen';

export default async function Page() {
  const supabase = createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect('/main');
  return <div className="app"><SignupScreen /></div>;
}
```

### 4) `app/auth/callback/route.ts` (Route Handler) — OAuth 콜백

```ts
import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';

const isSafeNext = (n: string | null) =>
  !!n && n.startsWith('/') && !n.startsWith('//');

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = searchParams.get('next');
  if (code) {
    const supabase = createServerClient();
    await supabase.auth.exchangeCodeForSession(code);
  }
  return NextResponse.redirect(`${origin}${isSafeNext(next) ? next : '/main'}`);
}
```

---

## `next` 쿼리 파라미터 처리 (의도 경로 보존)

- **설정 측**: 미들웨어가 보호 경로 → `/?next=<원래 path+query>`로 redirect.
- **소비 측**: LoginForm/SignupForm 성공 시 `searchParams.get('next')` 읽어 `isSafeNext`
  통과하면 거기, 아니면 `/main`.
- **안전 검증**: `n.startsWith('/') && !n.startsWith('//')` — 외부 URL(`https://evil/`)
  과 protocol-relative(`//evil/`) 차단.

---

## 라우트 그룹 미사용 결정

App Router의 `(protected)` 같은 그룹화 폴더는 도입하지 않는다. 근거:

- 보호 경로 가드는 미들웨어가 책임 — 그룹 폴더를 추가해도 가드 코드는 줄어들지 않음.
- 디렉터리 이동은 기존 페이지 컴포넌트들의 임포트 경로를 바꿔야 함 → 변경 표면 증가.
- Principle III(추가 추상화 금지)에 부합하지 않음.

기존 `app/{main,calendar,stats}` 구조 그대로 유지하고 미들웨어만 추가한다.

---

## Test mapping

| 라우트/가드 | E2E spec | 시나리오 |
|-----|----------|----------|
| 비로그인 + `/main` 진입 | 03-access-control | redirect `/` 확인, `next=/main` 보존 확인, 로그인 후 `/main` 복귀 확인 |
| 비로그인 + `/calendar` 진입 | 03-access-control | 동상 |
| 로그인 + `/` 진입 | 03-access-control | redirect `/main` 확인 |
| OAuth 콜백 성공 | 04-oauth-google | `code` 교환 후 `/main` 진입 |
| OAuth 콜백 취소/실패 | 04-oauth-google | `/?auth_error=...` 진입, 알림 표시 |
| `next`에 외부 URL 주입 시도 | 03-access-control (보안 케이스) | `/main` 폴백 |
