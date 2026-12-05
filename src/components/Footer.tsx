import { Sun, Moon } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';

export function Footer() {
  const { navigate, siteContent, theme, toggleTheme, hasAdmin, user } = useApp();

  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 mt-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-1.5">
            <p className="font-display text-base font-bold text-slate-900 dark:text-white">
              PDF Ruzo
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
              {siteContent.footer_note || 'Your All-in-One PDF Solution.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-600 dark:text-slate-400">
            <button type="button" onClick={() => navigate('/tools')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Tools
            </button>
            <button type="button" onClick={() => navigate('/about')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              About
            </button>
            <button type="button" onClick={() => navigate('/contact')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Contact
            </button>
            <button type="button" onClick={() => navigate('/privacy')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Privacy
            </button>
            <button type="button" onClick={() => navigate('/terms')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Terms
            </button>
            {(!hasAdmin || user?.role === 'admin') && (
              <button
                type="button"
                onClick={() => navigate(user?.role === 'admin' ? '/admin' : '/admin-setup')}
                className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {user?.role === 'admin' ? 'Admin Panel' : 'Admin Setup'}
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
