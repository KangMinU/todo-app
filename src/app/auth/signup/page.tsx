// /auth/signup — server component so a signed-in user is redirected to /main
// before the SignupScreen ever renders (FR-010 equivalent for the signup page).

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { SignupScreen } from '@/components/auth/SignupScreen';

export default async function SignupPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect('/main');
  return (
    <div className="app">
      <SignupScreen />
    </div>
  );
}
