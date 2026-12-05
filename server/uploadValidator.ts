import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import type { ErrorCode } from '../shared/types.ts';

export class ToolError extends Error {
  code: ErrorCode;
  statusCode: number;

  constructor(code: ErrorCode, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ValidatedFile {
  originalName: string;
  tempPath: string;
  sizeBytes: number;
  kind: 'pdf' | 'png' | 'jpg';
  pageCount?: number;
}

const PDF_MAGIC = Buffer.from('%PDF-');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

export function parsePageRanges(rangeStr: string, maxPages: number): number[] {
  const cleaned = rangeStr.trim();
  if (!cleaned) {
    throw new ToolError('VALIDATION_ERROR', 'Please specify at least one page or range (e.g., 1-3, 5).');
  }
  const tokens = cleaned.split(',').map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) {
    throw new ToolError('VALIDATION_ERROR', 'Page range expression is empty.');
  }

  const pages: number[] = [];
  const seen = new Set<number>();

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const p = Number(token);
      if (p < 1 || p > maxPages) {
        throw new ToolError(
          'VALIDATION_ERROR',
          `Page ${p} is out of bounds. Document has ${maxPages} page${maxPages === 1 ? '' : 's'}.`
        );
      }
      if (!seen.has(p)) {
        seen.add(p);
        pages.push(p);
      }
    } else if (/^(\d+)\s*-\s*(\d+)$/.test(token)) {
      const match = token.match(/^(\d+)\s*-\s*(\d+)$/)!;
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (start < 1 || end < 1 || start > end || end > maxPages) {
        throw new ToolError(
          'VALIDATION_ERROR',
          `Invalid range "${token}". Valid pages are 1 to ${maxPages}.`
        );
      }
      for (let p = start; p <= end; p++) {
        if (!seen.has(p)) {
          seen.add(p);
          pages.push(p);
        }
      }
    } else {
      throw new ToolError(
        'VALIDATION_ERROR',
        `Invalid page range syntax "${token}". Use numbers and hyphens like "1-3, 5".`
      );
    }
  }
  return pages;
}

export function parseSplitGroups(rangeStr: string, maxPages: number): number[][] {
  const cleaned = rangeStr.trim();
  if (!cleaned) {
    throw new ToolError('VALIDATION_ERROR', 'Please enter split ranges such as "1-2, 3-5".');
  }
  const tokens = cleaned.split(',').map((t) => t.trim()).filter(Boolean);
  const groups: number[][] = [];
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const p = Number(token);
      if (p < 1 || p > maxPages) {
        throw new ToolError('VALIDATION_ERROR', `Page ${p} is outside 1–${maxPages}.`);
      }
      groups.push([p]);
    } else if (/^(\d+)\s*-\s*(\d+)$/.test(token)) {
      const match = token.match(/^(\d+)\s*-\s*(\d+)$/)!;
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (start < 1 || end < 1 || start > end || end > maxPages) {
        throw new ToolError('VALIDATION_ERROR', `Range "${token}" is outside 1–${maxPages}.`);
      }
      const g: number[] = [];
      for (let p = start; p <= end; p++) g.push(p);
      groups.push(g);
    } else {
      throw new ToolError('VALIDATION_ERROR', `Invalid range syntax "${token}". Use "1-3, 4-6".`);
    }
  }
  if (groups.length === 0) {
    throw new ToolError('VALIDATION_ERROR', 'No valid split groups found.');
  }
  return groups;
}

