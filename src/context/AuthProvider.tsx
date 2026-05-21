'use client';

// AuthProvider — single source of truth for the current Supabase session.
// Subscribes once to `onAuthStateChange` so every consumer re-renders when
// the user signs in / out / refreshes. Exposes thin helpers so components
// don't import the Supabase client directly.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';

type Client = SupabaseClient<Database>;

interface AuthContextValue {
  client: Client;
  user: User | null;
  session: Session | null;
  loading: boolean;
  signInWithPassword: (
    email: string,
    password: string,
  ) => Promise<{ error: string | null }>;
  signUpWithPassword: (
    email: string,
    password: string,
  ) => Promise<{ error: string | null; needsEmailConfirmation?: boolean }>;
  signInWithGoogle: (next?: string | null) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Stable client across renders — createClient() returns a new browser
  // client each call, which would re-subscribe in every effect.
  const clientRef = useRef<Client | null>(null);
  if (clientRef.current === null) clientRef.current = createClient();
  const client = clientRef.current;

  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    client.auth.getSession().then(({ data }) => {
      // If an auth event already fired (e.g., SIGNED_IN), don't let the
      // stale getSession response overwrite the newer state.
      if (!active || receivedEvent) return;
      setSession(data.session ?? null);
      setUser(data.session?.user ?? null);
      setLoading(false);
    });
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      receivedEvent = true;
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      const { error } = await client.auth.signInWithPassword({
        email,
        password,
      });
      return { error: error ? error.message : null };
    },
    [client],
  );

  const signUpWithPassword = useCallback(
    async (email: string, password: string) => {
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) return { error: error.message };
      // When the project's "Confirm email" is ON, signUp returns a user but
      // NO session. The caller should prompt the user to check email.
      const needsEmailConfirmation = !!data.user && !data.session;
      return { error: null, needsEmailConfirmation };
    },
    [client],
  );

  const signInWithGoogle = useCallback(
    async (next?: string | null) => {
      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      const redirectTo =
        `${origin}/auth/callback` + (next ? `?next=${encodeURIComponent(next)}` : '');
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      return { error: error ? error.message : null };
    },
    [client],
  );

  const signOut = useCallback(async () => {
    await client.auth.signOut();
  }, [client]);

  const value = useMemo<AuthContextValue>(
    () => ({
      client,
      user,
      session,
      loading,
      signInWithPassword,
      signUpWithPassword,
      signInWithGoogle,
      signOut,
    }),
    [
      client,
      user,
      session,
      loading,
      signInWithPassword,
      signUpWithPassword,
      signInWithGoogle,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// Sentinel returned when there is no AuthProvider in scope (legacy unit-test
// harnesses that mount TasksProvider/ThemeProvider in isolation). Components
// that need actual auth still use `useAuth()` directly; downstream providers
// branch on `user === null && client === null` to fall back to the local
// (pre-cloud) behavior so the existing component tests keep working.
const NO_PROVIDER_VALUE: AuthContextValue = {
  client: null as unknown as Client,
  user: null,
  session: null,
  loading: false,
  signInWithPassword: async () => ({ error: 'no auth provider' }),
  signUpWithPassword: async () => ({
    error: 'no auth provider',
    needsEmailConfirmation: false,
  }),
  signInWithGoogle: async () => ({ error: 'no auth provider' }),
  signOut: async () => undefined,
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  return ctx ?? NO_PROVIDER_VALUE;
}
