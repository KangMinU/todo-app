// TR-003 — Access control: protected paths redirect to '/?next=...' when
// unauthenticated; logged-in users hitting '/' are bounced to /main; safeNext
// rejects external URLs.
//
// Execution preconditions (same as 01-signup-login-logout.spec.ts).

import { test, expect } from '@playwright/test';

function uniqueEmail() {
  const rand = Math.random().toString(36).slice(2, 10);
  return `test+${rand}@example.com`;
}

test('TR-003a: direct /main entry while unauthenticated redirects to /?next=/main', async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: undefined });
  const page = await context.newPage();
  await page.goto('/main');
  await page.waitForURL((url) => url.pathname === '/');
  expect(page.url()).toContain('next=%2Fmain');
  await context.close();
});

test('TR-003b: direct /calendar entry preserves the path in ?next=', async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: undefined });
  const page = await context.newPage();
  await page.goto('/calendar');
  await page.waitForURL((url) => url.pathname === '/');
  expect(page.url()).toContain('next=%2Fcalendar');
  await context.close();
});

test('TR-003c: signed-in user hitting / is redirected to /main', async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: undefined });
  const page = await context.newPage();
  const email = uniqueEmail();
  const password = 'pw-' + Math.random().toString(36).slice(2, 10);
  await page.goto('/auth/signup');
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel(/비밀번호/).fill(password);
  await page.getByRole('button', { name: '회원가입' }).click();
  await page.waitForURL('**/main');
  // Now navigate to '/' — should bounce back to /main
  await page.goto('/');
  await page.waitForURL('**/main');
  await context.close();
});

test('TR-003d: unsafe ?next=//evil falls back to /main after login', async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: undefined });
  const page = await context.newPage();
  const email = uniqueEmail();
  const password = 'pw-' + Math.random().toString(36).slice(2, 10);
  // First create an account
  await page.goto('/auth/signup');
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel(/비밀번호/).fill(password);
  await page.getByRole('button', { name: '회원가입' }).click();
  await page.waitForURL('**/main');
  // Log out
  await page.getByRole('button', { name: '로그아웃' }).click();
  await page.waitForURL('**/');
  // Visit / with an unsafe next
  await page.goto('/?next=//evil');
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호').fill(password);
  await page.getByRole('button', { name: '로그인' }).click();
  // safeNext rejects //evil → fallback to /main
  await page.waitForURL('**/main');
  await context.close();
});
