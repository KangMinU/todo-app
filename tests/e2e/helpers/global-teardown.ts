// Playwright globalTeardown — cleans up users + tasks the test suite created.
// Imports cleanupTestUsers from supabase-fixtures (added in US2 phase, T036).

import { cleanupTestUsers } from './supabase-fixtures';

export default async function globalTeardown() {
  await cleanupTestUsers();
}
