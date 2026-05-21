'use client';

// Theme state — cloud-aware.
//
// Anti-FOUC path (always): on mount, read localStorage and apply
// document.documentElement.dataset.theme before any paint.
//
// Cloud path (when signed in): once we have a user, prefer the server-stored
// theme (from profiles); a manual toggle upserts back to the server. The
// localStorage value is kept in sync so the next session-less paint still
// reflects the user's last choice.

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Theme } from '@/lib/types';
import { loadTheme, saveTheme } from '@/lib/store/persistence';
import { getProfile, upsertProfile } from '@/lib/store/remote';
import { useAuth } from '@/context/AuthProvider';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { user, client } = useAuth();
  const [theme, setTheme] = useState<Theme>('light');
  const ready = useRef(false);

  // Anti-FOUC: local first.
  useEffect(() => {
    setTheme(loadTheme());
  }, []);

  // Sync to <html data-theme> + persist local. First effect run is skipped so
  // hydration doesn't echo a redundant write.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (!ready.current) {
      ready.current = true;
      return;
    }
    saveTheme(theme);
  }, [theme]);

  // Cloud hydrate: when a user is present, prefer the server value.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getProfile(client)
      .then((profile) => {
        if (cancelled || !profile) return;
        setTheme(profile.theme);
      })
      .catch(() => {
        // ignore — anti-FOUC local value stays
      });
    return () => {
      cancelled = true;
    };
  }, [user, client]);

  const toggleTheme = () =>
    setTheme((t) => {
      const next: Theme = t === 'light' ? 'dark' : 'light';
      if (user) {
        // Fire-and-forget; cloud upsert failure shouldn't block the UX.
        void upsertProfile(client, { theme: next }, user.id).catch(() => {
          // no-op: local + localStorage already reflects the choice.
        });
      }
      return next;
    });

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within a ThemeProvider');
  return ctx;
}
