import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type {
  PdfTool,
  UserProfile,
  FaqItem,
  AnnouncementItem,
  SiteContentMap,
} from '../../shared/types.ts';

interface BootstrapData {
  tools: PdfTool[];
  faqs: FaqItem[];
  announcements: AnnouncementItem[];
  siteContent: SiteContentMap;
  retentionMinutes: number;
  hasAdmin: boolean;
}

interface AppContextValue {
  route: string;
  navigate: (to: string) => void;
  user: UserProfile | null;
  accessToken: string | null;
  authReady: boolean;
  setSession: (token: string | null, user: UserProfile | null) => void;
  logout: () => Promise<void>;
  tools: PdfTool[];
  faqs: FaqItem[];
  announcements: AnnouncementItem[];
  siteContent: SiteContentMap;
  retentionMinutes: number;
  hasAdmin: boolean;
  refreshBootstrap: () => Promise<void>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setThemeMode: (mode: 'light' | 'dark') => void;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  downloadJobOutput: (jobId: string, filename: string, guestToken?: string) => Promise<void>;
}

const DEFAULT_CONTENT: SiteContentMap = {
  about_headline: 'Precision PDF utilities without third-party document exposure.',
  about_body: '',
  contact_email: 'support@pdfruzo.local',
  contact_hours: 'Mon–Fri, 09:00–17:00 UTC',
  privacy_summary: '',
  terms_summary: '',
  footer_note: 'PDF Ruzo — Private Document Workbench.',
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<string>(() => window.location.pathname || '/');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [bootstrap, setBootstrap] = useState<BootstrapData>({
    tools: [],
    faqs: [],
    announcements: [],
    siteContent: DEFAULT_CONTENT,
    retentionMinutes: 60,
    hasAdmin: true,
  });

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem('pdfruzo_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('pdfruzo_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const navigate = useCallback((to: string) => {
    if (to !== window.location.pathname) {
      window.history.pushState({}, '', to);
    }
    setRoute(to);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/public/bootstrap');
      if (res.ok) {
        const data = (await res.json()) as BootstrapData;
        setBootstrap(data);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  const setSession = useCallback((token: string | null, nextUser: UserProfile | null) => {
    setAccessToken(token);
    setUser(nextUser);
    if (nextUser?.preferences?.theme) {
      setTheme(nextUser.preferences.theme);
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
    // Attempt silent cookie session refresh on mount (token lives in React memory only)
    (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        if (res.ok) {
          const data = await res.json();
          setAccessToken(data.accessToken);
          setUser(data.user);
          if (data.user?.preferences?.theme) {
            setTheme(data.user.preferences.theme);
          }
        }
      } catch {
        // guest state
      } finally {
        setAuthReady(true);
      }
    })();
  }, [refreshBootstrap]);

  const apiFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      if (accessToken) {
        headers.set('Authorization', `Bearer ${accessToken}`);
      }
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401 && accessToken) {
        // Attempt silent refresh once
        const refRes = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        if (refRes.ok) {
          const data = await refRes.json();
          setAccessToken(data.accessToken);
          setUser(data.user);
          headers.set('Authorization', `Bearer ${data.accessToken}`);
          return fetch(url, { ...init, headers });
        } else {
          setAccessToken(null);
          setUser(null);
        }
      }
      return res;
    },
    [accessToken]
  );

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setAccessToken(null);
    setUser(null);
    navigate('/');
  }, [navigate]);

  const downloadJobOutput = useCallback(
    async (jobId: string, filename: string, guestToken?: string) => {
      const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      if (guestToken) headers['X-Guest-Token'] = guestToken;
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/download`, { headers });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: 'Download unavailable.' }));
        throw new Error(body.error || 'Download unavailable.');
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename || 'output.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    },
    [accessToken]
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setThemeMode = useCallback((mode: 'light' | 'dark') => {
    setTheme(mode);
  }, []);

  return (
    <AppContext.Provider
      value={{
        route,
        navigate,
        user,
        accessToken,
        authReady,
        setSession,
        logout,
        tools: bootstrap.tools,
        faqs: bootstrap.faqs,
        announcements: bootstrap.announcements,
        siteContent: bootstrap.siteContent,
        retentionMinutes: bootstrap.retentionMinutes,
        hasAdmin: bootstrap.hasAdmin,
        refreshBootstrap,
        theme,
        toggleTheme,
        setThemeMode,
        apiFetch,
        downloadJobOutput,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
