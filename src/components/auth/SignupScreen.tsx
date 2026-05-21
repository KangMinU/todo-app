'use client';

// Signup screen — mirrors LoginScreen layout (dark hero + form pane) but
// hosts SignupForm and links back to the login page.

import Link from 'next/link';
import { Icon } from '@/components/shared/Icon';
import { SignupForm } from '@/components/auth/SignupForm';

export function SignupScreen() {
  return (
    <div className="login">
      {/* Dark hero — same as login */}
      <div className="login__side">
        <div className="login__brand">
          <span className="login__brand-mark">
            <Icon name="check" size={16} strokeWidth={2.5} />
          </span>
          <span>
            demodev{' '}
            <span style={{ color: 'var(--color-gray-500)', fontWeight: 500 }}>
              · Tasks
            </span>
          </span>
        </div>

        <div className="login__hero">
          <span className="login__eyebrow">계정 만들기</span>
          <h2 className="login__title">
            잠깐의 가입,
            <br />
            오랫동안 정돈된 일상.
          </h2>
          <p className="login__sub">
            이메일과 비밀번호만 있으면 시작할 수 있어요. 한 번 만든 계정으로
            어떤 기기에서든 같은 할 일을 봅니다.
          </p>
        </div>

        <div className="login__foot">
          © 2026 demodev (대모산개발단). All rights reserved.
        </div>
      </div>

      {/* Form pane */}
      <div className="login__pane">
        <SignupForm />
        <div className="login__signup">
          이미 계정이 있으신가요? <Link href="/">로그인</Link>
        </div>
      </div>
    </div>
  );
}
