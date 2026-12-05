import React, { useState, useEffect, useCallback } from 'react';
import {
  Download,
  Trash2,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  LogOut,
  Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { formatBytes, formatDateTime } from '../lib/format.ts';
import type { ConversionJobRecord } from '../../shared/types.ts';

function RequireSignedIn({ children }: { children: React.ReactNode }) {
  const { user, authReady, navigate } = useApp();
  if (!authReady) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }
  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Sign in required
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Please sign in to access your personal dashboard, history, and settings.
        </p>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="px-5 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold cursor-pointer"
        >
          Go to Sign In
        </button>
      </div>
    );
  }
  return <>{children}</>;
}

export function DashboardPage() {
  const { user, tools, navigate, apiFetch, downloadJobOutput } = useApp();
  const [stats, setStats] = useState<{
    totalJobs: number;
    completedJobs: number;
    failedJobs: number;
    activeOutputs: number;
    totalInputBytes: number;
    totalOutputBytes: number;
  } | null>(null);
  const [recentJobs, setRecentJobs] = useState<ConversionJobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/dashboard');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load dashboard.');
      setStats(data.stats);
      setRecentJobs(data.recentJobs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (user) loadDashboard();
  }, [user, loadDashboard]);

  return (
    <RequireSignedIn>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              Welcome, {user?.displayName}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              {user?.email} · {user?.role === 'admin' ? 'Administrator' : 'Member'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/tools')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 self-start cursor-pointer"
          >
            <span>Open PDF Tools</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {/* Real Metrics Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Jobs</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : stats?.totalJobs ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Successful</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-emerald-600 tabular-nums">
              {loading ? '—' : stats?.completedJobs ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Downloads</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : stats?.activeOutputs ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Processed Input</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : formatBytes(stats?.totalInputBytes)}
            </p>
          </div>
        </div>

        {/* Quick Shortcuts */}
        <div className="space-y-3">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Quick Tool Shortcuts
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {tools
              .filter((t) => t.popular && t.isEnabled)
              .slice(0, 6)
              .map((t) => (
                <button
                  key={t.toolKey}
                  type="button"
                  onClick={() => navigate(`/tools/${t.toolKey}`)}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-600 text-left transition-colors cursor-pointer"
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {t.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {t.category}
                  </p>
                </button>
              ))}
          </div>
        </div>

        {/* Recent Conversions */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Recent Conversions
            </h2>
            <button
              type="button"
              onClick={() => navigate('/history')}
              className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
            >
              View Full History
            </button>
          </div>

          {recentJobs.length === 0 && !loading ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                You haven&apos;t processed any PDF files yet.
              </p>
              <button
                type="button"
                onClick={() => navigate('/tools/merge-pdf')}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
              >
                Run Your First Tool
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-medium">Tool</th>
                    <th className="py-3 px-4 font-medium">Files</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Size</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentJobs.map((job) => (
                    <tr key={job.id}>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {job.toolName || job.toolKey}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                        {job.filenames.join(', ')}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs font-medium">
                        {job.status === 'completed' && job.isDownloadable ? (
                          <span className="text-emerald-600">Ready</span>
                        ) : job.status === 'failed' ? (
                          <span className="text-red-600">Failed</span>
                        ) : (
                          <span className="text-slate-500">Expired</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatBytes(job.outputBytes ?? job.totalInputBytes)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {job.isDownloadable ? (
                          <button
                            type="button"
                            onClick={() =>
                              downloadJobOutput(job.id, job.outputFilename || 'output.pdf')
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Unavailable</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </RequireSignedIn>
  );
}

export function HistoryPage() {
  const { user, tools, apiFetch, downloadJobOutput } = useApp();
  const [items, setItems] = useState<ConversionJobRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [toolFilter, setToolFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pageSize = 12;

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search.trim()) qs.set('q', search.trim());
      if (toolFilter) qs.set('toolKey', toolFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const res = await apiFetch(`/api/history?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load history.');
      setItems(data.items || []);
      setTotal(data.total || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error loading history.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, page, search, toolFilter, statusFilter]);

  useEffect(() => {
    if (user) fetchHistory();
  }, [user, fetchHistory]);

  async function purgeJob(jobId: string) {
    const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobId)}/file`, {
      method: 'DELETE',
    });
    if (res.ok) {
      fetchHistory();
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <RequireSignedIn>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Conversion History
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Only metadata is retained after files expire. Active outputs remain downloadable until expiry or purge.
          </p>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search filenames or tools..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
          </div>
          <select
            value={toolFilter}
            onChange={(e) => {
              setPage(1);
              setToolFilter(e.target.value);
            }}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="">All Tools</option>
            {tools.map((t) => (
              <option key={t.toolKey} value={t.toolKey}>
                {t.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="expired">Expired</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Tool</th>
                <th className="py-3 px-4 font-medium">Input File(s)</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Input / Output</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Loading conversion history...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No matching conversion records.
                  </td>
                </tr>
              ) : (
                items.map((job) => (
                  <tr key={job.id}>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateTime(job.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {job.toolName || job.toolKey}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {job.filenames.join(', ')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs font-medium">
                      {job.isDownloadable ? (
                        <span className="text-emerald-600">Retained</span>
                      ) : job.status === 'failed' ? (
                        <span className="text-red-600">Failed ({job.errorCode})</span>
                      ) : (
                        <span className="text-slate-500">Expired</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatBytes(job.totalInputBytes)} → {formatBytes(job.outputBytes)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                      {job.isDownloadable ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              downloadJobOutput(job.id, job.outputFilename || 'output.pdf')
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => purgeJob(job.id)}
                            title="Delete temporary output now"
                            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">Expired</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
          <span className="tabular-nums">
            Showing page {page} of {totalPages} ({total} total jobs)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </RequireSignedIn>
  );
}

export function ProfilePage() {
  const { user, accessToken, setSession, logout, setThemeMode, apiFetch } = useApp();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [prefTheme, setPrefTheme] = useState<'light' | 'dark'>(user?.preferences.theme || 'light');
  const [autoDelete, setAutoDelete] = useState(Boolean(user?.preferences.autoDeleteAfterDownload));
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  const [delPassword, setDelPassword] = useState('');
  const [delConfirm, setDelConfirm] = useState('');
  const [delErr, setDelErr] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setPrefTheme(user.preferences.theme);
      setAutoDelete(user.preferences.autoDeleteAfterDownload);
    }
  }, [user]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    const res = await apiFetch('/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName,
        preferences: { theme: prefTheme, autoDeleteAfterDownload: autoDelete },
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setProfileErr(data.error || 'Could not update profile.');
      return;
    }
    setSession(accessToken, data.user);
    setThemeMode(prefTheme);
    setProfileMsg('Profile preferences updated.');
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    setPwErr(null);
    const res = await apiFetch('/api/profile/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPwErr(data.error || 'Could not change password.');
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwMsg('Password updated.');
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setDelErr(null);
    const res = await apiFetch('/api/profile/delete-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: delPassword, confirmation: delConfirm }),
    });
    const data = await res.json();
    if (!res.ok) {
      setDelErr(data.error || 'Account deletion failed.');
      return;
    }
    await logout();
  }

  return (
    <RequireSignedIn>
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-10 space-y-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              Profile & Settings
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {user?.email} · Account status: {user?.appStatus}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>

        {/* Profile Form */}
        <form
          onSubmit={saveProfile}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Account Preferences
          </h2>
          {profileMsg && (
            <div className="flex items-center gap-2 text-sm text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
              <span>{profileMsg}</span>
            </div>
          )}
          {profileErr && (
            <div className="flex items-center gap-2 text-sm text-red-600">
              <AlertCircle className="h-4 w-4" />
              <span>{profileErr}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Interface Theme</label>
              <select
                value={prefTheme}
                onChange={(e) => setPrefTheme(e.target.value as 'light' | 'dark')}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="light">Light Mode</option>
                <option value="dark">Dark Mode</option>
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={autoDelete}
                  onChange={(e) => setAutoDelete(e.target.checked)}
                  className="accent-red-600"
                />
                <span>Delete server copy immediately after download</span>
              </label>
            </div>
          </div>

          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-red-600 text-white text-sm font-semibold cursor-pointer"
          >
            Save Preferences
          </button>
        </form>

        {/* Change Password */}
        <form
          onSubmit={changePassword}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Change Password
          </h2>
          {pwMsg && <p className="text-sm text-emerald-600">{pwMsg}</p>}
          {pwErr && <p className="text-sm text-red-600">{pwErr}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Confirm New</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Update Password
          </button>
        </form>

        {/* Delete Account */}
        <form
          onSubmit={deleteAccount}
          className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-red-700 dark:text-red-400">
            Delete Account
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Permanently removes your profile, revokes all sessions, purges retained files, and anonymizes conversion history metadata.
          </p>
          {delErr && <p className="text-sm text-red-600">{delErr}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Current Password</label>
              <input
                type="password"
                required
                value={delPassword}
                onChange={(e) => setDelPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Type DELETE to confirm</label>
              <input
                type="text"
                required
                value={delConfirm}
                onChange={(e) => setDelConfirm(e.target.value)}
                placeholder="DELETE"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
          </div>

          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 cursor-pointer"
          >
            Permanently Delete Account
          </button>
        </form>
      </div>
    </RequireSignedIn>
  );
}
