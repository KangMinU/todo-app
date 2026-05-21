// "/" — login screen. Server component so we can redirect signed-in users
// straight to /main without a flash of the login form.

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { LoginScreen } from '@/components/login/LoginScreen';

export default async function LoginPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect('/main');
  return (
    <div className="app">
      <LoginScreen />
    </div>
  );
}
