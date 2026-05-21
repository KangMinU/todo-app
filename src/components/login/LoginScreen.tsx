'use client';

// Login screen — dark hero on the left, <LoginForm /> on the right. The form
// delegates auth to Supabase (see LoginForm). Visual layout/markup matches
// the prototype handoff so todo.css styling is unchanged.

import Link from 'next/link';
import { Icon } from '@/components/shared/Icon';
import { LoginForm } from '@/components/auth/LoginForm';

export function LoginScreen() {
  return (
    <div className="login">
      {/* Dark hero */}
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
          <span className="login__eyebrow">매일의 흐름</span>
          <h2 className="login__title">
            오늘 할 일에만
            <br />
            온전히 집중하세요.
          </h2>
          <p className="login__sub">
            팀과 개인의 모든 작업을 한 곳에서. 마감일, 우선순위, 서브태스크까지 —
            외주 프로젝트의 복잡한 일정을 단순하게 만들어 줍니다.
          </p>
        </div>

        <div className="login__foot">
          © 2026 demodev (대모산개발단). All rights reserved.
        </div>
      </div>

      {/* Form pane */}
      <div className="login__pane">
        <LoginForm />
        <div className="login__signup">
          계정이 없으신가요? <Link href="/auth/signup">무료로 시작하기</Link>
        </div>
      </div>
    </div>
  );
}
