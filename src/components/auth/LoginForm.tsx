'use client';

// LoginForm — email + password sign-in via Supabase. Single generic error
// message (FR-006: do not disclose account existence). Reads `?next=` from
// the URL and respects safeNext() so an open-redirect attempt falls back to
// /main. Google button calls signInWithGoogle (wiring in US1; OAuth provider
// completes the flow in US4 after dashboard configuration).

import { useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthProvider';
import { safeNext } from '@/lib/supabase/middleware';
import { Icon, GoogleIcon } from '@/components/shared/Icon';
import { Check } from '@/components/shared/Check';

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { signInWithPassword, signInWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const next = searchParams.get('next');
  const target = safeNext(next) ?? '/main';

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const { error: err } = await signInWithPassword(email, pw);
    setSubmitting(false);
    if (err) {
      setError('이메일 또는 비밀번호가 올바르지 않습니다.');
      return;
    }
    // Full reload so server middleware reads the freshly-set cookie before
    // the next render. router.push (soft nav) can race the cookie write.
    window.location.assign(target);
    void router;
  };

  return (
    <form className="login__form" onSubmit={onSubmit} noValidate>
      <div>
        <h1>다시 오신 것을 환영합니다</h1>
        <p style={{ marginTop: 8 }}>
          계정에 로그인하고 오늘의 할 일을 확인하세요.
        </p>
      </div>

      <div className="login__alt">
        <button
          className="btn btn--outline"
          type="button"
          style={{ height: 44, justifyContent: 'center', gap: 8 }}
          onClick={() => signInWithGoogle(next)}
        >
          <GoogleIcon size={16} /> Google
        </button>
        <button
          className="btn btn--outline"
          type="button"
          style={{ height: 44, justifyContent: 'center', gap: 8 }}
          disabled
          title="현재 지원하지 않음"
        >
          <Icon name="github" size={16} /> GitHub
        </button>
      </div>

      <div className="login__divider">또는 이메일로</div>

      <div className="login__group">
        <label htmlFor="login-email">이메일</label>
        <div className="field field--lg">
          <input
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </div>
      </div>

      <div className="login__group">
        <div className="login__row">
          <label htmlFor="login-pw">비밀번호</label>
          <a href="#">잊어버리셨나요?</a>
        </div>
        <div className="field field--lg">
          <input
            id="login-pw"
            type="password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            required
          />
        </div>
      </div>

      <div className="cb">
        <Check
          checked={remember}
          onToggle={() => setRemember((r) => !r)}
          label="로그인 상태 유지"
        />
        <span>로그인 상태 유지</span>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          style={{ color: 'var(--color-danger, #d33)' }}
        >
          {error}
        </div>
      )}

      <button
        className="btn btn--primary btn--lg btn--block"
        type="submit"
        disabled={submitting}
        aria-busy={submitting}
      >
        {submitting ? '로그인 중…' : '로그인'}
      </button>
    </form>
  );
}
