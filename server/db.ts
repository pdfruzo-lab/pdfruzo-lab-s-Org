import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type { PdfTool, SiteContentMap } from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

const DB_PATH = path.join(DATA_DIR, 'pdf_ruzo.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    app_status TEXT NOT NULL DEFAULT 'active' CHECK (app_status IN ('active', 'suspended')),
    email_verified INTEGER NOT NULL DEFAULT 1,
    preferences_json TEXT NOT NULL DEFAULT '{"theme":"light","autoDeleteAfterDownload":false}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pdf_tools (
    tool_key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    max_file_mb INTEGER NOT NULL DEFAULT 25,
    max_pages INTEGER NOT NULL DEFAULT 100,
    sort_order INTEGER NOT NULL DEFAULT 0,
    limitations_note TEXT
  );

  CREATE TABLE IF NOT EXISTS conversion_jobs (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    guest_token_hash TEXT,
    tool_key TEXT NOT NULL,
    filenames_json TEXT NOT NULL,
    sizes_json TEXT NOT NULL,
    total_input_bytes INTEGER NOT NULL DEFAULT 0,
    output_bytes INTEGER,
    output_filename TEXT,
    output_mime TEXT,
    output_rel_path TEXT,
    status TEXT NOT NULL,
    error_code TEXT,
    error_message TEXT,
    meta_json TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    expires_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_jobs_user_created ON conversion_jobs(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_jobs_expires ON conversion_jobs(expires_at, status);

  CREATE TABLE IF NOT EXISTS faqs (
    id TEXT PRIMARY KEY,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
    publish_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS site_content (
    content_key TEXT PRIMARY KEY,
    content_value TEXT NOT NULL,
    updated_by TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id TEXT PRIMARY KEY,
    admin_user_id TEXT NOT NULL,
    admin_email TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    safe_details_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS contact_messages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

export const TOOL_STATIC_META: Record<
  string,
  { acceptedExtensions: string[]; multiFile: boolean; popular?: boolean }
> = {
  'merge-pdf': { acceptedExtensions: ['.pdf'], multiFile: true, popular: true },
  'split-pdf': { acceptedExtensions: ['.pdf'], multiFile: false, popular: true },
  'compress-pdf': { acceptedExtensions: ['.pdf'], multiFile: false, popular: true },
  'pdf-to-images': { acceptedExtensions: ['.pdf'], multiFile: false, popular: true },
  'images-to-pdf': { acceptedExtensions: ['.jpg', '.jpeg', '.png'], multiFile: true, popular: true },
  'rotate-pdf': { acceptedExtensions: ['.pdf'], multiFile: false },
  'watermark-pdf': { acceptedExtensions: ['.pdf'], multiFile: false },
  'add-page-numbers': { acceptedExtensions: ['.pdf'], multiFile: false },
  'extract-pages': { acceptedExtensions: ['.pdf'], multiFile: false },
  'organize-pdf': { acceptedExtensions: ['.pdf'], multiFile: false, popular: true },
  'protect-pdf': { acceptedExtensions: ['.pdf'], multiFile: false },
  'unlock-pdf': { acceptedExtensions: ['.pdf'], multiFile: false },
  'pdf-to-word': { acceptedExtensions: ['.pdf'], multiFile: false },
  'pdf-to-excel': { acceptedExtensions: ['.pdf'], multiFile: false },
  'pdf-to-pptx': { acceptedExtensions: ['.pdf'], multiFile: false },
  'pdf-to-text': { acceptedExtensions: ['.pdf'], multiFile: false },
  'pdf-metadata': { acceptedExtensions: ['.pdf'], multiFile: false },
  'edit-pdf': { acceptedExtensions: ['.pdf'], multiFile: false },
  'sign-pdf': { acceptedExtensions: ['.pdf'], multiFile: false, popular: true },
};

const SEED_TOOLS: Omit<PdfTool, 'acceptedExtensions' | 'multiFile' | 'popular'>[] = [
  {
    toolKey: 'merge-pdf',
    name: 'Merge PDF',
    description: 'Combine two or more PDF documents into a single file in your chosen order.',
    category: 'Organize',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 1,
    limitationsNote: 'Encrypted PDFs must be unlocked before merging.',
  },
  {
    toolKey: 'split-pdf',
    name: 'Split PDF',
    description: 'Split a PDF by custom page ranges, individual pages, or fixed page groups.',
    category: 'Organize',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 2,
    limitationsNote: 'Multiple resulting files are packaged into a ZIP archive.',
  },
  {
    toolKey: 'compress-pdf',
    name: 'Compress PDF',
    description: 'Optimize embedded images and PDF streams using calibrated Ghostscript presets.',
    category: 'Optimize',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 3,
    limitationsNote: 'Size reduction depends on image density and compression inside the original PDF and is not guaranteed.',
  },
  {
    toolKey: 'pdf-to-images',
    name: 'PDF to JPG / PNG',
    description: 'Render PDF pages into crisp JPG or PNG images at selectable DPI resolution.',
    category: 'Convert from PDF',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 4,
    limitationsNote: 'Multi-page outputs are bundled in a ZIP file; preview shows up to 6 pages.',
  },
  {
    toolKey: 'images-to-pdf',
    name: 'JPG / PNG to PDF',
    description: 'Arrange multiple JPG and PNG images into a properly sized, oriented PDF document.',
    category: 'Convert to PDF',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 5,
    limitationsNote: 'Supports baseline and progressive JPEG and PNG files.',
  },
  {
    toolKey: 'rotate-pdf',
    name: 'Rotate PDF',
    description: 'Rotate all pages or specific page ranges by 90, 180, or 270 degrees.',
    category: 'Organize',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 6,
    limitationsNote: 'Preserves existing page content and annotations.',
  },
  {
    toolKey: 'watermark-pdf',
    name: 'Watermark PDF',
    description: 'Stamp customizable text watermarks with position, opacity, size, and rotation.',
    category: 'Edit & Sign',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 7,
    limitationsNote: 'Applies standard PDF Helvetica text overlays to selected pages.',
  },
  {
    toolKey: 'add-page-numbers',
    name: 'Add Page Numbers',
    description: 'Insert formatted page numbers with configurable margin, starting index, and placement.',
    category: 'Edit & Sign',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 8,
    limitationsNote: 'Adjust margin to avoid overlapping tight document footers.',
  },
  {
    toolKey: 'extract-pages',
    name: 'Extract PDF Pages',
    description: 'Extract chosen pages or ranges into one combined PDF or individual PDFs in a ZIP.',
    category: 'Organize',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 9,
    limitationsNote: 'Page numbers must fall within the document page count.',
  },
  {
    toolKey: 'organize-pdf',
    name: 'Organize PDF',
    description: 'Preview page thumbnails to reorder, rotate, and delete pages before exporting.',
    category: 'Organize',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 10,
    limitationsNote: 'Thumbnails are generated cleanly at preview resolution; deletion requires confirmation.',
  },
  {
    toolKey: 'protect-pdf',
    name: 'Protect PDF',
    description: 'Encrypt a PDF with an open password and configurable print, copy, and edit permissions.',
    category: 'Security',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 11,
    limitationsNote: 'PDF permission flags (print/copy/modify) rely on viewer enforcement and are not foolproof against specialized tools; opening requires the password.',
  },
  {
    toolKey: 'unlock-pdf',
    name: 'Unlock PDF',
    description: 'Remove password protection from an authorized PDF using the correct user-supplied password.',
    category: 'Security',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 12,
    limitationsNote: 'Requires the exact valid password. Password cracking or bypassing is never performed.',
  },
  {
    toolKey: 'pdf-to-word',
    name: 'PDF to Word',
    description: 'Extract selectable text and paragraph flow from a PDF into an editable DOCX file.',
    category: 'Convert from PDF',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 13,
    limitationsNote: 'Best for text-based PDFs. Complex multi-column layouts, embedded vector graphics, custom fonts, and scanned image pages cannot be reconstructed identically.',
  },
  {
    toolKey: 'pdf-to-excel',
    name: 'PDF to Excel',
    description: 'Detect row and column coordinate alignments from selectable PDF text into XLSX sheets.',
    category: 'Convert from PDF',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 14,
    limitationsNote: 'Automated coordinate-based table extraction may require manual cell or column cleanup in Excel, and cannot extract text from scanned images.',
  },
  {
    toolKey: 'pdf-to-pptx',
    name: 'PDF to PowerPoint',
    description: 'Convert PDF pages to PPTX slides in visual Page-as-Image mode or Extracted Text mode.',
    category: 'Convert from PDF',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 15,
    limitationsNote: 'Page-as-Image mode preserves exact visual fidelity as slide images; Extracted Text mode creates editable text frames without complex vector layouts.',
  },
  {
    toolKey: 'pdf-to-text',
    name: 'PDF to Text',
    description: 'Extract clean selectable plain text per page with optional page breaks into a TXT file.',
    category: 'Convert from PDF',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 16,
    limitationsNote: 'Extracts embedded selectable text only. Scanned image-only pages require external OCR (Tesseract is not active on this server).',
  },
  {
    toolKey: 'pdf-metadata',
    name: 'Edit PDF Metadata',
    description: 'Inspect and update document Title, Author, Subject, and Keywords properties.',
    category: 'Edit & Sign',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 17,
    limitationsNote: 'Updates standard PDF info dictionary fields without altering page content.',
  },
  {
    toolKey: 'edit-pdf',
    name: 'Edit PDF',
    description: 'Add text annotations, whiteout/redaction boxes, or highlights onto PDF pages.',
    category: 'Edit & Sign',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 18,
    limitationsNote: 'Overlays new text and vector boxes onto existing pages; embedded source glyphs are not rewritten.',
  },
  {
    toolKey: 'sign-pdf',
    name: 'Sign PDF',
    description: 'Draw or type your signature and place it onto any PDF page at a chosen position.',
    category: 'Edit & Sign',
    isEnabled: true,
    maxFileMb: 25,
    maxPages: 100,
    sortOrder: 19,
    limitationsNote: 'Places a visual PNG signature stamp onto the PDF (not a cryptographic PKCS#7 certificate).',
  },
];

function seedDefaults() {
  const now = new Date().toISOString();

  const insertTool = db.prepare(`
    INSERT OR IGNORE INTO pdf_tools
      (tool_key, name, description, category, is_enabled, max_file_mb, max_pages, sort_order, limitations_note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const t of SEED_TOOLS) {
    insertTool.run(
      t.toolKey,
      t.name,
      t.description,
      t.category,
      t.isEnabled ? 1 : 0,
      t.maxFileMb,
      t.maxPages,
      t.sortOrder,
      t.limitationsNote
    );
  }

  const faqCount = db.prepare('SELECT COUNT(*) as c FROM faqs').get() as { c: number };
  if (faqCount.c === 0) {
    const insertFaq = db.prepare(`
      INSERT INTO faqs (id, question, answer, sort_order, is_published, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `);
    insertFaq.run(
      'faq-1',
      'Where are my PDF files processed and how long are they kept?',
      'All uploads are validated and processed directly on the application server inside isolated temporary job folders. Input uploads are removed immediately after processing completes, and generated output files are automatically deleted after 60 minutes (or sooner if you purge them manually).',
      1,
      now,
      now
    );
    insertFaq.run(
      'faq-2',
      'Do I need an account to use PDF Ruzo tools?',
      'No. Guests can run enabled PDF tools directly with an isolated session token. Creating a free account gives you a personal dashboard, conversion history, and file size tracking.',
      2,
      now,
      now
    );
    insertFaq.run(
      'faq-3',
      'Can PDF Ruzo unlock a PDF if I forgot the password?',
      'No. PDF Ruzo never cracks, brute-forces, or bypasses PDF encryption. Unlock PDF requires the exact authorized password supplied by you.',
      3,
      now,
      now
    );
    insertFaq.run(
      'faq-4',
      'Why do PDF to Word or PDF to Excel conversions sometimes need manual adjustments?',
      'PDF files store visual coordinates rather than semantic paragraphs or spreadsheet formulas. Selectable text and row alignments are reconstructed accurately where possible, while complex layouts or scanned image PDFs may require manual editing.',
      4,
      now,
      now
    );
  }

  const annCount = db.prepare('SELECT COUNT(*) as c FROM announcements').get() as { c: number };
  if (annCount.c === 0) {
    db.prepare(`
      INSERT INTO announcements (id, title, body, status, publish_at, created_at, updated_at)
      VALUES (?, ?, ?, 'published', ?, ?, ?)
    `).run(
      'ann-welcome',
      'Private Server-Side Processing Active',
      'All 17 PDF Ruzo tools run directly on our local processing engine with automatic 60-minute temporary file cleanup.',
      now,
      now,
      now
    );
  }

  const defaultContent: SiteContentMap = {
    about_headline: 'Precision PDF utilities without third-party document exposure.',
    about_body:
      'PDF Ruzo is engineered as a fast, transparent document workbench. Files uploaded for merging, splitting, compression, rendering, security, and office conversion are processed inside isolated temporary directories and cleaned up automatically.',
    contact_email: 'support@pdfruzo.local',
    contact_hours: 'Mon–Fri, 09:00–17:00 UTC',
    privacy_summary:
      'We store only account profile details and minimal job metadata (tool used, filenames, file sizes, timestamps, and status). We never store PDF passwords, extracted document text, or file contents in logs or conversion history. Temporary inputs are deleted immediately after processing, and temporary outputs are deleted after 60 minutes.',
    terms_summary:
      'Use PDF Ruzo only with documents you own or are authorized to modify. Automated password cracking or unauthorized decryption is strictly unsupported. Configurable default limits are 25 MB per file and 100 pages per job.',
    footer_note: 'PDF Ruzo — Private Document Workbench. Temporary files expire after 60 minutes.',
  };

  const insertContent = db.prepare(`
    INSERT OR IGNORE INTO site_content (content_key, content_value, updated_by, updated_at)
    VALUES (?, ?, 'system', ?)
  `);
  for (const [k, v] of Object.entries(defaultContent)) {
    insertContent.run(k, v, now);
  }
}

seedDefaults();
