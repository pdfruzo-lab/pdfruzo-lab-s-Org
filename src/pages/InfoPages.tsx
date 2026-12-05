import React, { useState } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';

export function AboutPage() {
  const { siteContent, retentionMinutes, navigate } = useApp();
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-12 space-y-6">
      <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
        About PDF Ruzo
      </h1>
      <p className="text-lg font-medium text-slate-800 dark:text-slate-200">
        {siteContent.about_headline}
      </p>
      <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed">
        {siteContent.about_body}
      </p>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-sm text-slate-600 dark:text-slate-400">
        <p className="font-semibold text-slate-900 dark:text-white">Operational Boundaries</p>
        <p>Default limits are 25 MB per file and 100 pages per job, configurable by administrators. Temporary outputs are automatically purged within {retentionMinutes} minutes.</p>
      </div>
      <button
        type="button"
        onClick={() => navigate('/tools')}
        className="px-5 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold cursor-pointer"
      >
        Explore Tools
      </button>
    </div>
  );
}

export function ContactPage() {
  const { siteContent } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setSuccess(null);
    setError(null);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, subject, message }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not submit message.');
        return;
      }
      setSuccess(data.message);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch {
      setError('Network error.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-12 space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
          Contact Support
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Direct email: {siteContent.contact_email} · {siteContent.contact_hours}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
      >
        {success && (
          <div className="flex items-center gap-2 text-sm text-emerald-600">
            <CheckCircle2 className="h-4 w-4" />
            <span>{success}</span>
          </div>
        )}
        {error && (
          <div role="alert" className="flex items-center gap-2 text-sm text-red-600">
            <AlertCircle className="h-4 w-4" />
            <span>{error}</span>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Subject</label>
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Message</label>
          <textarea
            rows={4}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50 cursor-pointer"
        >
          {loading ? 'Sending...' : 'Send Message'}
        </button>
      </form>
    </div>
  );
}

export function PrivacyPage() {
  const { siteContent, retentionMinutes } = useApp();
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-12 space-y-6">
      <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
        Privacy Notice
      </h1>
      <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed">
        {siteContent.privacy_summary}
      </p>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 text-sm text-slate-600 dark:text-slate-400">
        <p><strong className="text-slate-900 dark:text-white">Where processing happens:</strong> Files are processed directly on the PDF Ruzo server inside isolated random job folders.</p>
        <p><strong className="text-slate-900 dark:text-white">Retention window:</strong> Input uploads are deleted immediately once processing completes. Output files are automatically deleted within {retentionMinutes} minutes (or immediately if you click Delete Temp File).</p>
        <p><strong className="text-slate-900 dark:text-white">What metadata is stored:</strong> Tool key, input filenames, byte sizes, timestamps, and job status. PDF passwords and document contents are never logged or stored in conversion history.</p>
      </div>
    </div>
  );
}

export function TermsPage() {
  const { siteContent } = useApp();
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-12 space-y-6">
      <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
        Terms of Service
      </h1>
      <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed">
        {siteContent.terms_summary}
      </p>
    </div>
  );
}
