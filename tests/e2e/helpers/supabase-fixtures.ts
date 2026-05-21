// Cleanup helper for Playwright globalTeardown. Real implementation lands
// in Phase 4 (T036) where US2 needs it. Stubbed for now so typecheck passes
// before that phase runs.
//
// When implemented, this will use SUPABASE_SERVICE_ROLE_KEY to delete any
// auth.users matching `email LIKE 'test+%@%'` plus their tasks/profiles.

export async function cleanupTestUsers(): Promise<void> {
  // intentionally empty until Phase 4 wires this up
}
