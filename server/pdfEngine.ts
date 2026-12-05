import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ZipArchive } from 'archiver';
import type * as archiverTypes from 'archiver';
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from 'docx';
import ExcelJS from 'exceljs';
import PptxGenJS from 'pptxgenjs';
import type { DependencyStatus } from '../shared/types.ts';
import {
  ToolError,
  type ValidatedFile,
  parsePageRanges,
  parseSplitGroups,
} from './uploadValidator.ts';

const execFileAsync = promisify(execFile);

let cachedGsVersion: string | null = null;
export async function checkDependencies(): Promise<DependencyStatus[]> {
  let gsOk = false;
  let gsVer = 'Not installed';
  try {
    const { stdout } = await execFileAsync('gs', ['--version'], { timeout: 3000 });
    gsOk = true;
    gsVer = stdout.trim() || 'Installed';
    cachedGsVersion = gsVer;
  } catch {
    gsOk = false;
  }

  return [
    {
      name: 'pdf-lib',
      available: true,
      version: '1.17.x',
      purpose: 'Merge, split, rotate, extract, organize, watermark, page numbers, metadata, image-to-PDF',
    },
    {
      name: 'Ghostscript (gs)',
      available: gsOk,
      version: gsVer,
      purpose: 'PDF compression, PDF-to-JPG/PNG rendering, thumbnails, password encryption/decryption',
    },
    {
      name: 'pdfjs-dist',
      available: true,
      version: '4.x',
      purpose: 'Text and coordinate extraction for Word, Excel, PowerPoint, and Plain Text',
    },
    {
      name: 'docx / exceljs / pptxgenjs',
      available: true,
      version: 'Active',
      purpose: 'DOCX, XLSX, and PPTX document generation',
    },
    {
      name: 'Tesseract OCR',
      available: false,
      version: 'Optional (not installed)',
      purpose: 'Scanned image-only PDF OCR (not active on this server)',
    },
  ];
}

async function runGhostscript(args: string[], timeoutMs = 45_000): Promise<void> {
  try {
    await execFileAsync('gs', args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 });
  } catch (err: unknown) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    const combined = `${e.stderr || ''} ${e.stdout || ''} ${e.message || ''}`.toLowerCase();
    if (combined.includes('enoent')) {
      throw new ToolError(
        'DEPENDENCY_MISSING',
        'Ghostscript is required for this operation but is not available on the server.',
        503
      );
    }
    if (combined.includes('password') || combined.includes('invalidfileaccess')) {
      throw new ToolError(
        'WRONG_PASSWORD',
        'Incorrect password or protected PDF access denied. Please verify the password and try again.',
        400
      );
    }
    throw new ToolError(
      'PROCESSING_FAILED',
      'PDF processing engine encountered an error while handling this document.',
      500
    );
  }
}

async function createZipFromFiles(
  entries: Array<{ filePath: string; archiveName: string }>,
  zipOutPath: string
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(zipOutPath);
    const archive = new (ZipArchive as unknown as new (opts: {
      zlib?: { level?: number };
    }) => archiverTypes.Archiver)({ zlib: { level: 6 } });
    output.on('close', () => resolve());
    output.on('error', (err: Error) => reject(err));
    archive.on('error', (err: Error) => reject(err));
    archive.pipe(output);
    for (const entry of entries) {
      archive.file(entry.filePath, { name: entry.archiveName });
    }
    archive.finalize();
  });
}

async function verifyPdfOutput(filePath: string): Promise<number> {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 64) {
    throw new ToolError('PROCESSING_FAILED', 'Output PDF integrity verification failed.', 500);
  }
  const bytes = fs.readFileSync(filePath);
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return doc.getPageCount();
}

export interface ProcessResult {
  outputPath: string;
  outputFilename: string;
  outputMime: string;
  outputBytes: number;
  meta?: {
    pageCount?: number;
    reductionPercent?: number;
    extractedTextPreview?: string;
    previewImages?: string[];
    note?: string;
  };
}

interface TextItemPos {
  str: string;
  x: number;
  y: number;
  height: number;
}

async function extractPdfTextLayout(filePath: string): Promise<
  Array<{
    pageNumber: number;
    text: string;
    lines: Array<{ y: number; avgHeight: number; items: TextItemPos[]; lineText: string }>;
  }>
> {
  const bytes = new Uint8Array(fs.readFileSync(filePath));
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    useWorkerFetch: false,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const pagesResult: Array<{
    pageNumber: number;
    text: string;
    lines: Array<{ y: number; avgHeight: number; items: TextItemPos[]; lineText: string }>;
  }> = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rawItems: TextItemPos[] = [];

    for (const item of content.items) {
      if ('str' in item && item.str.trim().length > 0) {
        const tx = item.transform;
        rawItems.push({
          str: item.str,
          x: tx[4],
          y: tx[5],
          height: Math.abs(tx[3]) || item.height || 11,
        });
      }
    }

    // Group by Y coordinate (within 4pt tolerance)
    rawItems.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: Array<{ y: number; avgHeight: number; items: TextItemPos[]; lineText: string }> = [];

    for (const it of rawItems) {
      const existing = lines.find((l) => Math.abs(l.y - it.y) <= 4);
      if (existing) {
        existing.items.push(it);
      } else {
        lines.push({ y: it.y, avgHeight: it.height, items: [it], lineText: '' });
      }
    }

    for (const line of lines) {
      line.items.sort((a, b) => a.x - b.x);
      line.avgHeight =
        line.items.reduce((acc, i) => acc + i.height, 0) / Math.max(1, line.items.length);
      line.lineText = line.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
    }

    const pageText = lines.map((l) => l.lineText).join('\n');
    pagesResult.push({ pageNumber: p, text: pageText, lines });
  }

  await doc.cleanup();
  return pagesResult;
}