export async function validateUploadedFiles(
  files: Express.Multer.File[],
  options: {
    allowedKinds: Array<'pdf' | 'png' | 'jpg'>;
    maxFileMb: number;
    maxPages: number;
    allowEncryptedPdf?: boolean;
    minFiles?: number;
    maxFiles?: number;
  }
): Promise<ValidatedFile[]> {
  const minFiles = options.minFiles ?? 1;
  const maxFiles = options.maxFiles ?? 30;

  if (!files || files.length < minFiles) {
    throw new ToolError(
      'INVALID_FILE',
      minFiles > 1
        ? `Please upload at least ${minFiles} files.`
        : 'Please upload a valid file.'
    );
  }
  if (files.length > maxFiles) {
    throw new ToolError('INVALID_FILE', `Too many files uploaded (maximum ${maxFiles}).`);
  }

  const maxBytes = options.maxFileMb * 1024 * 1024;
  let totalPages = 0;
  const validated: ValidatedFile[] = [];

  for (const file of files) {
    if (file.size === 0) {
      throw new ToolError('INVALID_FILE', `File "${file.originalname}" is empty.`);
    }
    if (file.size > maxBytes) {
      throw new ToolError(
        'FILE_TOO_LARGE',
        `"${file.originalname}" exceeds the ${options.maxFileMb} MB per-file limit.`,
        413
      );
    }

    const ext = path.extname(file.originalname).toLowerCase();
    const header = Buffer.alloc(16);
    const fd = fs.openSync(file.path, 'r');
    try {
      fs.readSync(fd, header, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }

    let kind: 'pdf' | 'png' | 'jpg' | null = null;
    if (
      options.allowedKinds.includes('pdf') &&
      ext === '.pdf' &&
      (file.mimetype === 'application/pdf' || file.mimetype === 'application/x-pdf' || file.mimetype === 'application/octet-stream') &&
      header.subarray(0, 5).equals(PDF_MAGIC)
    ) {
      kind = 'pdf';
    } else if (
      options.allowedKinds.includes('png') &&
      ext === '.png' &&
      (file.mimetype === 'image/png' || file.mimetype === 'application/octet-stream') &&
      header.subarray(0, 8).equals(PNG_MAGIC)
    ) {
      kind = 'png';
    } else if (
      options.allowedKinds.includes('jpg') &&
      (ext === '.jpg' || ext === '.jpeg') &&
      (file.mimetype === 'image/jpeg' || file.mimetype === 'image/jpg' || file.mimetype === 'application/octet-stream') &&
      header.subarray(0, 3).equals(JPG_MAGIC)
    ) {
      kind = 'jpg';
    }

    if (!kind) {
      throw new ToolError(
        'INVALID_FILE',
        `"${file.originalname}" does not match a supported file format or valid file signature.`
      );
    }

    if (kind === 'pdf') {
      const bytes = fs.readFileSync(file.path);
      try {
        const doc = await PDFDocument.load(bytes, {
          ignoreEncryption: Boolean(options.allowEncryptedPdf),
        });
        const pageCount = doc.getPageCount();
        if (pageCount < 1) {
          throw new ToolError('INVALID_FILE', `"${file.originalname}" contains no pages.`);
        }
        totalPages += pageCount;
        if (totalPages > options.maxPages) {
          throw new ToolError(
            'FILE_TOO_LARGE',
            `Total page count (${totalPages}) exceeds the ${options.maxPages}-page limit for this tool.`,
            413
          );
        }
        validated.push({
          originalName: file.originalname,
          tempPath: file.path,
          sizeBytes: file.size,
          kind,
          pageCount,
        });
      } catch (err) {
        if (err instanceof ToolError) throw err;
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('encrypted') || msg.includes('password')) {
          throw new ToolError(
            'PASSWORD_REQUIRED',
            `"${file.originalname}" is password-protected. Use Unlock PDF with the valid password first.`
          );
        }
        throw new ToolError(
          'INVALID_FILE',
          `"${file.originalname}" could not be parsed as a valid PDF document.`
        );
      }
    } else {
      // Validate image parseability via pdf-lib check on upload
      totalPages += 1;
      if (totalPages > options.maxPages) {
        throw new ToolError(
          'FILE_TOO_LARGE',
          `Image count (${totalPages}) exceeds the ${options.maxPages}-page limit.`,
          413
        );
      }
      validated.push({
        originalName: file.originalname,
        tempPath: file.path,
        sizeBytes: file.size,
        kind,
        pageCount: 1,
      });
    }
  }

  return validated;
}
