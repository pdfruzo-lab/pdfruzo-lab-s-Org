import { ArrowRight } from 'lucide-react';
import type { PdfTool } from '../../shared/types.ts';
import { getToolIcon } from '../lib/format.ts';

interface ToolCardProps {
  tool: PdfTool;
  onSelect: (toolKey: string) => void;
}

export function ToolCard({ tool, onSelect }: ToolCardProps) {
  const Icon = getToolIcon(tool.toolKey);

  return (
    <button
      type="button"
      disabled={!tool.isEnabled}
      onClick={() => onSelect(tool.toolKey)}
      className={`group text-left w-full p-5 rounded-xl border transition-colors flex flex-col justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 ${
        tool.isEnabled
          ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 cursor-pointer'
          : 'bg-slate-100/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-65 cursor-not-allowed'
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="h-10 w-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          {tool.isEnabled ? (
            <ArrowRight
              className="h-4 w-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          ) : (
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Disabled
            </span>
          )}
        </div>

        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {tool.name}
          </h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {tool.description}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums pt-2 border-t border-slate-100 dark:border-slate-800/80">
        <span>{tool.category}</span>
        <span aria-hidden="true">·</span>
        <span>Up to {tool.maxFileMb} MB</span>
        <span aria-hidden="true">·</span>
        <span>{tool.maxPages} pages</span>
      </div>
    </button>
  );
}