export async function inspectPdfMetadata(filePath: string) {
  const bytes = fs.readFileSync(filePath);
  const doc = await PDFDocument.load(bytes);
  return {
    pageCount: doc.getPageCount(),
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    subject: doc.getSubject() || '',
    keywords: doc.getKeywords() || '',
    creator: doc.getCreator() || '',
    producer: doc.getProducer() || '',
  };
}

export async function renderPageThumbnails(
  filePath: string,
  tempDir: string,
  maxPreviewPages = 50
): Promise<{ pageCount: number; thumbnails: Array<{ pageNumber: number; dataUrl: string }> }> {
  const bytes = fs.readFileSync(filePath);
  const doc = await PDFDocument.load(bytes);
  const pageCount = doc.getPageCount();
  const limit = Math.min(pageCount, maxPreviewPages);

  const pattern = path.join(tempDir, 'thumb_%03d.png');
  await runGhostscript([
    '-q',
    '-dNOPAUSE',
    '-dBATCH',
    '-sDEVICE=png16m',
    '-r72',
    `-dFirstPage=1`,
    `-dLastPage=${limit}`,
    `-sOutputFile=${pattern}`,
    filePath,
  ]);

  const thumbnails: Array<{ pageNumber: number; dataUrl: string }> = [];
  for (let i = 1; i <= limit; i++) {
    const file = path.join(tempDir, `thumb_${String(i).padStart(3, '0')}.png`);
    if (fs.existsSync(file)) {
      const b64 = fs.readFileSync(file).toString('base64');
      thumbnails.push({ pageNumber: i, dataUrl: `data:image/png;base64,${b64}` });
    }
  }
  return { pageCount, thumbnails };
}

