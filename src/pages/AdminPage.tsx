import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  Users,
  Wrench,
  BarChart3,
  MessageSquare,
  FileEdit,
  ClipboardList,
  Activity,
  Plus,
  Trash2,
  Settings,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { formatBytes, formatDateTime } from '../lib/format.ts';
import type {
  UserProfile,
  PdfTool,
  FaqItem,
  AnnouncementItem,
  AdminAuditLogItem,
  DependencyStatus,
  SiteContentMap,
} from '../../shared/types.ts';

type AdminTab = 'overview' | 'users' | 'tools' | 'analytics' | 'faqs' | 'content' | 'settings' | 'audit';

export function AdminPage() {
  const { user, authReady, navigate, apiFetch, siteContent, refreshBootstrap, hasAdmin } = useApp();
  const [tab, setTab] = useState<AdminTab>('overview');

  if (!authReady) {
    return <div className="mx-auto max-w-6xl px-4 py-12 text-sm text-slate-500">Checking credentials...</div>;
  }

  if (!user || user.role !== 'admin') {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center space-y-4">
        <ShieldAlert className="h-8 w-8 text-red-600 mx-auto" />
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Administrator Access Required
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          This area is protected by server-side role verification.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          {!hasAdmin && (
            <button
              type="button"
              onClick={() => navigate('/admin-setup')}
              className="px-5 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold cursor-pointer"
            >
              Complete Admin Setup
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
          >
            Return Home
          </button>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'tools', label: 'PDF Tools', icon: Wrench },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'faqs', label: 'FAQs & Notices', icon: MessageSquare },
    { id: 'content', label: 'Site Content', icon: FileEdit },
    { id: 'settings', label: 'Settings & Inbox', icon: Settings },
    { id: 'audit', label: 'Audit Log', icon: ClipboardList },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Admin Console
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Signed in as verified administrator {user.email}
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === t.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'overview' && <AdminOverviewTab apiFetch={apiFetch} />}
      {tab === 'users' && <AdminUsersTab apiFetch={apiFetch} currentUserId={user.id} />}
      {tab === 'tools' && <AdminToolsTab apiFetch={apiFetch} refreshBootstrap={refreshBootstrap} />}
      {tab === 'analytics' && <AdminAnalyticsTab apiFetch={apiFetch} />}
      {tab === 'faqs' && <AdminFaqsTab apiFetch={apiFetch} refreshBootstrap={refreshBootstrap} />}
      {tab === 'content' && (
        <AdminContentTab
          apiFetch={apiFetch}
          initialContent={siteContent}
          refreshBootstrap={refreshBootstrap}
        />
      )}
      {tab === 'settings' && <AdminSettingsTab apiFetch={apiFetch} />}
      {tab === 'audit' && <AdminAuditTab apiFetch={apiFetch} />}
    </div>
  );
}

