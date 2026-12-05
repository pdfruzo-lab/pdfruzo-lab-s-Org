import {
  FileStack,
  Scissors,
  Minimize2,
  Image,
  FileImage,
  RotateCw,
  Stamp,
  Hash,
  FileOutput,
  LayoutGrid,
  Lock,
  Unlock,
  FileText,
  Table2,
  Presentation,
  AlignLeft,
  Tags,
  Pencil,
  PenTool,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getToolIcon(toolKey: string): LucideIcon {
  const map: Record<string, LucideIcon> = {
    'merge-pdf': FileStack,
    'split-pdf': Scissors,
    'compress-pdf': Minimize2,
    'pdf-to-images': Image,
    'images-to-pdf': FileImage,
    'rotate-pdf': RotateCw,
    'watermark-pdf': Stamp,
    'add-page-numbers': Hash,
    'extract-pages': FileOutput,
    'organize-pdf': LayoutGrid,
    'protect-pdf': Lock,
    'unlock-pdf': Unlock,
    'pdf-to-word': FileText,
    'pdf-to-excel': Table2,
    'pdf-to-pptx': Presentation,
    'pdf-to-text': AlignLeft,
    'pdf-metadata': Tags,
    'edit-pdf': Pencil,
    'sign-pdf': PenTool,
  };
  return map[toolKey] || FileText;
}