export async function runPdfTool(
  toolKey: string,
  files: ValidatedFile[],
  outputDir: string,
  options: Record<string, unknown>
): Promise<ProcessResult> {
  const baseName = path.basename(files[0].originalName, path.extname(files[0].originalName)) || 'document';

  switch (toolKey) {
    case 'merge-pdf': {
      const merged = await PDFDocument.create();
      for (const file of files) {
        const src = await PDFDocument.load(fs.readFileSync(file.tempPath));
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((p) => merged.addPage(p));
      }
      const outPath = path.join(outputDir, 'merged.pdf');
      fs.writeFileSync(outPath, await merged.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: 'pdf-ruzo-merged.pdf',
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount },
      };
    }

    case 'split-pdf': {
      const srcBytes = fs.readFileSync(files[0].tempPath);
      const src = await PDFDocument.load(srcBytes);
      const total = src.getPageCount();
      const mode = String(options.mode || 'every-page');

      let groups: number[][] = [];
      if (mode === 'every-page') {
        groups = Array.from({ length: total }, (_, idx) => [idx + 1]);
      } else if (mode === 'fixed-chunk') {
        const chunk = Math.max(1, Math.min(total, Number(options.chunkSize || 2)));
        for (let i = 1; i <= total; i += chunk) {
          const g: number[] = [];
          for (let j = i; j < i + chunk && j <= total; j++) g.push(j);
          groups.push(g);
        }
      } else {
        groups = parseSplitGroups(String(options.ranges || ''), total);
      }

      if (groups.length === 1) {
        const outDoc = await PDFDocument.create();
        const copied = await outDoc.copyPages(
          src,
          groups[0].map((p) => p - 1)
        );
        copied.forEach((p) => outDoc.addPage(p));
        const outPath = path.join(outputDir, `${baseName}_split.pdf`);
        fs.writeFileSync(outPath, await outDoc.save());
        const pageCount = await verifyPdfOutput(outPath);
        return {
          outputPath: outPath,
          outputFilename: `${baseName}_split.pdf`,
          outputMime: 'application/pdf',
          outputBytes: fs.statSync(outPath).size,
          meta: { pageCount },
        };
      }

      const zipEntries: Array<{ filePath: string; archiveName: string }> = [];
      for (let i = 0; i < groups.length; i++) {
        const outDoc = await PDFDocument.create();
        const copied = await outDoc.copyPages(
          src,
          groups[i].map((p) => p - 1)
        );
        copied.forEach((p) => outDoc.addPage(p));
        const partName = `${baseName}_part_${i + 1}.pdf`;
        const partPath = path.join(outputDir, partName);
        fs.writeFileSync(partPath, await outDoc.save());
        zipEntries.push({ filePath: partPath, archiveName: partName });
      }

      const zipPath = path.join(outputDir, `${baseName}_split.zip`);
      await createZipFromFiles(zipEntries, zipPath);
      return {
        outputPath: zipPath,
        outputFilename: `${baseName}_split.zip`,
        outputMime: 'application/zip',
        outputBytes: fs.statSync(zipPath).size,
        meta: { pageCount: total, note: `Split into ${groups.length} PDF files.` },
      };
    }

    case 'compress-pdf': {
      const presetMap: Record<string, string> = {
        screen: '/screen',
        ebook: '/ebook',
        printer: '/printer',
      };
      const presetKey = String(options.preset || 'ebook');
      const gsPreset = presetMap[presetKey] || '/ebook';
      const outPath = path.join(outputDir, `${baseName}_compressed.pdf`);

      await runGhostscript([
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=pdfwrite',
        '-dCompatibilityLevel=1.4',
        `-dPDFSETTINGS=${gsPreset}`,
        '-dDetectDuplicateImages=true',
        '-dCompressFonts=true',
        '-dSubsetFonts=true',
        `-sOutputFile=${outPath}`,
        files[0].tempPath,
      ]);

      const pageCount = await verifyPdfOutput(outPath);
      const outSize = fs.statSync(outPath).size;
      const inSize = files[0].sizeBytes;
      const reductionPercent =
        inSize > 0 ? Math.round(((inSize - outSize) / inSize) * 100) : 0;

      return {
        outputPath: outPath,
        outputFilename: `${baseName}_compressed.pdf`,
        outputMime: 'application/pdf',
        outputBytes: outSize,
        meta: {
          pageCount,
          reductionPercent,
          note:
            reductionPercent > 0
              ? `Reduced file size by ${reductionPercent}% (${presetKey} preset).`
              : `Processed with ${presetKey} preset. Original file was already tightly optimized.`,
        },
      };
    }

    case 'pdf-to-images': {
      const format = String(options.format || 'png') === 'jpg' ? 'jpg' : 'png';
      const dpiVal = Number(options.dpi || 150);
      const dpi = [72, 150, 300].includes(dpiVal) ? dpiVal : 150;
      const total = files[0].pageCount || 1;
      const rangeInput = String(options.ranges || '').trim();
      const targetPages = rangeInput
        ? parsePageRanges(rangeInput, total)
        : Array.from({ length: total }, (_, i) => i + 1);

      const device = format === 'jpg' ? 'jpeg' : 'png16m';
      const ext = format === 'jpg' ? 'jpg' : 'png';
      const renderedPaths: Array<{ page: number; filePath: string; archiveName: string }> = [];

      for (const pageNum of targetPages) {
        const outFile = path.join(outputDir, `${baseName}_page_${pageNum}.${ext}`);
        await runGhostscript([
          '-q',
          '-dNOPAUSE',
          '-dBATCH',
          `-sDEVICE=${device}`,
          `-r${dpi}`,
          `-dFirstPage=${pageNum}`,
          `-dLastPage=${pageNum}`,
          `-sOutputFile=${outFile}`,
          files[0].tempPath,
        ]);
        if (!fs.existsSync(outFile)) {
          throw new ToolError('PROCESSING_FAILED', `Failed to render page ${pageNum}.`, 500);
        }
        renderedPaths.push({
          page: pageNum,
          filePath: outFile,
          archiveName: `${baseName}_page_${String(pageNum).padStart(3, '0')}.${ext}`,
        });
      }

      const previewImages = renderedPaths.slice(0, 6).map((item) => {
        const b64 = fs.readFileSync(item.filePath).toString('base64');
        return `data:image/${format === 'jpg' ? 'jpeg' : 'png'};base64,${b64}`;
      });

      if (renderedPaths.length === 1) {
        const single = renderedPaths[0];
        return {
          outputPath: single.filePath,
          outputFilename: single.archiveName,
          outputMime: format === 'jpg' ? 'image/jpeg' : 'image/png',
          outputBytes: fs.statSync(single.filePath).size,
          meta: { pageCount: 1, previewImages },
        };
      }

      const zipPath = path.join(outputDir, `${baseName}_${ext}.zip`);
      await createZipFromFiles(
        renderedPaths.map((r) => ({ filePath: r.filePath, archiveName: r.archiveName })),
        zipPath
      );
      return {
        outputPath: zipPath,
        outputFilename: `${baseName}_${ext}.zip`,
        outputMime: 'application/zip',
        outputBytes: fs.statSync(zipPath).size,
        meta: {
          pageCount: renderedPaths.length,
          previewImages,
          note: `Rendered ${renderedPaths.length} pages at ${dpi} DPI.`,
        },
      };
    }

    case 'images-to-pdf': {
      const pageSize = String(options.pageSize || 'a4'); // 'a4' | 'letter' | 'fit'
      const orientation = String(options.orientation || 'auto'); // 'auto' | 'portrait' | 'landscape'
      const marginMode = String(options.margin || 'small'); // 'none' | 'small' | 'medium'
      const marginPt = marginMode === 'none' ? 0 : marginMode === 'medium' ? 36 : 18;

      const pdfDoc = await PDFDocument.create();

      for (const file of files) {
        const imgBytes = fs.readFileSync(file.tempPath);
        const img =
          file.kind === 'png' ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
        const imgW = img.width;
        const imgH = img.height;

        let pageW: number;
        let pageH: number;

        if (pageSize === 'fit') {
          pageW = imgW + marginPt * 2;
          pageH = imgH + marginPt * 2;
        } else {
          const baseW = pageSize === 'letter' ? 612 : 595.28;
          const baseH = pageSize === 'letter' ? 792 : 841.89;
          const useLandscape =
            orientation === 'landscape' || (orientation === 'auto' && imgW > imgH);
          pageW = useLandscape ? baseH : baseW;
          pageH = useLandscape ? baseW : baseH;
        }

        const page = pdfDoc.addPage([pageW, pageH]);
        const availW = Math.max(10, pageW - marginPt * 2);
        const availH = Math.max(10, pageH - marginPt * 2);
        const scale = Math.min(availW / imgW, availH / imgH);
        const drawW = imgW * scale;
        const drawH = imgH * scale;
        const x = (pageW - drawW) / 2;
        const y = (pageH - drawH) / 2;

        page.drawImage(img, { x, y, width: drawW, height: drawH });
      }

      const outPath = path.join(outputDir, 'images_combined.pdf');
      fs.writeFileSync(outPath, await pdfDoc.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: 'pdf-ruzo-images.pdf',
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount },
      };
    }

    case 'rotate-pdf': {
      const angle = Number(options.angle || 90);
      if (![90, 180, 270].includes(angle)) {
        throw new ToolError('VALIDATION_ERROR', 'Rotation angle must be 90, 180, or 270 degrees.');
      }
      const doc = await PDFDocument.load(fs.readFileSync(files[0].tempPath));
      const total = doc.getPageCount();
      const rangeInput = String(options.ranges || '').trim();
      const targetPages = rangeInput
        ? parsePageRanges(rangeInput, total)
        : Array.from({ length: total }, (_, i) => i + 1);

      for (const p of targetPages) {
        const page = doc.getPage(p - 1);
        const current = page.getRotation().angle;
        page.setRotation(degrees((current + angle) % 360));
      }

      const outPath = path.join(outputDir, `${baseName}_rotated.pdf`);
      fs.writeFileSync(outPath, await doc.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_rotated.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount },
      };
    }

    case 'watermark-pdf': {
      const text = String(options.text || '').trim();
      if (!text) {
        throw new ToolError('VALIDATION_ERROR', 'Watermark text is required.');
      }
      const opacity = Math.max(0.05, Math.min(0.95, Number(options.opacity ?? 0.3)));
      const fontSize = Math.max(10, Math.min(120, Number(options.fontSize ?? 42)));
      const rotation = Math.max(-180, Math.min(180, Number(options.rotation ?? 45)));
      const position = String(options.position || 'center');
      const colorHex = String(options.color || '#dc2626');

      const doc = await PDFDocument.load(fs.readFileSync(files[0].tempPath));
      const font = await doc.embedFont(StandardFonts.HelveticaBold);
      const total = doc.getPageCount();
      const rangeInput = String(options.ranges || '').trim();
      const targetPages = rangeInput
        ? parsePageRanges(rangeInput, total)
        : Array.from({ length: total }, (_, i) => i + 1);

      const parsedHex = colorHex.replace('#', '');
      const r = parseInt(parsedHex.slice(0, 2) || 'dc', 16) / 255;
      const g = parseInt(parsedHex.slice(2, 4) || '26', 16) / 255;
      const b = parseInt(parsedHex.slice(4, 6) || '26', 16) / 255;

      for (const p of targetPages) {
        const page = doc.getPage(p - 1);
        const { width, height } = page.getSize();
        const textWidth = font.widthOfTextAtSize(text, fontSize);

        let x = (width - textWidth) / 2;
        let y = height / 2;
        if (position === 'top-left') {
          x = 40;
          y = height - fontSize - 40;
        } else if (position === 'top-right') {
          x = Math.max(20, width - textWidth - 40);
          y = height - fontSize - 40;
        } else if (position === 'bottom-left') {
          x = 40;
          y = 40;
        } else if (position === 'bottom-right') {
          x = Math.max(20, width - textWidth - 40);
          y = 40;
        }

        page.drawText(text, {
          x,
          y,
          size: fontSize,
          font,
          color: rgb(isNaN(r) ? 0.8 : r, isNaN(g) ? 0.15 : g, isNaN(b) ? 0.15 : b),
          opacity,
          rotate: degrees(rotation),
        });
      }

      const outPath = path.join(outputDir, `${baseName}_watermarked.pdf`);
      fs.writeFileSync(outPath, await doc.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_watermarked.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount },
      };
    }

    case 'add-page-numbers': {
      const position = String(options.position || 'bottom-center');
      const startNumber = Math.max(1, Number(options.startNumber || 1));
      const format = String(options.format || '1 of N');
      const margin = Math.max(8, Math.min(72, Number(options.margin ?? 20)));
      const fontSize = Math.max(8, Math.min(24, Number(options.fontSize ?? 11)));

      const doc = await PDFDocument.load(fs.readFileSync(files[0].tempPath));
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const total = doc.getPageCount();
      const rangeInput = String(options.ranges || '').trim();
      const targetPages = rangeInput
        ? parsePageRanges(rangeInput, total)
        : Array.from({ length: total }, (_, i) => i + 1);

      targetPages.forEach((p, idx) => {
        const page = doc.getPage(p - 1);
        const { width, height } = page.getSize();
        const displayNum = startNumber + idx;
        const totalDisplay = startNumber + targetPages.length - 1;

        let label = `${displayNum}`;
        if (format === 'Page 1') label = `Page ${displayNum}`;
        else if (format === '1 of N') label = `${displayNum} of ${totalDisplay}`;
        else if (format === 'Page 1 of N') label = `Page ${displayNum} of ${totalDisplay}`;

        const textW = font.widthOfTextAtSize(label, fontSize);
        const y = position.startsWith('top') ? height - margin - fontSize : margin;
        let x = (width - textW) / 2;
        if (position.endsWith('left')) x = margin;
        else if (position.endsWith('right')) x = Math.max(margin, width - textW - margin);

        page.drawText(label, {
          x,
          y,
          size: fontSize,
          font,
          color: rgb(0.18, 0.22, 0.28),
        });
      });

      const outPath = path.join(outputDir, `${baseName}_numbered.pdf`);
      fs.writeFileSync(outPath, await doc.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_numbered.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount },
      };
    }

    case 'extract-pages': {
      const src = await PDFDocument.load(fs.readFileSync(files[0].tempPath));
      const total = src.getPageCount();
      const pages = parsePageRanges(String(options.ranges || ''), total);
      const mode = String(options.outputMode || 'single'); // 'single' | 'separate'

      if (mode === 'single' || pages.length === 1) {
        const outDoc = await PDFDocument.create();
        const copied = await outDoc.copyPages(
          src,
          pages.map((p) => p - 1)
        );
        copied.forEach((p) => outDoc.addPage(p));
        const outPath = path.join(outputDir, `${baseName}_extracted.pdf`);
        fs.writeFileSync(outPath, await outDoc.save());
        const pageCount = await verifyPdfOutput(outPath);
        return {
          outputPath: outPath,
          outputFilename: `${baseName}_extracted.pdf`,
          outputMime: 'application/pdf',
          outputBytes: fs.statSync(outPath).size,
          meta: { pageCount },
        };
      }

      const zipEntries: Array<{ filePath: string; archiveName: string }> = [];
      for (const p of pages) {
        const outDoc = await PDFDocument.create();
        const [copied] = await outDoc.copyPages(src, [p - 1]);
        outDoc.addPage(copied);
        const name = `${baseName}_page_${p}.pdf`;
        const pPath = path.join(outputDir, name);
        fs.writeFileSync(pPath, await outDoc.save());
        zipEntries.push({ filePath: pPath, archiveName: name });
      }
      const zipPath = path.join(outputDir, `${baseName}_extracted_pages.zip`);
      await createZipFromFiles(zipEntries, zipPath);
      return {
        outputPath: zipPath,
        outputFilename: `${baseName}_extracted_pages.zip`,
        outputMime: 'application/zip',
        outputBytes: fs.statSync(zipPath).size,
        meta: { pageCount: pages.length },
      };
    }

    case 'organize-pdf': {
      const rawPlan = options.pagePlan;
      let plan: Array<{ pageNumber: number; rotate: number }> = [];
      if (typeof rawPlan === 'string') {
        try {
          plan = JSON.parse(rawPlan);
        } catch {
          throw new ToolError('VALIDATION_ERROR', 'Invalid page organization plan.');
        }
      } else if (Array.isArray(rawPlan)) {
        plan = rawPlan as Array<{ pageNumber: number; rotate: number }>;
      }

      if (!Array.isArray(plan) || plan.length === 0) {
        throw new ToolError('VALIDATION_ERROR', 'At least one page must remain in the document.');
      }

      const src = await PDFDocument.load(fs.readFileSync(files[0].tempPath));
      const total = src.getPageCount();
      const outDoc = await PDFDocument.create();

      for (const item of plan) {
        const pNum = Number(item.pageNumber);
        const rot = Number(item.rotate || 0);
        if (!Number.isInteger(pNum) || pNum < 1 || pNum > total) {
          throw new ToolError('VALIDATION_ERROR', `Invalid page index ${pNum} in page plan.`);
        }
        const [copied] = await outDoc.copyPages(src, [pNum - 1]);
        if (rot % 360 !== 0) {
          const cur = copied.getRotation().angle;
          copied.setRotation(degrees((cur + rot) % 360));
        }
        outDoc.addPage(copied);
      }

      const outPath = path.join(outputDir, `${baseName}_organized.pdf`);
      fs.writeFileSync(outPath, await outDoc.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_organized.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount },
      };
    }

    case 'protect-pdf': {
      const userPassword = String(options.password || '');
      if (userPassword.length < 4) {
        throw new ToolError('VALIDATION_ERROR', 'Please enter an open password of at least 4 characters.');
      }
      const allowPrint = options.allowPrint !== false && options.allowPrint !== 'false';
      const allowCopy = options.allowCopy !== false && options.allowCopy !== 'false';
      const allowModify = options.allowModify === true || options.allowModify === 'true';

      // PDF permission bitmask (signed 32-bit standard flags)
      // Bit 3 (4): print, Bit 4 (8): modify, Bit 5 (16): copy
      let perm = -3904; // base reserved bits
      if (allowPrint) perm |= 4 | 2048;
      if (allowModify) perm |= 8 | 32;
      if (allowCopy) perm |= 16 | 512;

      const ownerPassword = `${userPassword}_owner_${Date.now().toString(36)}`;
      const outPath = path.join(outputDir, `${baseName}_protected.pdf`);

      await runGhostscript([
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=pdfwrite',
        `-sOwnerPassword=${ownerPassword}`,
        `-sUserPassword=${userPassword}`,
        '-dEncryptionR=3',
        '-dKeyLength=128',
        `-dPermissions=${perm}`,
        `-sOutputFile=${outPath}`,
        files[0].tempPath,
      ]);

      if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 64) {
        throw new ToolError('PROCESSING_FAILED', 'Protected PDF output could not be verified.', 500);
      }

      return {
        outputPath: outPath,
        outputFilename: `${baseName}_protected.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: {
          pageCount: files[0].pageCount,
          note: 'Encrypted with 128-bit PDF protection. Password was not logged or stored.',
        },
      };
    }

    case 'unlock-pdf': {
      const password = String(options.password || '');
      if (!password) {
        throw new ToolError('PASSWORD_REQUIRED', 'Please enter the PDF password to unlock this file.');
      }

      const outPath = path.join(outputDir, `${baseName}_unlocked.pdf`);
      await runGhostscript([
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=pdfwrite',
        `-sPDFPassword=${password}`,
        `-sOutputFile=${outPath}`,
        files[0].tempPath,
      ]);

      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_unlocked.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount, note: 'Password removed after verification. Password was not stored.' },
      };
    }

    case 'pdf-to-text': {
      const pages = await extractPdfTextLayout(files[0].tempPath);
      const includeHeaders = options.includePageHeaders !== false && options.includePageHeaders !== 'false';
      let emptyPages = 0;

      const blocks = pages.map((p) => {
        if (!p.text.trim()) emptyPages++;
        const content = p.text.trim() || '[No selectable text detected on this page — may be scanned image]';
        return includeHeaders ? `--- Page ${p.pageNumber} ---\n${content}` : content;
      });

      const fullText = blocks.join('\n\n');
      const outPath = path.join(outputDir, `${baseName}.txt`);
      fs.writeFileSync(outPath, fullText, 'utf8');

      return {
        outputPath: outPath,
        outputFilename: `${baseName}.txt`,
        outputMime: 'text/plain; charset=utf-8',
        outputBytes: fs.statSync(outPath).size,
        meta: {
          pageCount: pages.length,
          extractedTextPreview: fullText.slice(0, 4000),
          note:
            emptyPages > 0
              ? `${emptyPages} page(s) contained no selectable text (OCR is not active on this server).`
              : `Extracted selectable text from ${pages.length} page(s).`,
        },
      };
    }

    case 'pdf-to-word': {
      const pages = await extractPdfTextLayout(files[0].tempPath);
      const docChildren: Paragraph[] = [];
      let emptyPages = 0;

      pages.forEach((page, pIdx) => {
        if (pIdx > 0) {
          docChildren.push(new Paragraph({ pageBreakBefore: true, children: [] }));
        }
        if (page.lines.length === 0) {
          emptyPages++;
          docChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `[Page ${page.pageNumber}: No selectable text found — scanned page or vector artwork]`,
                  italics: true,
                }),
              ],
            })
          );
          return;
        }

        const medianH =
          page.lines.map((l) => l.avgHeight).sort((a, b) => a - b)[
            Math.floor(page.lines.length / 2)
          ] || 11;

        for (const line of page.lines) {
          const isHeading = line.avgHeight >= medianH * 1.25 && line.lineText.length < 110;
          docChildren.push(
            new Paragraph({
              heading: isHeading ? HeadingLevel.HEADING_2 : undefined,
              spacing: { after: isHeading ? 160 : 100 },
              children: [
                new TextRun({
                  text: line.lineText,
                  bold: isHeading,
                }),
              ],
            })
          );
        }
      });

      const wordDoc = new Document({
        sections: [{ children: docChildren }],
      });
      const buffer = await Packer.toBuffer(wordDoc);
      const outPath = path.join(outputDir, `${baseName}.docx`);
      fs.writeFileSync(outPath, buffer);

      return {
        outputPath: outPath,
        outputFilename: `${baseName}.docx`,
        outputMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        outputBytes: fs.statSync(outPath).size,
        meta: {
          pageCount: pages.length,
          note:
            emptyPages > 0
              ? `Converted ${pages.length} pages; ${emptyPages} page(s) had no selectable text.`
              : `Converted selectable text structure from ${pages.length} page(s) to DOCX.`,
        },
      };
    }

    case 'pdf-to-excel': {
      const pages = await extractPdfTextLayout(files[0].tempPath);
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'PDF Ruzo';
      workbook.created = new Date();

      let totalRows = 0;
      for (const page of pages) {
        const sheet = workbook.addWorksheet(`Page ${page.pageNumber}`);
        if (page.lines.length === 0) {
          sheet.addRow(['[No selectable text or table coordinates detected on this page]']);
          continue;
        }

        // Cluster X-positions across items on this page to infer column buckets
        for (const line of page.lines) {
          const cells: string[] = [];
          let currentCell = '';
          let prevEndX: number | null = null;

          for (const item of line.items) {
            if (prevEndX !== null && item.x - prevEndX > 22) {
              cells.push(currentCell.trim());
              currentCell = item.str;
            } else {
              currentCell = currentCell ? `${currentCell} ${item.str}` : item.str;
            }
            // Estimate character width roughly by font height * 0.52
            prevEndX = item.x + item.str.length * (item.height * 0.52);
          }
          if (currentCell.trim()) {
            cells.push(currentCell.trim());
          }
          if (cells.length > 0) {
            sheet.addRow(cells);
            totalRows++;
          }
        }
      }

      const outPath = path.join(outputDir, `${baseName}.xlsx`);
      await workbook.xlsx.writeFile(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}.xlsx`,
        outputMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        outputBytes: fs.statSync(outPath).size,
        meta: {
          pageCount: pages.length,
          note: `Extracted ${totalRows} text-aligned rows across ${pages.length} worksheet(s). Please verify column alignment in Excel.`,
        },
      };
    }

    case 'pdf-to-pptx': {
      const mode = String(options.mode || 'image-fidelity'); // 'image-fidelity' | 'extracted-text'
      const pptx = new PptxGenJS();
      pptx.layout = 'LAYOUT_16x9';

      if (mode === 'extracted-text') {
        const pages = await extractPdfTextLayout(files[0].tempPath);
        for (const page of pages) {
          const slide = pptx.addSlide();
          slide.addText(`${baseName} — Page ${page.pageNumber}`, {
            x: 0.5,
            y: 0.35,
            w: 9.0,
            h: 0.45,
            fontSize: 16,
            bold: true,
            color: '1E293B',
          });
          const body = page.text.trim() || '[No selectable text on this page]';
          slide.addText(body.slice(0, 3500), {
            x: 0.5,
            y: 0.95,
            w: 9.0,
            h: 4.3,
            fontSize: 11,
            color: '334155',
            valign: 'top',
          });
        }
        const outPath = path.join(outputDir, `${baseName}_text.pptx`);
        await pptx.writeFile({ fileName: outPath });
        return {
          outputPath: outPath,
          outputFilename: `${baseName}_text.pptx`,
          outputMime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          outputBytes: fs.statSync(outPath).size,
          meta: {
            pageCount: pages.length,
            note: `Created ${pages.length} editable text slides.`,
          },
        };
      }

      // Page-as-Image fidelity mode via Ghostscript
      const total = files[0].pageCount || 1;
      const pattern = path.join(outputDir, 'slide_%03d.png');
      await runGhostscript([
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-sDEVICE=png16m',
        '-r150',
        `-sOutputFile=${pattern}`,
        files[0].tempPath,
      ]);

      for (let i = 1; i <= total; i++) {
        const imgPath = path.join(outputDir, `slide_${String(i).padStart(3, '0')}.png`);
        if (fs.existsSync(imgPath)) {
          const slide = pptx.addSlide();
          slide.addImage({
            path: imgPath,
            x: 0.25,
            y: 0.2,
            w: 9.5,
            h: 5.2,
            sizing: { type: 'contain', w: 9.5, h: 5.2 },
          });
        }
      }

      const outPath = path.join(outputDir, `${baseName}_slides.pptx`);
      await pptx.writeFile({ fileName: outPath });
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_slides.pptx`,
        outputMime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        outputBytes: fs.statSync(outPath).size,
        meta: {
          pageCount: total,
          note: `Rendered ${total} page(s) in visual fidelity mode.`,
        },
      };
    }

    case 'pdf-metadata': {
      const doc = await PDFDocument.load(fs.readFileSync(files[0].tempPath));
      if (options.title !== undefined) doc.setTitle(String(options.title));
      if (options.author !== undefined) doc.setAuthor(String(options.author));
      if (options.subject !== undefined) doc.setSubject(String(options.subject));
      if (options.keywords !== undefined) {
        const kw = String(options.keywords)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        doc.setKeywords(kw);
      }
      const outPath = path.join(outputDir, `${baseName}_metadata.pdf`);
      fs.writeFileSync(outPath, await doc.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_metadata.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount, note: 'Document metadata properties updated.' },
      };
    }

    case 'edit-pdf': {
      const rawEdits = options.edits;
      let edits: Array<{
        type: 'text' | 'box';
        pageNumber: number;
        xPct: number;
        yPct: number;
        text?: string;
        fontSize?: number;
        widthPct?: number;
        heightPct?: number;
        color?: string;
        opacity?: number;
      }> = [];
      if (typeof rawEdits === 'string') {
        try {
          edits = JSON.parse(rawEdits);
        } catch {
          throw new ToolError('VALIDATION_ERROR', 'Invalid edits payload.');
        }
      } else if (Array.isArray(rawEdits)) {
        edits = rawEdits as typeof edits;
      }

      if (!Array.isArray(edits) || edits.length === 0) {
        throw new ToolError('VALIDATION_ERROR', 'Please add at least one text or box annotation before exporting.');
      }

      const doc = await PDFDocument.load(fs.readFileSync(files[0].tempPath));
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const total = doc.getPageCount();

      const parseHexRgb = (hex?: string) => {
        const clean = String(hex || '#0f172a').replace('#', '');
        const r = parseInt(clean.slice(0, 2) || '0f', 16) / 255;
        const g = parseInt(clean.slice(2, 4) || '17', 16) / 255;
        const b = parseInt(clean.slice(4, 6) || '2a', 16) / 255;
        return rgb(Number.isNaN(r) ? 0.06 : r, Number.isNaN(g) ? 0.09 : g, Number.isNaN(b) ? 0.16 : b);
      };

      for (const ed of edits) {
        const pNum = Number(ed.pageNumber || 1);
        if (!Number.isInteger(pNum) || pNum < 1 || pNum > total) {
          throw new ToolError('VALIDATION_ERROR', `Page ${pNum} is outside 1–${total}.`);
        }
        const page = doc.getPage(pNum - 1);
        const { width, height } = page.getSize();
        const xPct = Math.max(0, Math.min(95, Number(ed.xPct ?? 10)));
        const yPct = Math.max(0, Math.min(95, Number(ed.yPct ?? 15)));
        const x = (xPct / 100) * width;

        if (ed.type === 'box') {
          const boxW = Math.max(10, (Math.max(2, Math.min(90, Number(ed.widthPct ?? 25))) / 100) * width);
          const boxH = Math.max(8, (Math.max(1, Math.min(60, Number(ed.heightPct ?? 6))) / 100) * height);
          const y = height - (yPct / 100) * height - boxH;
          page.drawRectangle({
            x,
            y: Math.max(0, y),
            width: boxW,
            height: boxH,
            color: parseHexRgb(ed.color || '#fef08a'),
            opacity: Math.max(0.1, Math.min(1, Number(ed.opacity ?? 0.45))),
          });
        } else {
          const textVal = String(ed.text || '').trim();
          if (!textVal) {
            throw new ToolError('VALIDATION_ERROR', 'Text annotation cannot be empty.');
          }
          const size = Math.max(8, Math.min(72, Number(ed.fontSize ?? 14)));
          const y = Math.max(10, height - (yPct / 100) * height - size);
          page.drawText(textVal.slice(0, 500), {
            x,
            y,
            size,
            font,
            color: parseHexRgb(ed.color || '#0f172a'),
          });
        }
      }

      const outPath = path.join(outputDir, `${baseName}_edited.pdf`);
      fs.writeFileSync(outPath, await doc.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_edited.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount, note: `Applied ${edits.length} edit(s) across the PDF.` },
      };
    }

    case 'sign-pdf': {
      const dataUrl = String(options.signatureDataUrl || '');
      const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        throw new ToolError('VALIDATION_ERROR', 'Please draw or generate a signature before signing.');
      }
      const pngBytes = Buffer.from(match[1], 'base64');
      if (pngBytes.length < 32 || pngBytes.length > 2 * 1024 * 1024) {
        throw new ToolError('INVALID_FILE', 'Signature image payload is invalid or too large.');
      }

      const doc = await PDFDocument.load(fs.readFileSync(files[0].tempPath));
      const total = doc.getPageCount();
      const targetPage = Math.max(1, Number(options.pageNumber || total));
      if (targetPage > total) {
        throw new ToolError('VALIDATION_ERROR', `Page ${targetPage} is outside 1–${total}.`);
      }

      const pngImage = await doc.embedPng(pngBytes);
      const page = doc.getPage(targetPage - 1);
      const { width, height } = page.getSize();
      const widthPct = Math.max(10, Math.min(60, Number(options.widthPct ?? 26)));
      const drawW = (widthPct / 100) * width;
      const drawH = (pngImage.height / Math.max(1, pngImage.width)) * drawW;

      const placement = String(options.placement || 'bottom-right');
      let x = width - drawW - 40;
      let y = 40;
      if (placement === 'bottom-left') {
        x = 40;
        y = 40;
      } else if (placement === 'bottom-center') {
        x = (width - drawW) / 2;
        y = 40;
      } else if (placement === 'center') {
        x = (width - drawW) / 2;
        y = (height - drawH) / 2;
      } else if (placement === 'custom') {
        const xPct = Math.max(0, Math.min(90, Number(options.xPct ?? 65)));
        const yPct = Math.max(0, Math.min(90, Number(options.yPct ?? 80)));
        x = (xPct / 100) * width;
        y = Math.max(10, height - (yPct / 100) * height - drawH);
      }

      page.drawImage(pngImage, {
        x: Math.max(10, x),
        y: Math.max(10, y),
        width: drawW,
        height: drawH,
      });

      const outPath = path.join(outputDir, `${baseName}_signed.pdf`);
      fs.writeFileSync(outPath, await doc.save());
      const pageCount = await verifyPdfOutput(outPath);
      return {
        outputPath: outPath,
        outputFilename: `${baseName}_signed.pdf`,
        outputMime: 'application/pdf',
        outputBytes: fs.statSync(outPath).size,
        meta: { pageCount, note: `Placed signature on page ${targetPage}.` },
      };
    }

    default:
      throw new ToolError('UNSUPPORTED_CONVERSION', `Tool "${toolKey}" is not supported.`);
  }
}
