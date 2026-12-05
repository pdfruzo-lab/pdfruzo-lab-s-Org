import React, { useState, useEffect, useRef } from 'react';
import {
  Upload,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Trash2,
  RotateCw,
  Download,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Info,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { formatBytes, getToolIcon } from '../lib/format.ts';
import type { ConversionJobRecord } from '../../shared/types.ts';

type ProcessingStage =
  | 'idle'
  | 'uploading'
  | 'validating'
  | 'processing'
  | 'preparing'
  | 'complete'
  | 'failed';

interface OrganizePageItem {
  pageNumber: number;
  dataUrl: string;
  rotate: number;
  deleted: boolean;
}

export function ToolDetailPage({ toolKey }: { toolKey: string }) {
  const { tools, navigate, accessToken, retentionMinutes, downloadJobOutput } = useApp();
  const tool = tools.find((t) => t.toolKey === toolKey);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const [stage, setStage] = useState<ProcessingStage>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [completedJob, setCompletedJob] = useState<ConversionJobRecord | null>(null);
  const [guestToken, setGuestToken] = useState<string | undefined>(undefined);
  const [purged, setPurged] = useState(false);

  // Tool-specific options state
  const [splitMode, setSplitMode] = useState<'every-page' | 'ranges' | 'fixed-chunk'>('every-page');
  const [splitRanges, setSplitRanges] = useState('1-2, 3-4');
  const [splitChunkSize, setSplitChunkSize] = useState(2);

  const [compressPreset, setCompressPreset] = useState<'screen' | 'ebook' | 'printer'>('ebook');

  const [imgFormat, setImgFormat] = useState<'png' | 'jpg'>('png');
  const [imgDpi, setImgDpi] = useState<72 | 150 | 300>(150);
  const [pageRanges, setPageRanges] = useState('');

  const [imgPageSize, setImgPageSize] = useState<'a4' | 'letter' | 'fit'>('a4');
  const [imgOrientation, setImgOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [imgMargin, setImgMargin] = useState<'none' | 'small' | 'medium'>('small');

  const [rotateAngle, setRotateAngle] = useState<90 | 180 | 270>(90);

  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmPosition, setWmPosition] = useState('center');
  const [wmOpacity, setWmOpacity] = useState(0.3);
  const [wmFontSize, setWmFontSize] = useState(42);
  const [wmRotation, setWmRotation] = useState(45);
  const [wmColor, setWmColor] = useState('#dc2626');

  const [pnPosition, setPnPosition] = useState('bottom-center');
  const [pnFormat, setPnFormat] = useState('1 of N');
  const [pnStart, setPnStart] = useState(1);
  const [pnMargin, setPnMargin] = useState(20);
  const [pnFontSize, setPnFontSize] = useState(11);

  const [extractMode, setExtractMode] = useState<'single' | 'separate'>('single');

  const [pptxMode, setPptxMode] = useState<'image-fidelity' | 'extracted-text'>('image-fidelity');
  const [includePageHeaders, setIncludePageHeaders] = useState(true);

  const [pdfPassword, setPdfPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(true);
  const [allowModify, setAllowModify] = useState(false);

  // Organize PDF thumbnails
  const [orgPages, setOrgPages] = useState<OrganizePageItem[]>([]);
  const [orgLoading, setOrgLoading] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Metadata Editor
  const [metaTitle, setMetaTitle] = useState('');
  const [metaAuthor, setMetaAuthor] = useState('');
  const [metaSubject, setMetaSubject] = useState('');
  const [metaKeywords, setMetaKeywords] = useState('');
  const [metaLoading, setMetaLoading] = useState(false);

  // Edit PDF annotations
  const [editsList, setEditsList] = useState<
    Array<{
      id: string;
      type: 'text' | 'box';
      pageNumber: number;
      xPct: number;
      yPct: number;
      text: string;
      fontSize: number;
      widthPct: number;
      heightPct: number;
      color: string;
      opacity: number;
    }>
  >([
    {
      id: 'edit-1',
      type: 'text',
      pageNumber: 1,
      xPct: 10,
      yPct: 12,
      text: 'Reviewed',
      fontSize: 16,
      widthPct: 25,
      heightPct: 5,
      color: '#dc2626',
      opacity: 0.45,
    },
  ]);

  // Sign PDF canvas & typed signature
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sigDrawingRef = useRef(false);
  const [sigMode, setSigMode] = useState<'draw' | 'type'>('draw');
  const [sigTypedName, setSigTypedName] = useState('');
  const [sigPage, setSigPage] = useState(1);
  const [sigPlacement, setSigPlacement] = useState<'bottom-right' | 'bottom-left' | 'bottom-center' | 'center'>('bottom-right');
  const [sigWidthPct, setSigWidthPct] = useState(26);
  const [sigHasInk, setSigHasInk] = useState(false);

  useEffect(() => {
    resetAll();
  }, [toolKey]);

  function resetAll() {
    setFiles([]);
    setStage('idle');
    setErrorMsg(null);
    setErrorCode(null);
    setCompletedJob(null);
    setGuestToken(undefined);
    setPurged(false);
    setOrgPages([]);
    setPdfPassword('');
    setConfirmDeleteOpen(false);
    setSigHasInk(false);
    if (sigCanvasRef.current) {
      const ctx = sigCanvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, sigCanvasRef.current.width, sigCanvasRef.current.height);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function inspectAfterUpload(selected: File[]) {
    if (selected.length === 0) return;
    if (toolKey === 'organize-pdf') {
      setOrgLoading(true);
      setErrorMsg(null);
      try {
        const fd = new FormData();
        fd.append('files', selected[0]);
        const res = await fetch('/api/tools/preview-pages', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) {
          setErrorCode(data.errorCode || 'PROCESSING_FAILED');
          setErrorMsg(data.error || 'Could not load PDF page previews.');
          setOrgPages([]);
        } else {
          setOrgPages(
            (data.thumbnails || []).map((t: { pageNumber: number; dataUrl: string }) => ({
              pageNumber: t.pageNumber,
              dataUrl: t.dataUrl,
              rotate: 0,
              deleted: false,
            }))
          );
        }
      } catch {
        setErrorMsg('Failed to render page previews.');
      } finally {
        setOrgLoading(false);
      }
    } else if (toolKey === 'pdf-metadata') {
      setMetaLoading(true);
      try {
        const fd = new FormData();
        fd.append('files', selected[0]);
        const res = await fetch('/api/tools/inspect-metadata', { method: 'POST', body: fd });
        const data = await res.json();
        if (res.ok) {
          setMetaTitle(data.title || '');
          setMetaAuthor(data.author || '');
          setMetaSubject(data.subject || '');
          setMetaKeywords(data.keywords || '');
        }
      } catch {
        // ignore pre-inspect failure
      } finally {
        setMetaLoading(false);
      }
    }
  }

  function handleAddFiles(incoming: FileList | null) {
    if (!incoming || !tool) return;
    const list = Array.from(incoming);
    setErrorMsg(null);
    setErrorCode(null);
    setCompletedJob(null);
    setStage('idle');

    if (tool.multiFile) {
      setFiles((prev) => [...prev, ...list]);
    } else {
      const single = [list[0]];
      setFiles(single);
      inspectAfterUpload(single);
    }
  }

  function moveFile(index: number, delta: number) {
    setFiles((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    if (!tool?.multiFile) {
      setOrgPages([]);
    }
  }

  function moveOrgPage(index: number, delta: number) {
    setOrgPages((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function rotateOrgPage(index: number) {
    setOrgPages((prev) =>
      prev.map((p, i) => (i === index ? { ...p, rotate: (p.rotate + 90) % 360 } : p))
    );
  }

  function toggleDeleteOrgPage(index: number) {
    setOrgPages((prev) =>
      prev.map((p, i) => (i === index ? { ...p, deleted: !p.deleted } : p))
    );
  }

  function buildOptionsPayload(): Record<string, unknown> {
    switch (toolKey) {
      case 'split-pdf':
        return { mode: splitMode, ranges: splitRanges, chunkSize: splitChunkSize };
      case 'compress-pdf':
        return { preset: compressPreset };
      case 'pdf-to-images':
        return { format: imgFormat, dpi: imgDpi, ranges: pageRanges };
      case 'images-to-pdf':
        return { pageSize: imgPageSize, orientation: imgOrientation, margin: imgMargin };
      case 'rotate-pdf':
        return { angle: rotateAngle, ranges: pageRanges };
      case 'watermark-pdf':
        return {
          text: wmText,
          position: wmPosition,
          opacity: wmOpacity,
          fontSize: wmFontSize,
          rotation: wmRotation,
          color: wmColor,
          ranges: pageRanges,
        };
      case 'add-page-numbers':
        return {
          position: pnPosition,
          format: pnFormat,
          startNumber: pnStart,
          margin: pnMargin,
          fontSize: pnFontSize,
          ranges: pageRanges,
        };
      case 'extract-pages':
        return { ranges: pageRanges, outputMode: extractMode };
      case 'organize-pdf':
        return {
          pagePlan: orgPages
            .filter((p) => !p.deleted)
            .map((p) => ({ pageNumber: p.pageNumber, rotate: p.rotate })),
        };
      case 'protect-pdf':
        return { password: pdfPassword, allowPrint, allowCopy, allowModify };
      case 'unlock-pdf':
        return { password: pdfPassword };
      case 'pdf-to-pptx':
        return { mode: pptxMode };
      case 'pdf-to-text':
        return { includePageHeaders };
      case 'pdf-metadata':
        return {
          title: metaTitle,
          author: metaAuthor,
          subject: metaSubject,
          keywords: metaKeywords,
        };
      case 'edit-pdf':
        return { edits: editsList };
      case 'sign-pdf': {
        let signatureDataUrl = '';
        if (sigMode === 'draw' && sigCanvasRef.current && sigHasInk) {
          signatureDataUrl = sigCanvasRef.current.toDataURL('image/png');
        } else if (sigMode === 'type' && sigTypedName.trim()) {
          const c = document.createElement('canvas');
          c.width = 480;
          c.height = 140;
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#0f172a';
            ctx.font = 'italic 54px Georgia, serif';
            ctx.textBaseline = 'middle';
            ctx.fillText(sigTypedName.trim().slice(0, 32), 20, 72);
            signatureDataUrl = c.toDataURL('image/png');
          }
        }
        return {
          signatureDataUrl,
          pageNumber: sigPage,
          placement: sigPlacement,
          widthPct: sigWidthPct,
        };
      }
      default:
        return {};
    }
  }

  async function executeProcess(bypassDeleteConfirm = false) {
    if (!tool) return;
    setErrorMsg(null);
    setErrorCode(null);

    if (files.length === 0) {
      setErrorMsg('Please select at least one file to process.');
      return;
    }
    if (toolKey === 'merge-pdf' && files.length < 2) {
      setErrorMsg('Merge PDF requires at least 2 PDF files.');
      return;
    }
    if (toolKey === 'organize-pdf') {
      const kept = orgPages.filter((p) => !p.deleted);
      if (kept.length === 0) {
        setErrorMsg('You must keep at least 1 page in the document.');
        return;
      }
      const deletedCount = orgPages.filter((p) => p.deleted).length;
      if (deletedCount > 0 && !bypassDeleteConfirm) {
        setConfirmDeleteOpen(true);
        return;
      }
    }

    setConfirmDeleteOpen(false);
    setStage('uploading');

    const fd = new FormData();
    for (const f of files) {
      fd.append('files', f);
    }
    fd.append('options', JSON.stringify(buildOptionsPayload()));

    try {
      setStage('validating');
      const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;

      // Begin processing request
      setStage('processing');
      const res = await fetch(`/api/tools/${encodeURIComponent(tool.toolKey)}/process`, {
        method: 'POST',
        headers,
        body: fd,
      });

      setStage('preparing');
      const data = await res.json();
      if (!res.ok) {
        setStage('failed');
        setErrorCode(data.errorCode || 'PROCESSING_FAILED');
        setErrorMsg(data.error || 'Processing failed.');
        return;
      }

      setCompletedJob(data.job);
      setGuestToken(data.guestToken);
      setPurged(false);
      setStage('complete');
    } catch {
      setStage('failed');
      setErrorCode('PROCESSING_FAILED');
      setErrorMsg('Network or server error occurred during processing.');
    }
  }

  async function handleDownload() {
    if (!completedJob) return;
    try {
      await downloadJobOutput(
        completedJob.id,
        completedJob.outputFilename || 'output.pdf',
        guestToken
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Download failed.');
    }
  }

  async function handlePurgeNow() {
    if (!completedJob) return;
    const headers: Record<string, string> = {};
    if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
    if (guestToken) headers['X-Guest-Token'] = guestToken;
    const res = await fetch(`/api/jobs/${encodeURIComponent(completedJob.id)}/file`, {
      method: 'DELETE',
      headers,
    });
    if (res.ok) {
      setPurged(true);
      setCompletedJob((prev) => (prev ? { ...prev, isDownloadable: false, status: 'expired' } : null));
    }
  }

  if (!tool) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Tool Not Found
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          The requested PDF tool does not exist.
        </p>
        <button
          type="button"
          onClick={() => navigate('/tools')}
          className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold cursor-pointer"
        >
          Browse All Tools
        </button>
      </div>
    );
  }

  const Icon = getToolIcon(tool.toolKey);
  const isBusy = ['uploading', 'validating', 'processing', 'preparing'].includes(stage);

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => navigate('/tools')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to All Tools</span>
        </button>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {tool.category} · Max {tool.maxFileMb} MB · Max {tool.maxPages} pages
        </span>
      </div>

      {/* Tool Header */}
      <div className="flex items-start gap-4">
        <div className="h-12 w-12 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            {tool.name}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            {tool.description}
          </p>
        </div>
      </div>

      {!tool.isEnabled && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm text-amber-900 dark:text-amber-200">
          This tool is currently disabled by an administrator.
        </div>
      )}

      {tool.limitationsNote && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex items-start gap-3 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          <Info className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{tool.limitationsNote}</span>
        </div>
      )}

      {/* Upload & Options Workspace */}
      {!completedJob ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Drop Zone & Selected Files */}
          <div className="lg:col-span-7 space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleAddFiles(e.dataTransfer.files);
              }}
              className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                dragOver
                  ? 'border-red-600 bg-red-50/40 dark:bg-red-950/20'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple={tool.multiFile}
                accept={tool.acceptedExtensions.join(',')}
                onChange={(e) => handleAddFiles(e.target.files)}
                className="sr-only"
                id="tool-file-input"
                disabled={!tool.isEnabled || isBusy}
              />
              <Upload className="h-8 w-8 mx-auto text-slate-400 mb-3" aria-hidden="true" />
              <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {tool.multiFile ? 'Drop files here or click to add' : 'Drop a file here or click to select'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Accepted: {tool.acceptedExtensions.join(', ').toUpperCase()} · Max {tool.maxFileMb} MB per file
              </p>
              <label
                htmlFor="tool-file-input"
                className={`mt-4 inline-flex items-center px-4 py-2 rounded-lg text-xs font-semibold text-white bg-red-600 hover:bg-red-700 transition-colors cursor-pointer ${
                  !tool.isEnabled || isBusy ? 'opacity-50 pointer-events-none' : ''
                }`}
              >
                {files.length > 0 && !tool.multiFile ? 'Replace File' : 'Choose File'}
              </label>
            </div>

            {files.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                <div className="px-4 py-2.5 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                  <span>Selected Files ({files.length})</span>
                  <button
                    type="button"
                    onClick={resetAll}
                    disabled={isBusy}
                    className="text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
                {files.map((f, idx) => (
                  <div key={`${f.name}-${idx}`} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {f.name}
                      </p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatBytes(f.size)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {tool.multiFile && files.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() => moveFile(idx, -1)}
                            disabled={idx === 0 || isBusy}
                            aria-label={`Move ${f.name} up`}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveFile(idx, 1)}
                            disabled={idx === files.length - 1 || isBusy}
                            aria-label={`Move ${f.name} down`}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => removeFile(idx)}
                        disabled={isBusy}
                        aria-label={`Remove ${f.name}`}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Organize PDF Visual Thumbnail Grid */}
            {toolKey === 'organize-pdf' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Page Thumbnails
                  </h2>
                  {orgPages.length > 0 && (
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Keeping {orgPages.filter((p) => !p.deleted).length} of {orgPages.length} pages
                    </span>
                  )}
                </div>
                {orgLoading ? (
                  <div className="py-8 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Rendering page previews...</span>
                  </div>
                ) : orgPages.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                    Upload a PDF to inspect, reorder, rotate, or mark pages for deletion.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {orgPages.map((p, idx) => (
                      <div
                        key={p.pageNumber}
                        className={`rounded-lg border p-2.5 space-y-2 ${
                          p.deleted
                            ? 'border-red-300 dark:border-red-800 bg-red-50/40 dark:bg-red-950/20 opacity-60'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950'
                        }`}
                      >
                        <div className="aspect-[3/4] flex items-center justify-center overflow-hidden rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <img
                            src={p.dataUrl}
                            alt={`PDF page ${p.pageNumber}`}
                            referrerPolicy="no-referrer"
                            style={{ transform: `rotate(${p.rotate}deg)` }}
                            className="max-h-full max-w-full object-contain transition-transform"
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                            P.{p.pageNumber} {p.rotate > 0 ? `(${p.rotate}°)` : ''}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => moveOrgPage(idx, -1)}
                              disabled={idx === 0}
                              title="Move left"
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="h-3 w-3 -rotate-90" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveOrgPage(idx, 1)}
                              disabled={idx === orgPages.length - 1}
                              title="Move right"
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="h-3 w-3 -rotate-90" />
                            </button>
                            <button
                              type="button"
                              onClick={() => rotateOrgPage(idx)}
                              title="Rotate 90°"
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <RotateCw className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleDeleteOrgPage(idx)}
                              title={p.deleted ? 'Restore page' : 'Mark delete'}
                              className={`p-1 rounded cursor-pointer ${
                                p.deleted
                                  ? 'text-emerald-600 hover:bg-emerald-100'
                                  : 'text-red-600 hover:bg-red-100'
                              }`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Options & Action Panel */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Tool Options
            </h2>

            {toolKey === 'merge-pdf' && (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Files will be merged from top to bottom in the order shown on the left. Add at least 2 PDF files.
              </p>
            )}

            {toolKey === 'split-pdf' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Split Method
                  </label>
                  <select
                    value={splitMode}
                    onChange={(e) => setSplitMode(e.target.value as 'every-page' | 'ranges' | 'fixed-chunk')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="every-page">Every page into separate PDF (ZIP)</option>
                    <option value="ranges">Custom page ranges (e.g. 1-2, 3-5)</option>
                    <option value="fixed-chunk">Fixed pages per split file</option>
                  </select>
                </div>
                {splitMode === 'ranges' && (
                  <div>
                    <label htmlFor="split-ranges" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Page Ranges
                    </label>
                    <input
                      id="split-ranges"
                      type="text"
                      value={splitRanges}
                      onChange={(e) => setSplitRanges(e.target.value)}
                      placeholder="1-2, 3-5"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                )}
                {splitMode === 'fixed-chunk' && (
                  <div>
                    <label htmlFor="split-chunk" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Pages per chunk
                    </label>
                    <input
                      id="split-chunk"
                      type="number"
                      min={1}
                      max={100}
                      value={splitChunkSize}
                      onChange={(e) => setSplitChunkSize(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                )}
              </div>
            )}

            {toolKey === 'compress-pdf' && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Compression Preset
                </label>
                {([
                  { id: 'screen', label: 'High Compression (72 DPI)', note: 'Smallest files, lower image sharpness' },
                  { id: 'ebook', label: 'Balanced (150 DPI)', note: 'Recommended for email and web sharing' },
                  { id: 'printer', label: 'Print Quality (300 DPI)', note: 'Preserves high-resolution imagery' },
                ] as const).map((p) => (
                  <label
                    key={p.id}
                    className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    <input
                      type="radio"
                      name="compressPreset"
                      checked={compressPreset === p.id}
                      onChange={() => setCompressPreset(p.id)}
                      className="mt-1 accent-red-600"
                    />
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">{p.label}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{p.note}</p>
                    </div>
                  </label>
                ))}
              </div>
            )}

            {toolKey === 'pdf-to-images' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Image Format</label>
                    <select
                      value={imgFormat}
                      onChange={(e) => setImgFormat(e.target.value as 'png' | 'jpg')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="png">PNG</option>
                      <option value="jpg">JPG</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Resolution (DPI)</label>
                    <select
                      value={imgDpi}
                      onChange={(e) => setImgDpi(Number(e.target.value) as 72 | 150 | 300)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value={72}>72 DPI (Screen)</option>
                      <option value={150}>150 DPI (Standard)</option>
                      <option value={300}>300 DPI (High)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Page Range (optional)</label>
                  <input
                    type="text"
                    value={pageRanges}
                    onChange={(e) => setPageRanges(e.target.value)}
                    placeholder="All pages (or e.g. 1-3, 5)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
            )}

            {toolKey === 'images-to-pdf' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Page Size</label>
                  <select
                    value={imgPageSize}
                    onChange={(e) => setImgPageSize(e.target.value as 'a4' | 'letter' | 'fit')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="a4">A4</option>
                    <option value="letter">US Letter</option>
                    <option value="fit">Fit to Image Dimensions</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Orientation</label>
                    <select
                      value={imgOrientation}
                      onChange={(e) => setImgOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="auto">Auto</option>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Margin</label>
                    <select
                      value={imgMargin}
                      onChange={(e) => setImgMargin(e.target.value as 'none' | 'small' | 'medium')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="none">No Margin</option>
                      <option value="small">Small</option>
                      <option value="medium">Standard</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {toolKey === 'rotate-pdf' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Rotation Angle</label>
                  <select
                    value={rotateAngle}
                    onChange={(e) => setRotateAngle(Number(e.target.value) as 90 | 180 | 270)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value={90}>90° Clockwise</option>
                    <option value={180}>180° Flip</option>
                    <option value={270}>270° Clockwise (90° CCW)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Target Pages (optional)</label>
                  <input
                    type="text"
                    value={pageRanges}
                    onChange={(e) => setPageRanges(e.target.value)}
                    placeholder="All pages (or e.g. 1, 3-4)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
            )}

            {toolKey === 'watermark-pdf' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Watermark Text</label>
                  <input
                    type="text"
                    value={wmText}
                    onChange={(e) => setWmText(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Position</label>
                    <select
                      value={wmPosition}
                      onChange={(e) => setWmPosition(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="center">Center</option>
                      <option value="top-left">Top Left</option>
                      <option value="top-right">Top Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="bottom-right">Bottom Right</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Color</label>
                    <input
                      type="color"
                      value={wmColor}
                      onChange={(e) => setWmColor(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Opacity</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.05"
                      max="0.95"
                      value={wmOpacity}
                      onChange={(e) => setWmOpacity(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Size (pt)</label>
                    <input
                      type="number"
                      min={10}
                      max={120}
                      value={wmFontSize}
                      onChange={(e) => setWmFontSize(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Angle (°)</label>
                    <input
                      type="number"
                      min={-180}
                      max={180}
                      value={wmRotation}
                      onChange={(e) => setWmRotation(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Page Range (optional)</label>
                  <input
                    type="text"
                    value={pageRanges}
                    onChange={(e) => setPageRanges(e.target.value)}
                    placeholder="All pages"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
            )}

            {toolKey === 'add-page-numbers' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Position</label>
                    <select
                      value={pnPosition}
                      onChange={(e) => setPnPosition(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="bottom-center">Bottom Center</option>
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="top-center">Top Center</option>
                      <option value="top-right">Top Right</option>
                      <option value="top-left">Top Left</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Format</label>
                    <select
                      value={pnFormat}
                      onChange={(e) => setPnFormat(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="1">1</option>
                      <option value="Page 1">Page 1</option>
                      <option value="1 of N">1 of N</option>
                      <option value="Page 1 of N">Page 1 of N</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Start #</label>
                    <input
                      type="number"
                      min={1}
                      value={pnStart}
                      onChange={(e) => setPnStart(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Margin</label>
                    <input
                      type="number"
                      min={8}
                      max={72}
                      value={pnMargin}
                      onChange={(e) => setPnMargin(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Size</label>
                    <input
                      type="number"
                      min={8}
                      max={24}
                      value={pnFontSize}
                      onChange={(e) => setPnFontSize(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Page Range (optional)</label>
                  <input
                    type="text"
                    value={pageRanges}
                    onChange={(e) => setPageRanges(e.target.value)}
                    placeholder="All pages"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
            )}

            {toolKey === 'extract-pages' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Pages to Extract</label>
                  <input
                    type="text"
                    value={pageRanges}
                    onChange={(e) => setPageRanges(e.target.value)}
                    placeholder="e.g. 1, 3-5"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Output Mode</label>
                  <select
                    value={extractMode}
                    onChange={(e) => setExtractMode(e.target.value as 'single' | 'separate')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="single">Combine extracted pages into one PDF</option>
                    <option value="separate">Separate PDF per page (ZIP)</option>
                  </select>
                </div>
              </div>
            )}

            {(toolKey === 'protect-pdf' || toolKey === 'unlock-pdf') && (
              <div className="space-y-4">
                <div>
                  <label htmlFor="pdf-pw" className="block text-xs font-semibold mb-1">
                    {toolKey === 'protect-pdf' ? 'Set Open Password (min 4 chars)' : 'Authorized PDF Password'}
                  </label>
                  <div className="relative">
                    <input
                      id="pdf-pw"
                      type={showPassword ? 'text' : 'password'}
                      value={pdfPassword}
                      onChange={(e) => setPdfPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full pl-3 pr-10 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {toolKey === 'protect-pdf' && (
                  <div className="space-y-2 pt-1">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Document Permissions
                    </p>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={allowPrint} onChange={(e) => setAllowPrint(e.target.checked)} className="accent-red-600" />
                      <span>Allow printing</span>
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} className="accent-red-600" />
                      <span>Allow text & graphics copying</span>
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={allowModify} onChange={(e) => setAllowModify(e.target.checked)} className="accent-red-600" />
                      <span>Allow document modification</span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {toolKey === 'pdf-to-pptx' && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold">Conversion Mode</label>
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="pptxMode"
                    checked={pptxMode === 'image-fidelity'}
                    onChange={() => setPptxMode('image-fidelity')}
                    className="mt-1 accent-red-600"
                  />
                  <div>
                    <p className="text-sm font-medium">Page-as-Image Fidelity Mode</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Preserves exact visual formatting as crisp 150 DPI slide images.
                    </p>
                  </div>
                </label>
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="pptxMode"
                    checked={pptxMode === 'extracted-text'}
                    onChange={() => setPptxMode('extracted-text')}
                    className="mt-1 accent-red-600"
                  />
                  <div>
                    <p className="text-sm font-medium">Extracted Text Mode</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Places selectable text into editable PowerPoint text boxes.
                    </p>
                  </div>
                </label>
              </div>
            )}

            {toolKey === 'pdf-to-text' && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={includePageHeaders}
                  onChange={(e) => setIncludePageHeaders(e.target.checked)}
                  className="accent-red-600"
                />
                <span>Include page separator headers (--- Page N ---)</span>
              </label>
            )}

            {toolKey === 'pdf-metadata' && (
              <div className="space-y-3">
                {metaLoading && (
                  <p className="text-xs text-slate-500">Reading existing metadata...</p>
                )}
                <div>
                  <label className="block text-xs font-semibold mb-1">Title</label>
                  <input
                    type="text"
                    value={metaTitle}
                    onChange={(e) => setMetaTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Author</label>
                  <input
                    type="text"
                    value={metaAuthor}
                    onChange={(e) => setMetaAuthor(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Subject</label>
                  <input
                    type="text"
                    value={metaSubject}
                    onChange={(e) => setMetaSubject(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Keywords (comma-separated)</label>
                  <input
                    type="text"
                    value={metaKeywords}
                    onChange={(e) => setMetaKeywords(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
            )}

            {toolKey === 'edit-pdf' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Annotations ({editsList.length})
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setEditsList((prev) => [
                        ...prev,
                        {
                          id: `edit-${Date.now()}`,
                          type: 'text',
                          pageNumber: 1,
                          xPct: 12,
                          yPct: 24,
                          text: 'Note',
                          fontSize: 14,
                          widthPct: 25,
                          heightPct: 5,
                          color: '#0f172a',
                          opacity: 0.45,
                        },
                      ])
                    }
                    className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    + Add Item
                  </button>
                </div>

                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {editsList.map((ed, idx) => (
                    <div
                      key={ed.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <select
                          value={ed.type}
                          onChange={(e) =>
                            setEditsList((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, type: e.target.value as 'text' | 'box' } : item
                              )
                            )
                          }
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                        >
                          <option value="text">Text Annotation</option>
                          <option value="box">Highlight / Cover Box</option>
                        </select>
                        {editsList.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setEditsList((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-xs text-red-600 hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>

                      {ed.type === 'text' ? (
                        <input
                          type="text"
                          value={ed.text}
                          onChange={(e) =>
                            setEditsList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, text: e.target.value } : item))
                            )
                          }
                          placeholder="Annotation text"
                          className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        />
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-slate-500">Width %</label>
                            <input
                              type="number"
                              min={2}
                              max={90}
                              value={ed.widthPct}
                              onChange={(e) =>
                                setEditsList((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, widthPct: Number(e.target.value) } : item
                                  )
                                )
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500">Height %</label>
                            <input
                              type="number"
                              min={1}
                              max={60}
                              value={ed.heightPct}
                              onChange={(e) =>
                                setEditsList((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, heightPct: Number(e.target.value) } : item
                                  )
                                )
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                            />
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-4 gap-2">
                        <div>
                          <label className="block text-[11px] text-slate-500">Page</label>
                          <input
                            type="number"
                            min={1}
                            value={ed.pageNumber}
                            onChange={(e) =>
                              setEditsList((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, pageNumber: Number(e.target.value) } : item
                                )
                              )
                            }
                            className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500">X %</label>
                          <input
                            type="number"
                            min={0}
                            max={95}
                            value={ed.xPct}
                            onChange={(e) =>
                              setEditsList((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, xPct: Number(e.target.value) } : item
                                )
                              )
                            }
                            className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500">Y %</label>
                          <input
                            type="number"
                            min={0}
                            max={95}
                            value={ed.yPct}
                            onChange={(e) =>
                              setEditsList((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, yPct: Number(e.target.value) } : item
                                )
                              )
                            }
                            className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500">Color</label>
                          <input
                            type="color"
                            value={ed.color}
                            onChange={(e) =>
                              setEditsList((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, color: e.target.value } : item
                                )
                              )
                            }
                            className="w-full h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {toolKey === 'sign-pdf' && (
              <div className="space-y-3">
                <div className="flex gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSigMode('draw')}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      sigMode === 'draw' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white' : 'text-slate-500'
                    }`}
                  >
                    Draw Signature
                  </button>
                  <button
                    type="button"
                    onClick={() => setSigMode('type')}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      sigMode === 'type' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white' : 'text-slate-500'
                    }`}
                  >
                    Type Signature
                  </button>
                </div>

                {sigMode === 'draw' ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Sign inside box below</span>
                      <button
                        type="button"
                        onClick={() => {
                          const c = sigCanvasRef.current;
                          if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                          setSigHasInk(false);
                        }}
                        className="text-red-600 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                    <canvas
                      ref={sigCanvasRef}
                      width={380}
                      height={120}
                      onPointerDown={(e) => {
                        const c = sigCanvasRef.current;
                        if (!c) return;
                        const rect = c.getBoundingClientRect();
                        const ctx = c.getContext('2d');
                        if (!ctx) return;
                        sigDrawingRef.current = true;
                        setSigHasInk(true);
                        ctx.strokeStyle = '#0f172a';
                        ctx.lineWidth = 2.5;
                        ctx.lineCap = 'round';
                        ctx.beginPath();
                        ctx.moveTo(
                          ((e.clientX - rect.left) / rect.width) * c.width,
                          ((e.clientY - rect.top) / rect.height) * c.height
                        );
                      }}
                      onPointerMove={(e) => {
                        if (!sigDrawingRef.current) return;
                        const c = sigCanvasRef.current;
                        if (!c) return;
                        const rect = c.getBoundingClientRect();
                        const ctx = c.getContext('2d');
                        if (!ctx) return;
                        ctx.lineTo(
                          ((e.clientX - rect.left) / rect.width) * c.width,
                          ((e.clientY - rect.top) / rect.height) * c.height
                        );
                        ctx.stroke();
                      }}
                      onPointerUp={() => {
                        sigDrawingRef.current = false;
                      }}
                      onPointerLeave={() => {
                        sigDrawingRef.current = false;
                      }}
                      className="w-full h-28 rounded-lg border border-slate-300 bg-white touch-none cursor-crosshair"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Full Name</label>
                    <input
                      type="text"
                      value={sigTypedName}
                      onChange={(e) => setSigTypedName(e.target.value)}
                      placeholder="Alex Morgan"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm italic font-serif"
                    />
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Page #</label>
                    <input
                      type="number"
                      min={1}
                      value={sigPage}
                      onChange={(e) => setSigPage(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Placement</label>
                    <select
                      value={sigPlacement}
                      onChange={(e) =>
                        setSigPlacement(
                          e.target.value as 'bottom-right' | 'bottom-left' | 'bottom-center' | 'center'
                        )
                      }
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="bottom-center">Bottom Center</option>
                      <option value="center">Center</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Width %</label>
                    <input
                      type="number"
                      min={10}
                      max={60}
                      value={sigWidthPct}
                      onChange={(e) => setSigWidthPct(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Real Processing Status Feedback */}
            {isBusy && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-red-600 shrink-0" />
                <span>
                  {stage === 'uploading' && 'Uploading files to isolated workspace...'}
                  {stage === 'validating' && 'Validating file signatures and page limits...'}
                  {stage === 'processing' && 'Processing document on server...'}
                  {stage === 'preparing' && 'Verifying output and preparing download...'}
                </span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3.5 flex items-start gap-2.5 text-sm text-red-800 dark:text-red-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  {errorCode && (
                    <p className="font-mono text-xs font-semibold">{errorCode}</p>
                  )}
                  <p>{errorMsg}</p>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!tool.isEnabled || files.length === 0 || isBusy || (toolKey === 'organize-pdf' && orgLoading)}
              onClick={() => executeProcess(false)}
              className="w-full py-3 px-4 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {isBusy ? 'Processing...' : `Run ${tool.name}`}
            </button>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Temporary inputs are removed immediately after processing. Outputs expire in {retentionMinutes} minutes.
            </p>
          </div>
        </div>
      ) : (
        /* Completed Result Panel */
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  {purged ? 'Temporary Output Purged' : 'Document Ready for Download'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                  {completedJob.outputFilename} ·{' '}
                  <span className="font-mono tabular-nums">
                    {formatBytes(completedJob.totalInputBytes)} → {formatBytes(completedJob.outputBytes)}
                  </span>
                  {completedJob.meta?.pageCount ? ` · ${completedJob.meta.pageCount} page(s)` : ''}
                </p>
                {completedJob.meta?.note && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {completedJob.meta.note}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                disabled={purged || !completedJob.isDownloadable}
                onClick={handleDownload}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download Output</span>
              </button>
              {!purged && (
                <button
                  type="button"
                  onClick={handlePurgeNow}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Delete Temp File
                </button>
              )}
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Start Over</span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
              {errorMsg}
            </div>
          )}

          {/* Preview Images for PDF to JPG/PNG */}
          {completedJob.meta?.previewImages && completedJob.meta.previewImages.length > 0 && (
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-5">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Rendered Preview (up to 6 pages)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                {completedJob.meta.previewImages.map((src, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1.5"
                  >
                    <img
                      src={src}
                      alt={`Rendered page ${i + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-32 object-contain rounded"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Extracted Text Preview for PDF to Text */}
          {completedJob.meta?.extractedTextPreview !== undefined && (
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-5">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Extracted Text Preview
              </p>
              <pre className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-200 max-h-72 overflow-auto whitespace-pre-wrap">
                {completedJob.meta.extractedTextPreview || '[No selectable text extracted]'}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modal for Page Deletions in Organize PDF */}
      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Confirm Page Deletions
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              You marked {orgPages.filter((p) => p.deleted).length} page(s) for removal. The exported PDF will keep {orgPages.filter((p) => !p.deleted).length} page(s). Your original file will not be altered.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => executeProcess(true)}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 cursor-pointer"
              >
                Confirm & Export PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
