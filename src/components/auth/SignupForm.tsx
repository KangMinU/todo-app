'use client';

// SignupForm — email + password (>=8) sign-up via Supabase. On success the
// session is established and we route to /main. Errors render inline as
// role="alert".

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthProvider';
import { Icon, GoogleIcon } from '@/components/shared/Icon';

const MIN_PW = 8;

export function SignupForm() {
  const router = useRouter();
  const { signUpWithPassword, signInWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pw.length < MIN_PW) {
      setError(`비밀번호는 최소 ${MIN_PW}자 이상이어야 합니다.`);
      return;
    }
    setSubmitting(true);
    const { error: err, needsEmailConfirmation } = await signUpWithPassword(
      email,
      pw,
    );
    setSubmitting(false);
    if (err) {
      if (/already registered/i.test(err)) {
        setError('이미 가입된 이메일입니다.');
      } else if (/rate limit/i.test(err)) {
        setError(
          '잠시 너무 많이 시도했어요. 1분 뒤 다시 시도해 주세요. ' +
            '(데모 환경이라면 Supabase 대시보드 → Auth → Confirm email을 끄세요)',
        );
      } else if (/invalid/i.test(err)) {
        setError(
          '이메일 형식이 올바르지 않습니다. (테스트 도메인은 거부될 수 있어요)',
        );
      } else {
        setError('잠시 후 다시 시도해 주세요.');
      }
      return;
    }
    if (needsEmailConfirmation) {
      setError(
        '확인 메일을 보냈습니다. 이메일을 확인한 뒤 로그인해 주세요. ' +
          '(데모 환경이라면 Supabase 대시보드 → Auth → Email → Confirm email을 끄세요)',
      );
      return;
    }
    // Full reload so server middleware reads the freshly-set cookie before
    // the next render. router.push (soft nav) can race the cookie write.
    window.location.assign('/main');
    void router;
  };

  return (
    <form className="login__form" onSubmit={onSubmit} noValidate>
      <div>
        <h1>무료로 시작하기</h1>
        <p style={{ marginTop: 8 }}>
          이메일과 비밀번호로 새 계정을 만들고 오늘의 할 일을 관리해 보세요.
        </p>
      </div>

      <div className="login__alt">
        <button
          className="btn btn--outline"
          type="button"
          style={{ height: 44, justifyContent: 'center', gap: 8 }}
          onClick={() => signInWithGoogle()}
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
        <label htmlFor="signup-email">이메일</label>
        <div className="field field--lg">
          <input
            id="signup-email"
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
        <label htmlFor="signup-pw">비밀번호 (최소 {MIN_PW}자)</label>
        <div className="field field--lg">
          <input
            id="signup-pw"
            type="password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="••••••••"
            autoComplete="new-password"
            required
          />
        </div>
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
        {submitting ? '가입 중…' : '회원가입'}
      </button>
    </form>
  );
}
