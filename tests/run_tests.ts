import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { runPdfTool, inspectPdfMetadata, renderPageThumbnails } from '../server/pdfEngine.ts';
import { validateUploadedFiles, ToolError } from '../server/uploadValidator.ts';
import { resolveSafeStoragePath, createJobWorkspace, cleanupJobAll } from '../server/storage.ts';
import { hashPassword, verifyPassword, signAccessToken, verifyAccessToken } from '../server/security.ts';

async function createSamplePdf(outPath: string, pagesText: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const txt of pagesText) {
    const p = doc.addPage([595, 842]);
    p.drawText(txt, { x: 60, y: 740, size: 16, font });
    p.drawText('ColumnA   ColumnB   1234', { x: 60, y: 700, size: 11, font });
  }
  doc.setTitle('Sample Ruzo PDF');
  doc.setAuthor('QA Runner');
  fs.writeFileSync(outPath, await doc.save());
}

// Minimal valid 1x1 PNG
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea7d660410000000049454e44ae426082',
  'hex'
);

async function runTests() {
  const ws = createJobWorkspace('test-suite-tmp');
  try {
    const pdfA = path.join(ws.inputDir, 'a.pdf');
    const pdfB = path.join(ws.inputDir, 'b.pdf');
    const pngA = path.join(ws.inputDir, 'img.png');
    const badFile = path.join(ws.inputDir, 'bad.pdf');

    await createSamplePdf(pdfA, ['Page One Heading\nHello world', 'Page Two Heading\nSecond page']);
    await createSamplePdf(pdfB, ['Third Document Page']);
    fs.writeFileSync(pngA, TINY_PNG);
    fs.writeFileSync(badFile, 'NOT A PDF CONTENT');

    const mkMulter = (filePath: string, originalname: string, mimetype: string) =>
      ({
        path: filePath,
        originalname,
        mimetype,
        size: fs.statSync(filePath).size,
      }) as Express.Multer.File;

    // 1. Security helpers & Path Traversal
    const pwHash = hashPassword('StrongPass123!');
    assert.equal(verifyPassword('StrongPass123!', pwHash), true);
    assert.equal(verifyPassword('WrongPass', pwHash), false);
    const tok = signAccessToken({ sub: 'u1', role: 'admin' });
    assert.equal(verifyAccessToken(tok)?.sub, 'u1');
    assert.throws(() => resolveSafeStoragePath('../../etc/passwd'));

    // 2. Validator checks (valid + invalid magic bytes)
    await assert.rejects(
      () =>
        validateUploadedFiles([mkMulter(badFile, 'bad.pdf', 'application/pdf')], {
          allowedKinds: ['pdf'],
          maxFileMb: 25,
          maxPages: 100,
        }),
      (err: unknown) => err instanceof ToolError && err.code === 'INVALID_FILE'
    );

    const valA = await validateUploadedFiles([mkMulter(pdfA, 'a.pdf', 'application/pdf')], {
      allowedKinds: ['pdf'],
      maxFileMb: 25,
      maxPages: 100,
    });
    const valB = await validateUploadedFiles([mkMulter(pdfB, 'b.pdf', 'application/pdf')], {
      allowedKinds: ['pdf'],
      maxFileMb: 25,
      maxPages: 100,
    });
    const valImg = await validateUploadedFiles([mkMulter(pngA, 'img.png', 'image/png')], {
      allowedKinds: ['png', 'jpg'],
      maxFileMb: 25,
      maxPages: 100,
    });

    // 3. Test all 17 tools
    const merged = await runPdfTool('merge-pdf', [...valA, ...valB], ws.outputDir, {});
    assert.equal(merged.meta?.pageCount, 3);

    const split = await runPdfTool('split-pdf', valA, ws.outputDir, { mode: 'every-page' });
    assert.equal(split.outputMime, 'application/zip');
    await assert.rejects(() =>
      runPdfTool('split-pdf', valA, ws.outputDir, { mode: 'ranges', ranges: '1-99' })
    );

    const compressed = await runPdfTool('compress-pdf', valA, ws.outputDir, { preset: 'ebook' });
    assert.ok(compressed.outputBytes > 0);

    const toImg = await runPdfTool('pdf-to-images', valA, ws.outputDir, { format: 'png', dpi: 72 });
    assert.equal(toImg.outputMime, 'application/zip');
    assert.ok((toImg.meta?.previewImages?.length || 0) === 2);

    const imgToPdf = await runPdfTool('images-to-pdf', valImg, ws.outputDir, { pageSize: 'a4' });
    assert.equal(imgToPdf.meta?.pageCount, 1);

    const rotated = await runPdfTool('rotate-pdf', valA, ws.outputDir, { angle: 90, ranges: '1' });
    assert.equal(rotated.meta?.pageCount, 2);

    const watermarked = await runPdfTool('watermark-pdf', valA, ws.outputDir, { text: 'DRAFT' });
    assert.equal(watermarked.meta?.pageCount, 2);

    const numbered = await runPdfTool('add-page-numbers', valA, ws.outputDir, { format: '1 of N' });
    assert.equal(numbered.meta?.pageCount, 2);

    const extracted = await runPdfTool('extract-pages', valA, ws.outputDir, { ranges: '2', outputMode: 'single' });
    assert.equal(extracted.meta?.pageCount, 1);

    const thumbs = await renderPageThumbnails(pdfA, ws.outputDir, 10);
    assert.equal(thumbs.thumbnails.length, 2);
    const organized = await runPdfTool('organize-pdf', valA, ws.outputDir, {
      pagePlan: [
        { pageNumber: 2, rotate: 90 },
        { pageNumber: 1, rotate: 0 },
      ],
    });
    assert.equal(organized.meta?.pageCount, 2);

    const protectedRes = await runPdfTool('protect-pdf', valA, ws.outputDir, {
      password: 'ruzo-secret-pw',
      allowPrint: true,
      allowCopy: false,
    });
    assert.ok(protectedRes.outputBytes > 0);

    const valEnc = await validateUploadedFiles(
      [mkMulter(protectedRes.outputPath, 'enc.pdf', 'application/pdf')],
      { allowedKinds: ['pdf'], maxFileMb: 25, maxPages: 100, allowEncryptedPdf: true }
    );
    await assert.rejects(
      () => runPdfTool('unlock-pdf', valEnc, ws.outputDir, { password: 'wrong-password' }),
      (err: unknown) => err instanceof ToolError && err.code === 'WRONG_PASSWORD'
    );
    const unlocked = await runPdfTool('unlock-pdf', valEnc, ws.outputDir, {
      password: 'ruzo-secret-pw',
    });
    assert.equal(unlocked.meta?.pageCount, 2);

    const toText = await runPdfTool('pdf-to-text', valA, ws.outputDir, { includePageHeaders: true });
    assert.ok((toText.meta?.extractedTextPreview || '').includes('Page One Heading'));

    const toWord = await runPdfTool('pdf-to-word', valA, ws.outputDir, {});
    assert.ok(toWord.outputFilename.endsWith('.docx') && toWord.outputBytes > 100);

    const toExcel = await runPdfTool('pdf-to-excel', valA, ws.outputDir, {});
    assert.ok(toExcel.outputFilename.endsWith('.xlsx') && toExcel.outputBytes > 100);

    const toPptxImg = await runPdfTool('pdf-to-pptx', valA, ws.outputDir, { mode: 'image-fidelity' });
    assert.ok(toPptxImg.outputFilename.endsWith('.pptx') && toPptxImg.outputBytes > 1000);

    const toPptxTxt = await runPdfTool('pdf-to-pptx', valA, ws.outputDir, { mode: 'extracted-text' });
    assert.ok(toPptxTxt.outputFilename.endsWith('.pptx') && toPptxTxt.outputBytes > 1000);

    const metaBefore = await inspectPdfMetadata(pdfA);
    assert.equal(metaBefore.title, 'Sample Ruzo PDF');
    const metaEdited = await runPdfTool('pdf-metadata', valA, ws.outputDir, {
      title: 'Updated Title',
      author: 'PDF Ruzo',
    });
    const metaAfter = await inspectPdfMetadata(metaEdited.outputPath);
    assert.equal(metaAfter.title, 'Updated Title');

    const edited = await runPdfTool('edit-pdf', valA, ws.outputDir, {
      edits: [
        { type: 'text', pageNumber: 1, xPct: 10, yPct: 10, text: 'QA Stamp', fontSize: 14, color: '#dc2626' },
        { type: 'box', pageNumber: 1, xPct: 10, yPct: 20, widthPct: 30, heightPct: 5, color: '#fef08a', opacity: 0.4 },
      ],
    });
    assert.equal(edited.meta?.pageCount, 2);

    const signed = await runPdfTool('sign-pdf', valA, ws.outputDir, {
      signatureDataUrl: `data:image/png;base64,${TINY_PNG.toString('base64')}`,
      pageNumber: 2,
      placement: 'bottom-right',
      widthPct: 25,
    });
    assert.equal(signed.meta?.pageCount, 2);

    console.log('ALL 19 PDF TOOLS & SECURITY ASSERTIONS PASSED');
  } finally {
    cleanupJobAll('test-suite-tmp');
  }
}

runTests().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