function AdminOverviewTab({ apiFetch }: { apiFetch: (u: string, i?: RequestInit) => Promise<Response> }) {
  const [data, setData] = useState<{
    userStats: Record<string, number>;
    jobStats: Record<string, number>;
    toolUsage: Array<{ toolKey: string; toolName: string; count: number }>;
    recentJobs: Array<{
      id: string;
      toolKey: string;
      toolName: string;
      status: string;
      totalInputBytes: number;
      createdAt: string;
      isRegisteredUser: number;
    }>;
    dependencies: DependencyStatus[];
  } | null>(null);

  useEffect(() => {
    apiFetch('/api/admin/overview')
      .then((r) => r.json())
      .then((d) => setData(d))
      .catch(() => null);
  }, [apiFetch]);

  if (!data) return <p className="text-sm text-slate-500 py-8">Loading overview metrics...</p>;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Registered Users</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {data.userStats.totalUsers || 0}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {data.userStats.activeUsers || 0} active · {data.userStats.suspendedUsers || 0} suspended
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Total Jobs</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {data.jobStats.totalJobs || 0}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {data.jobStats.succeededJobs || 0} succeeded · {data.jobStats.failedJobs || 0} failed
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Retained Temp Outputs</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {data.jobStats.activeOutputs || 0}
          </p>
          <p className="text-xs text-slate-500 mt-1">Auto-expire within 60m</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Volume Processed</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {formatBytes(data.jobStats.totalInputBytes || 0)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Actual database aggregate</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Dependency Health */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display text-base font-semibold">Engine Dependency Health</h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {data.dependencies.map((dep) => (
              <div key={dep.name} className="py-2.5 flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-slate-900 dark:text-white">{dep.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{dep.purpose}</p>
                </div>
                <span
                  className={`text-xs font-mono whitespace-nowrap shrink-0 ${
                    dep.available ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  {dep.available ? `Ready (${dep.version})` : dep.version}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display text-base font-semibold">Recent Job Metadata</h2>
          {data.recentJobs.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No jobs recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {data.recentJobs.map((j) => (
                <div key={j.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white">
                      {j.toolName}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {formatDateTime(j.createdAt)} · {j.isRegisteredUser ? 'User' : 'Guest'}
                    </p>
                  </div>
                  <div className="text-right font-mono text-xs tabular-nums">
                    <p className={j.status === 'failed' ? 'text-red-600' : 'text-emerald-600'}>
                      {j.status}
                    </p>
                    <p className="text-slate-500">{formatBytes(j.totalInputBytes)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AdminUsersTab({
  apiFetch,
  currentUserId,
}: {
  apiFetch: (u: string, i?: RequestInit) => Promise<Response>;
  currentUserId: string;
}) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ q: search });
    const res = await apiFetch(`/api/admin/users?${qs.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setUsers(data.items || []);
    }
    setLoading(false);
  }, [apiFetch, search]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  async function toggleStatus(u: UserProfile) {
    const nextStatus = u.appStatus === 'active' ? 'suspended' : 'active';
    const res = await apiFetch(`/api/admin/users/${encodeURIComponent(u.id)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appStatus: nextStatus }),
    });
    if (res.ok) loadUsers();
  }

  return (
    <div className="space-y-4">
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search users by name or email..."
        className="w-full max-w-sm px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
      />

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <tr>
              <th className="py-3 px-4 font-medium">User</th>
              <th className="py-3 px-4 font-medium">Role</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium">Joined</th>
              <th className="py-3 px-4 font-medium text-right">Access</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-slate-500">
                  Loading users...
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-900 dark:text-white">{u.displayName}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="py-3 px-4 text-xs font-mono">{u.role}</td>
                  <td className="py-3 px-4 text-xs font-medium">
                    <span className={u.appStatus === 'active' ? 'text-emerald-600' : 'text-red-600'}>
                      {u.appStatus}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs font-mono text-slate-500 tabular-nums">
                    {formatDateTime(u.createdAt)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {u.id !== currentUserId ? (
                      <button
                        type="button"
                        onClick={() => toggleStatus(u)}
                        className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {u.appStatus === 'active' ? 'Suspend' : 'Reactivate'}
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Current Admin</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminToolsTab({
  apiFetch,
  refreshBootstrap,
}: {
  apiFetch: (u: string, i?: RequestInit) => Promise<Response>;
  refreshBootstrap: () => Promise<void>;
}) {
  const [tools, setTools] = useState<PdfTool[]>([]);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch('/api/admin/tools');
    if (res.ok) {
      const data = await res.json();
      setTools(data.tools || []);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  async function updateTool(tool: PdfTool, patch: Partial<PdfTool>) {
    setSavingKey(tool.toolKey);
    const res = await apiFetch(`/api/admin/tools/${encodeURIComponent(tool.toolKey)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await load();
      await refreshBootstrap();
    }
    setSavingKey(null);
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
          <tr>
            <th className="py-3 px-4 font-medium">Tool</th>
            <th className="py-3 px-4 font-medium">Category</th>
            <th className="py-3 px-4 font-medium">Max MB</th>
            <th className="py-3 px-4 font-medium">Max Pages</th>
            <th className="py-3 px-4 font-medium text-right">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {tools.map((t) => (
            <tr key={t.toolKey}>
              <td className="py-3 px-4">
                <p className="font-medium text-slate-900 dark:text-white">{t.name}</p>
                <p className="text-xs text-slate-500 max-w-md truncate">{t.description}</p>
              </td>
              <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{t.category}</td>
              <td className="py-3 px-4">
                <input
                  type="number"
                  min={1}
                  max={200}
                  defaultValue={t.maxFileMb}
                  onBlur={(e) => {
                    const val = Number(e.target.value);
                    if (val && val !== t.maxFileMb) updateTool(t, { maxFileMb: val });
                  }}
                  className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs tabular-nums"
                />
              </td>
              <td className="py-3 px-4">
                <input
                  type="number"
                  min={1}
                  max={1000}
                  defaultValue={t.maxPages}
                  onBlur={(e) => {
                    const val = Number(e.target.value);
                    if (val && val !== t.maxPages) updateTool(t, { maxPages: val });
                  }}
                  className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs tabular-nums"
                />
              </td>
              <td className="py-3 px-4 text-right">
                <button
                  type="button"
                  disabled={savingKey === t.toolKey}
                  onClick={() => updateTool(t, { isEnabled: !t.isEnabled })}
                  className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                    t.isEnabled
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-100 text-slate-600 border border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
                >
                  {t.isEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AdminAnalyticsTab({ apiFetch }: { apiFetch: (u: string, i?: RequestInit) => Promise<Response> }) {
  const { tools } = useApp();
  const [days, setDays] = useState(14);
  const [toolKey, setToolKey] = useState('');
  const [status, setStatus] = useState('');
  const [analytics, setAnalytics] = useState<{
    daily: Array<{ day: string; total: number; success: number; failed: number }>;
    byTool: Array<{ toolKey: string; toolName: string; total: number; success: number; failed: number }>;
  } | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams({ days: String(days) });
    if (toolKey) qs.set('toolKey', toolKey);
    if (status) qs.set('status', status);
    apiFetch(`/api/admin/analytics?${qs.toString()}`)
      .then((r) => r.json())
      .then((d) => setAnalytics(d))
      .catch(() => null);
  }, [apiFetch, days, toolKey, status]);

  const maxDaily = Math.max(1, ...(analytics?.daily.map((d) => d.total) || [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          <option value={7}>Last 7 days</option>
          <option value={14}>Last 14 days</option>
          <option value={30}>Last 30 days</option>
        </select>
        <select
          value={toolKey}
          onChange={(e) => setToolKey(e.target.value)}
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
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="expired">Expired</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="font-display text-base font-semibold">Daily Job Volume</h2>
          {!analytics || analytics.daily.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No jobs recorded for this filter window.</p>
          ) : (
            <div className="space-y-2.5">
              {analytics.daily.map((d) => (
                <div key={d.day} className="space-y-1">
                  <div className="flex justify-between text-xs font-mono tabular-nums">
                    <span>{d.day}</span>
                    <span>{d.total} jobs ({d.success} ok · {d.failed} fail)</span>
                  </div>
                  <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-red-600 rounded"
                      style={{ width: `${Math.round((d.total / maxDaily) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="font-display text-base font-semibold">Breakdown by Tool</h2>
          {!analytics || analytics.byTool.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No tool usage data for this filter window.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {analytics.byTool.map((row) => (
                <div key={row.toolKey} className="py-2.5 flex items-center justify-between">
                  <span className="font-medium">{row.toolName}</span>
                  <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                    {row.total} total · {row.success} ok · {row.failed} fail
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AdminFaqsTab({
  apiFetch,
  refreshBootstrap,
}: {
  apiFetch: (u: string, i?: RequestInit) => Promise<Response>;
  refreshBootstrap: () => Promise<void>;
}) {
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [q, setQ] = useState('');
  const [a, setA] = useState('');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  const loadAll = useCallback(async () => {
    const [fRes, aRes] = await Promise.all([
      apiFetch('/api/admin/faqs'),
      apiFetch('/api/admin/announcements'),
    ]);
    if (fRes.ok) setFaqs((await fRes.json()).faqs || []);
    if (aRes.ok) setAnnouncements((await aRes.json()).announcements || []);
  }, [apiFetch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function addFaq(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch('/api/admin/faqs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, answer: a, sortOrder: faqs.length + 1 }),
    });
    if (res.ok) {
      setQ('');
      setA('');
      await loadAll();
      await refreshBootstrap();
    }
  }

  async function toggleFaq(item: FaqItem) {
    await apiFetch(`/api/admin/faqs/${encodeURIComponent(item.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isPublished: !item.isPublished }),
    });
    await loadAll();
    await refreshBootstrap();
  }

  async function deleteFaq(id: string) {
    await apiFetch(`/api/admin/faqs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadAll();
    await refreshBootstrap();
  }

  async function addAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch('/api/admin/announcements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: annTitle, body: annBody, status: 'published' }),
    });
    if (res.ok) {
      setAnnTitle('');
      setAnnBody('');
      await loadAll();
      await refreshBootstrap();
    }
  }

  async function deleteAnnouncement(id: string) {
    await apiFetch(`/api/admin/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadAll();
    await refreshBootstrap();
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* FAQs */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <h2 className="font-display text-base font-semibold">FAQ Management</h2>
        <form onSubmit={addFaq} className="space-y-2.5">
          <input
            type="text"
            required
            placeholder="FAQ Question"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <textarea
            rows={2}
            required
            placeholder="FAQ Answer"
            value={a}
            onChange={(e) => setA(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <button type="submit" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer">
            <Plus className="h-3.5 w-3.5" />
            <span>Add FAQ</span>
          </button>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {faqs.map((item) => (
            <div key={item.id} className="py-3 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-medium">{item.question}</p>
                <p className="text-xs text-slate-500 line-clamp-2">{item.answer}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleFaq(item)}
                  className="text-xs font-semibold underline cursor-pointer"
                >
                  {item.isPublished ? 'Unpublish' : 'Publish'}
                </button>
                <button
                  type="button"
                  onClick={() => deleteFaq(item.id)}
                  className="text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Announcements */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <h2 className="font-display text-base font-semibold">Announcements</h2>
        <form onSubmit={addAnnouncement} className="space-y-2.5">
          <input
            type="text"
            required
            placeholder="Announcement Title"
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <textarea
            rows={2}
            required
            placeholder="Announcement Message"
            value={annBody}
            onChange={(e) => setAnnBody(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <button type="submit" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer">
            <Plus className="h-3.5 w-3.5" />
            <span>Publish Notice</span>
          </button>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {announcements.map((ann) => (
            <div key={ann.id} className="py-3 flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium">{ann.title}</p>
                <p className="text-xs text-slate-500">{ann.body}</p>
              </div>
              <button
                type="button"
                onClick={() => deleteAnnouncement(ann.id)}
                className="text-red-600 cursor-pointer shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AdminContentTab({
  apiFetch,
  initialContent,
  refreshBootstrap,
}: {
  apiFetch: (u: string, i?: RequestInit) => Promise<Response>;
  initialContent: SiteContentMap;
  refreshBootstrap: () => Promise<void>;
}) {
  const [form, setForm] = useState<SiteContentMap>(initialContent);
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    const res = await apiFetch('/api/admin/content', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    if (res.ok) {
      await refreshBootstrap();
      setSaved(true);
    }
  }

  return (
    <form
      onSubmit={save}
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 max-w-3xl"
    >
      <h2 className="font-display text-lg font-semibold">Website Copy & Legal Summaries</h2>
      {saved && <p className="text-sm text-emerald-600">Website content updated.</p>}
      {(
        [
          ['about_headline', 'About Headline'],
          ['about_body', 'About Body'],
          ['contact_email', 'Contact Email'],
          ['contact_hours', 'Support Hours'],
          ['privacy_summary', 'Privacy Notice'],
          ['terms_summary', 'Terms Summary'],
          ['footer_note', 'Footer Note'],
        ] as Array<[keyof SiteContentMap, string]>
      ).map(([k, label]) => (
        <div key={k}>
          <label className="block text-xs font-semibold mb-1">{label}</label>
          <textarea
            rows={k === 'about_body' || k === 'privacy_summary' || k === 'terms_summary' ? 3 : 2}
            value={form[k] || ''}
            onChange={(e) => setForm((prev) => ({ ...prev, [k]: e.target.value }))}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>
      ))}
      <button type="submit" className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold cursor-pointer">
        Save Content
      </button>
    </form>
  );
}

function AdminAuditTab({ apiFetch }: { apiFetch: (u: string, i?: RequestInit) => Promise<Response> }) {
  const [logs, setLogs] = useState<AdminAuditLogItem[]>([]);
  useEffect(() => {
    apiFetch('/api/admin/audit-logs')
      .then((r) => r.json())
      .then((d) => setLogs(d.logs || []))
      .catch(() => null);
  }, [apiFetch]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
          <tr>
            <th className="py-3 px-4 font-medium">Timestamp</th>
            <th className="py-3 px-4 font-medium">Admin</th>
            <th className="py-3 px-4 font-medium">Action</th>
            <th className="py-3 px-4 font-medium">Target</th>
            <th className="py-3 px-4 font-medium">Safe Details</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {logs.length === 0 ? (
            <tr>
              <td colSpan={5} className="py-6 text-center text-slate-500">
                No audit entries logged yet.
              </td>
            </tr>
          ) : (
            logs.map((l) => (
              <tr key={l.id}>
                <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                  {formatDateTime(l.createdAt)}
                </td>
                <td className="py-3 px-4 text-xs">{l.adminEmail}</td>
                <td className="py-3 px-4 font-mono text-xs font-semibold">{l.action}</td>
                <td className="py-3 px-4 font-mono text-xs">{l.targetType}:{l.targetId}</td>
                <td className="py-3 px-4 font-mono text-xs text-slate-500 max-w-xs truncate">
                  {l.safeDetailsJson}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function AdminSettingsTab({ apiFetch }: { apiFetch: (u: string, i?: RequestInit) => Promise<Response> }) {
  const { retentionMinutes } = useApp();
  const [messages, setMessages] = useState<
    Array<{ id: string; name: string; email: string; subject: string; message: string; created_at: string }>
  >([]);

  useEffect(() => {
    apiFetch('/api/admin/contact-messages')
      .then((r) => r.json())
      .then((d) => setMessages(d.messages || []))
      .catch(() => null);
  }, [apiFetch]);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
        <h2 className="font-display text-lg font-semibold">Runtime & Retention Settings</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Temporary file retention window: <span className="font-mono font-semibold text-slate-900 dark:text-white">{retentionMinutes} minutes</span> (configured via <span className="font-mono">JOB_RETENTION_MINUTES</span>).
        </p>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Private job storage is isolated outside public static directories and cleaned automatically every 60 seconds after expiry.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="font-display text-lg font-semibold">Contact Messages Inbox ({messages.length})</h2>
        {messages.length === 0 ? (
          <p className="text-sm text-slate-500">No contact inquiries received yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {messages.map((m) => (
              <div key={m.id} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{m.subject}</p>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">{formatDateTime(m.created_at)}</span>
                </div>
                <p className="text-xs text-slate-500">{m.name} ({m.email})</p>
                <p className="text-sm text-slate-700 dark:text-slate-300 pt-1">{m.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
