import { useState, useMemo } from 'react';
import { Search, ShieldCheck, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ToolCard } from '../components/ToolCard.tsx';

const CATEGORIES = [
  'All',
  'Organize',
  'Optimize',
  'Convert to PDF',
  'Convert from PDF',
  'Edit & Sign',
  'Security',
] as const;

export function HomePage() {
  const { tools, faqs, announcements, retentionMinutes, navigate, user } = useApp();
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);

  const popularTools = useMemo(
    () => tools.filter((t) => t.popular && t.isEnabled).slice(0, 6),
    [tools]
  );

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tools.filter((t) => {
      const matchesCat = activeCategory === 'All' || t.category === activeCategory;
      const matchesQ =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q);
      return matchesCat && matchesQ;
    });
  }, [tools, search, activeCategory]);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-16">
      {/* Published Announcements */}
      {announcements.length > 0 && (
        <section aria-label="Announcements" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {announcements[0].title}
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {announcements[0].body}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/privacy')}
              className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
            >
              Read Privacy Notice
            </button>
          </div>
        </section>
      )}

      {/* Hero Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-sm font-medium text-red-600 dark:text-red-400">
            Your All-in-One PDF Solution
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.1] max-w-2xl text-balance">
            Every essential PDF tool, processed cleanly on our own server.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
            Merge, split, compress, organize, protect, and convert PDFs to Word, Excel, PowerPoint, or images without third-party document exposure.
          </p>

          {/* Tool Search Bar */}
          <div className="max-w-xl">
            <label htmlFor="home-tool-search" className="sr-only">
              Search PDF tools
            </label>
            <div className="relative flex items-center">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 pointer-events-none" aria-hidden="true" />
              <input
                id="home-tool-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tools (e.g. merge, compress, unlock, word)..."
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="button"
              onClick={() => navigate('/tools')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition-colors cursor-pointer"
            >
              <span>Browse All Tools</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => navigate('/signup')}
                className="inline-flex items-center px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
              >
                Create Free Account
              </button>
            )}
          </div>
        </div>

        {/* Quick Popular Shortcuts Panel */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Popular Workflows
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {tools.filter((t) => t.isEnabled).length} active tools
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {popularTools.map((tool) => (
              <button
                key={tool.toolKey}
                type="button"
                onClick={() => navigate(`/tools/${tool.toolKey}`)}
                className="w-full py-3 flex items-center justify-between gap-3 text-left hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {tool.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {tool.category} · Max {tool.maxFileMb} MB
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Filterable Tools Directory */}
      <section className="space-y-6" aria-labelledby="tools-heading">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 id="tools-heading" className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Complete PDF Toolkit
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Select a tool to upload documents, configure options, and download validated results.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeCategory === cat
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {filteredTools.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No PDF tools match your search criteria.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setActiveCategory('All');
              }}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTools.map((tool) => (
              <ToolCard
                key={tool.toolKey}
                tool={tool}
                onSelect={(key) => navigate(`/tools/${key}`)}
              />
            ))}
          </div>
        )}
      </section>

      {/* How It Works */}
      <section className="space-y-6 border-t border-slate-200 dark:border-slate-800 pt-12">
        <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          How PDF Ruzo Works
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="space-y-2">
            <p className="font-mono text-xs font-semibold text-red-600 dark:text-red-400">
              01. Upload & Validate
            </p>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Server-side signature & limit checks
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Every uploaded file is verified for format signature, parseability, file size, and page bounds inside an isolated job workspace.
            </p>
          </div>
          <div className="space-y-2">
            <p className="font-mono text-xs font-semibold text-red-600 dark:text-red-400">
              02. Local Processing
            </p>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              No external conversion APIs
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Documents are processed directly on the PDF Ruzo server using calibrated PDF and office libraries, with inputs removed immediately afterward.
            </p>
          </div>
          <div className="space-y-2">
            <p className="font-mono text-xs font-semibold text-red-600 dark:text-red-400">
              03. Verified Download & Auto-Purge
            </p>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Authorized access with automatic expiry
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Outputs are verified before delivery, isolated to your account or guest token, and automatically erased within {retentionMinutes} minutes.
            </p>
          </div>
        </div>
      </section>

      {/* Privacy & Security Notice */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-display font-semibold text-lg">
            <ShieldCheck className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
            <h2>Document Privacy & Temporary Retention</h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            PDF Ruzo never logs PDF passwords, extracted text, or file contents in history. Uploaded inputs are deleted immediately once processing finishes, and output downloads expire automatically after {retentionMinutes} minutes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/privacy')}
          className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          View Privacy Policy
        </button>
      </section>

      {/* FAQ Preview */}
      {faqs.length > 0 && (
        <section className="space-y-5" aria-labelledby="faq-heading">
          <h2 id="faq-heading" className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Frequently Asked Questions
          </h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
            {faqs.map((faq) => {
              const isOpen = openFaqId === faq.id;
              return (
                <div key={faq.id} className="py-4">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    className="w-full flex items-center justify-between gap-4 text-left font-medium text-slate-900 dark:text-white cursor-pointer"
                  >
                    <span className="text-sm sm:text-base">{faq.question}</span>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                  {isOpen && (
                    <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
                      {faq.answer}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
