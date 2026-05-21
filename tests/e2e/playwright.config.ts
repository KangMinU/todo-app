/**
 * Playwright config for 002-auth-cloud-sync E2E suite.
 *
 * --------------------------------------------------------------------------
 * Manual Supabase dashboard config (T004) — must be in place before running:
 *   - Authentication → Providers → Email → Confirm email   :  OFF
 *   - Authentication → Providers → Google                  :  Enabled
 *       Authorized redirect URI (Google Cloud Console):
 *         https://skbjlleiudszrwpsfpow.supabase.co/auth/v1/callback
 *   - Authentication → URL Configuration:
 *       Site URL                       : http://localhost:3000
 *       Additional Redirect URLs       : http://localhost:3000/auth/callback
 *
 * Env (.env.local already configured):
 *   NEXT_PUBLIC_SUPABASE_URL=https://skbjlleiudszrwpsfpow.supabase.co
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable key>
 *
 * Env (test cleanup only — NOT in app bundle):
 *   SUPABASE_SERVICE_ROLE_KEY=<service role key>
 * --------------------------------------------------------------------------
 */

import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

const PORT = 3000;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: __dirname,
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? 'line' : 'list',
  globalTeardown: path.join(__dirname, 'helpers/global-teardown.ts'),
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
