import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';

export function Navbar() {
  const { route, navigate, user, hasAdmin } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { label: 'Home', to: '/' },
    { label: 'All Tools', to: '/tools' },
    ...(user ? [{ label: 'Dashboard', to: '/dashboard' }, { label: 'History', to: '/history' }] : [{ label: 'Privacy', to: '/privacy' }, { label: 'About', to: '/about' }]),
    ...(user?.role === 'admin' ? [{ label: 'Admin', to: '/admin' }] : !hasAdmin ? [{ label: 'Admin Setup', to: '/admin-setup' }] : []),
  ];

  const handleNav = (to: string) => {
    setMobileOpen(false);
    navigate(to);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 py-3.5">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => handleNav('/')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 cursor-pointer"
        >
          PDF Ruzo
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300" aria-label="Main navigation">
          {navLinks.map((link) => {
            const active =
              link.to === '/'
                ? route === '/'
                : route === link.to || route.startsWith(link.to + '/');
            return (
              <button
                key={link.to}
                type="button"
                onClick={() => handleNav(link.to)}
                className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 ${
                  active
                    ? 'text-slate-900 dark:text-white border-b-2 border-red-600'
                    : 'hover:text-slate-900 dark:hover:text-white border-b-2 border-transparent'
                }`}
              >
                {link.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => handleNav('/profile')}
              className="hidden md:inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-red-600 rounded-lg hover:bg-slate-800 dark:hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
            >
              {user.displayName}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('/login')}
              className="hidden md:inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden inline-flex items-center justify-center h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-4 space-y-2">
          {navLinks.map((link) => (
            <button
              key={link.to}
              type="button"
              onClick={() => handleNav(link.to)}
              className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900"
            >
              {link.label}
            </button>
          ))}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            {user ? (
              <button
                type="button"
                onClick={() => handleNav('/profile')}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 dark:bg-red-600 rounded-lg"
              >
                Account: {user.displayName}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleNav('/login')}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-red-600 rounded-lg"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
