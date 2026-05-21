'use client';

// LogoutButton — calls supabase.auth.signOut() via the AuthProvider helper
// and routes to '/'. The TasksProvider listens to SIGNED_OUT to clear its
// in-memory cache (US5 cache-clearing contract).

import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthProvider';

export function LogoutButton() {
  const router = useRouter();
  const { signOut } = useAuth();

  const onClick = async () => {
    await signOut();
    router.push('/');
  };

  return (
    <button
      type="button"
      aria-label="로그아웃"
      onClick={onClick}
      className="btn btn--ghost btn--sm"
      style={{ alignSelf: 'flex-start', fontSize: 12 }}
    >
      로그아웃
    </button>
  );
}
