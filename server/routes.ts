import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { db, TOOL_STATIC_META } from './db.ts';
import {
  hashPassword,
  verifyPassword,
  sha256Hex,
  generateOpaqueToken,
  signAccessToken,
  verifyAccessToken,
  sanitizeDisplayName,
  sanitizePlainText,
  safeDownloadFilename,
  createRateLimiter,
} from './security.ts';
import {
  createJobWorkspace,
  cleanupJobInputs,
  cleanupJobAll,
  resolveSafeStoragePath,
  getRetentionMinutes,
} from './storage.ts';
import { ToolError, validateUploadedFiles } from './uploadValidator.ts';
import {
  runPdfTool,
  inspectPdfMetadata,
  renderPageThumbnails,
  checkDependencies,
} from './pdfEngine.ts';
import type {
  ConversionJobRecord,
  PdfTool,
  UserProfile,
  SiteContentMap,
  ErrorCode,
} from '../shared/types.ts';

interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  appStatus: 'active' | 'suspended';
  emailVerified: boolean;
  preferences: { theme: 'light' | 'dark'; autoDeleteAfterDownload: boolean };
  createdAt: string;
  updatedAt: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser | null;
    }
  }
}

const REFRESH_COOKIE_NAME = 'pdfruzo_refresh';

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      result[k] = decodeURIComponent(v);
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') return proto.split(',')[0].trim() === 'https';
  return req.secure;
}

function setRefreshCookie(req: Request, res: Response, rawToken: string, maxAgeMs: number) {
  const https = isHttpsRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearRefreshCookie(req: Request, res: Response) {
  const https = isHttpsRequest(req);
  const parts = [`${REFRESH_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function mapUserRow(row: Record<string, unknown>): UserProfile {
  let prefs = { theme: 'light' as 'light' | 'dark', autoDeleteAfterDownload: false };
  try {
    const parsed = JSON.parse(String(row.preferences_json || '{}'));
    prefs = {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      autoDeleteAfterDownload: Boolean(parsed.autoDeleteAfterDownload),
    };
  } catch {
    // defaults
  }
  return {
    id: String(row.id),
    email: String(row.email),
    displayName: String(row.display_name),
    role: row.role === 'admin' ? 'admin' : 'user',
    appStatus: row.app_status === 'suspended' ? 'suspended' : 'active',
    emailVerified: Boolean(row.email_verified),
    preferences: prefs,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapToolRow(row: Record<string, unknown>): PdfTool {
  const key = String(row.tool_key);
  const meta = TOOL_STATIC_META[key] || { acceptedExtensions: ['.pdf'], multiFile: false };
  return {
    toolKey: key,
    name: String(row.name),
    description: String(row.description),
    category: row.category as PdfTool['category'],
    isEnabled: Boolean(row.is_enabled),
    maxFileMb: Number(row.max_file_mb),
    maxPages: Number(row.max_pages),
    sortOrder: Number(row.sort_order),
    limitationsNote: row.limitations_note ? String(row.limitations_note) : null,
    acceptedExtensions: meta.acceptedExtensions,
    multiFile: meta.multiFile,
    popular: Boolean(meta.popular),
  };
}

function mapJobRow(row: Record<string, unknown>): ConversionJobRecord {
  const nowIso = new Date().toISOString();
  const status = String(row.status) as ConversionJobRecord['status'];
  const expiresAt = String(row.expires_at);
  const relPath = row.output_rel_path ? String(row.output_rel_path) : null;
  let fileExists = false;
  if (relPath && status === 'completed' && expiresAt > nowIso) {
    try {
      fileExists = fs.existsSync(resolveSafeStoragePath(relPath));
    } catch {
      fileExists = false;
    }
  }
  let meta: ConversionJobRecord['meta'] | undefined;
  if (row.meta_json) {
    try {
      meta = JSON.parse(String(row.meta_json));
    } catch {
      meta = undefined;
    }
  }
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    toolKey: String(row.tool_key),
    toolName: row.tool_name ? String(row.tool_name) : undefined,
    filenames: JSON.parse(String(row.filenames_json || '[]')),
    sizes: JSON.parse(String(row.sizes_json || '[]')),
    totalInputBytes: Number(row.total_input_bytes || 0),
    outputBytes: row.output_bytes !== null && row.output_bytes !== undefined ? Number(row.output_bytes) : null,
    outputFilename: row.output_filename ? String(row.output_filename) : null,
    outputMime: row.output_mime ? String(row.output_mime) : null,
    status: status === 'completed' && expiresAt <= nowIso ? 'expired' : status,
    errorCode: (row.error_code as ErrorCode) || null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: String(row.created_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
    expiresAt,
    isDownloadable: fileExists,
    meta,
  };
}

function loadUserFromBearer(req: Request): AuthUser | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const payload = verifyAccessToken(auth.slice(7).trim());
  if (!payload) return null;
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub) as
    | Record<string, unknown>
    | undefined;
  if (!row || row.app_status === 'suspended') return null;
  return mapUserRow(row);
}

function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  req.authUser = loadUserFromBearer(req);
  next();
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = loadUserFromBearer(req);
  if (!user) {
    return res.status(401).json({
      errorCode: 'UNAUTHORIZED',
      error: 'Authentication required. Please sign in to continue.',
    });
  }
  req.authUser = user;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = loadUserFromBearer(req);
  if (!user) {
    return res.status(401).json({
      errorCode: 'UNAUTHORIZED',
      error: 'Authentication required.',
    });
  }
  // Re-verify trusted database role record directly
  const dbRole = db.prepare('SELECT role, app_status FROM users WHERE id = ?').get(user.id) as
    | { role: string; app_status: string }
    | undefined;
  if (!dbRole || dbRole.app_status !== 'active' || dbRole.role !== 'admin') {
    return res.status(403).json({
      errorCode: 'FORBIDDEN',
      error: 'Administrator privileges are required for this action.',
    });
  }
  req.authUser = user;
  next();
}

function verifyCookieOrigin(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (xrw === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function writeAuditLog(
  adminUser: AuthUser,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown>
) {
  db.prepare(`
    INSERT INTO admin_audit_logs
      (id, admin_user_id, admin_email, action, target_type, target_id, safe_details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    adminUser.id,
    adminUser.email,
    action,
    targetType,
    targetId,
    JSON.stringify(details),
    new Date().toISOString()
  );
}

function getSiteContentMap(): SiteContentMap {
  const rows = db.prepare('SELECT content_key, content_value FROM site_content').all() as Array<{
    content_key: string;
    content_value: string;
  }>;
  const map: Record<string, string> = {};
  for (const r of rows) map[r.content_key] = r.content_value;
  return map as unknown as SiteContentMap;
}

function issueSessionForUser(req: Request, res: Response, user: UserProfile): string {
  const accessToken = signAccessToken({ sub: user.id, role: user.role }, 900);
  const rawRefresh = generateOpaqueToken(32);
  const refreshHash = sha256Hex(rawRefresh);
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(refreshHash, user.id, expires.toISOString(), now.toISOString());
  setRefreshCookie(req, res, rawRefresh, 7 * 24 * 60 * 60 * 1000);
  return accessToken;
}

export function createApiRouter() {
  const router = express.Router();
  const authLimiter = createRateLimiter('auth', 20, 60_000);
  const processLimiter = createRateLimiter('process', 30, 60_000);

  // Health & Bootstrap
  router.get('/health', async (_req, res) => {
    const dependencies = await checkDependencies();
    res.json({
      ok: true,
      service: 'PDF Ruzo',
      retentionMinutes: getRetentionMinutes(),
      dependencies,
    });
  });

  router.get('/public/bootstrap', (_req, res) => {
    const tools = (
      db.prepare('SELECT * FROM pdf_tools ORDER BY sort_order ASC').all() as Record<string, unknown>[]
    ).map(mapToolRow);
    const faqs = db
      .prepare('SELECT * FROM faqs WHERE is_published = 1 ORDER BY sort_order ASC, created_at ASC')
      .all()
      .map((r: Record<string, unknown>) => ({
        id: String(r.id),
        question: String(r.question),
        answer: String(r.answer),
        sortOrder: Number(r.sort_order),
        isPublished: true,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));
    const announcements = db
      .prepare(
        `SELECT * FROM announcements WHERE status = 'published' ORDER BY publish_at DESC LIMIT 5`
      )
      .all()
      .map((r: Record<string, unknown>) => ({
        id: String(r.id),
        title: String(r.title),
        body: String(r.body),
        status: 'published',
        publishAt: String(r.publish_at),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));
    const adminCount = (
      db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'admin'`).get() as { c: number }
    ).c;

    res.json({
      tools,
      faqs,
      announcements,
      siteContent: getSiteContentMap(),
      retentionMinutes: getRetentionMinutes(),
      hasAdmin: adminCount > 0,
    });
  });

  // Auth Routes
  router.get('/auth/bootstrap-status', (_req, res) => {
    const adminCount = (
      db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'admin'`).get() as { c: number }
    ).c;
    const rawPass = (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    const passcodeConfigured = rawPass.length > 0 && !rawPass.startsWith('MY_');
    res.json({ hasAdmin: adminCount > 0, passcodeConfigured });
  });

  router.post('/auth/signup', authLimiter, (req, res) => {
    const displayName = sanitizeDisplayName(String(req.body?.displayName || ''));
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const confirmPassword = String(req.body?.confirmPassword || '');
    const termsAccepted = Boolean(req.body?.termsAccepted);

    if (!displayName || displayName.length < 2) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Please enter your name (at least 2 characters).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Please enter a valid email address.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Password must be between 8 and 128 characters.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Passwords do not match.' });
    }
    if (!termsAccepted) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'You must accept the Terms of Service and Privacy Notice.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ errorCode: 'VALIDATION_ERROR', error: 'An account with this email already exists.' });
    }

    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    const passwordHash = hashPassword(password);

    db.prepare(`
      INSERT INTO users (id, email, password_hash, display_name, role, app_status, email_verified, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'user', 'active', 1, ?, ?)
    `).run(userId, email, passwordHash, displayName, now, now);

    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    const user = mapUserRow(row);
    const accessToken = issueSessionForUser(req, res, user);
    res.status(201).json({ accessToken, user });
  });

  router.post('/auth/login', authLimiter, (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Email and password are required.' });
    }

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      | Record<string, unknown>
      | undefined;
    if (!row || !verifyPassword(password, String(row.password_hash))) {
      return res.status(401).json({ errorCode: 'UNAUTHORIZED', error: 'Invalid email or password.' });
    }
    if (row.app_status === 'suspended') {
      return res.status(403).json({
        errorCode: 'FORBIDDEN',
        error: 'This account has been suspended by an administrator.',
      });
    }

    const user = mapUserRow(row);
    const accessToken = issueSessionForUser(req, res, user);
    res.json({ accessToken, user });
  });

  router.post('/auth/refresh', (req, res) => {
    if (!verifyCookieOrigin(req)) {
      return res.status(403).json({ errorCode: 'FORBIDDEN', error: 'Invalid request origin.' });
    }
    const cookies = parseCookies(req);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    if (!rawRefresh) {
      return res.status(401).json({ errorCode: 'UNAUTHORIZED', error: 'No active session.' });
    }

    const tokenHash = sha256Hex(rawRefresh);
    const sessionRow = db
      .prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { user_id: string; expires_at: string } | undefined;

    if (!sessionRow || sessionRow.expires_at <= new Date().toISOString()) {
      if (sessionRow) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      }
      clearRefreshCookie(req, res);
      return res.status(401).json({ errorCode: 'UNAUTHORIZED', error: 'Session expired.' });
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(sessionRow.user_id) as
      | Record<string, unknown>
      | undefined;
    if (!userRow || userRow.app_status === 'suspended') {
      clearRefreshCookie(req, res);
      return res.status(401).json({ errorCode: 'UNAUTHORIZED', error: 'Account unavailable.' });
    }

    const user = mapUserRow(userRow);
    const accessToken = signAccessToken({ sub: user.id, role: user.role }, 900);
    res.json({ accessToken, user });
  });

  router.post('/auth/logout', (req, res) => {
    const cookies = parseCookies(req);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    if (rawRefresh) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(rawRefresh));
    }
    clearRefreshCookie(req, res);
    res.json({ ok: true });
  });

  router.post('/auth/forgot-password', authLimiter, (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Please enter a valid email address.' });
    }

    const row = db.prepare('SELECT id, app_status FROM users WHERE email = ?').get(email) as
      | { id: string; app_status: string }
      | undefined;

    let resetTokenForLocalPreview: string | undefined;
    if (row && row.app_status === 'active') {
      const rawToken = generateOpaqueToken(24);
      const now = new Date();
      const expires = new Date(now.getTime() + 15 * 60 * 1000);
      db.prepare(`
        INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), row.id, sha256Hex(rawToken), expires.toISOString(), now.toISOString());

      // In local/non-SMTP mode, provide one-time token directly in response only when explicitly local
      if (process.env.NODE_ENV !== 'production' || !process.env.SMTP_HOST) {
        resetTokenForLocalPreview = rawToken;
      }
    }

    res.json({
      ok: true,
      message: 'If an active account matches that email, a password reset code has been generated.',
      localResetCode: resetTokenForLocalPreview,
    });
  });

  router.post('/auth/reset-password', authLimiter, (req, res) => {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    if (!token) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Reset code is required.' });
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'New password must be 8–128 characters.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Passwords do not match.' });
    }

    const nowIso = new Date().toISOString();
    const resetRow = db
      .prepare(
        `SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?`
      )
      .get(sha256Hex(token)) as
      | { id: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!resetRow || resetRow.used_at || resetRow.expires_at <= nowIso) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Reset code is invalid or expired.' });
    }

    const newHash = hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      newHash,
      nowIso,
      resetRow.user_id
    );
    db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(nowIso, resetRow.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(resetRow.user_id);

    res.json({ ok: true, message: 'Password updated successfully. Please sign in.' });
  });

  // Safe First-Run Admin Bootstrap
  router.post('/auth/claim-admin', authLimiter, optionalAuth, (req, res) => {
    const rawPass = (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    const envPasscode = rawPass.startsWith('MY_') ? '' : rawPass;
    const adminCount = (
      db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'admin'`).get() as { c: number }
    ).c;

    if (envPasscode.length > 0) {
      const supplied = String(req.body?.passcode || '');
      const a = Buffer.from(supplied);
      const b = Buffer.from(envPasscode);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).json({
          errorCode: 'FORBIDDEN',
          error: 'Invalid admin bootstrap passcode.',
        });
      }
    } else if (adminCount > 0) {
      return res.status(403).json({
        errorCode: 'FORBIDDEN',
        error: 'Initial administrator has already been configured.',
      });
    }

    const now = new Date().toISOString();
    if (req.authUser) {
      db.prepare(`UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?`).run(
        now,
        req.authUser.id
      );
      const updated = mapUserRow(
        db.prepare('SELECT * FROM users WHERE id = ?').get(req.authUser.id) as Record<string, unknown>
      );
      writeAuditLog(updated, 'ADMIN_BOOTSTRAP', 'user', updated.id, { mode: 'promote_existing' });
      const accessToken = issueSessionForUser(req, res, updated);
      return res.json({ accessToken, user: updated });
    }

    // Create first admin user from setup form
    const displayName = sanitizeDisplayName(String(req.body?.displayName || ''));
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!displayName || displayName.length < 2) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Display name is required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Valid email is required.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Password must be at least 8 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({
        errorCode: 'VALIDATION_ERROR',
        error: 'Email already registered. Sign in first to promote that account.',
      });
    }

    const userId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, display_name, role, app_status, email_verified, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', 'active', 1, ?, ?)
    `).run(userId, email, hashPassword(password), displayName, now, now);

    const created = mapUserRow(
      db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>
    );
    writeAuditLog(created, 'ADMIN_BOOTSTRAP', 'user', created.id, { mode: 'create_first_admin' });
    const accessToken = issueSessionForUser(req, res, created);
    res.status(201).json({ accessToken, user: created });
  });

  // PDF Inspection / Thumbnail Previews (stateless temp workspace, cleaned immediately)
  router.post('/tools/preview-pages', processLimiter, (req, res) => {
    const ws = createJobWorkspace();
    const upload = multer({
      dest: ws.inputDir,
      limits: { fileSize: 25 * 1024 * 1024, files: 1 },
    }).array('files', 1);

    upload(req, res, async (uploadErr) => {
      try {
        if (uploadErr) {
          if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
            throw new ToolError('FILE_TOO_LARGE', 'File exceeds the 25 MB upload limit.', 413);
          }
          throw new ToolError('INVALID_FILE', 'File upload failed validation.');
        }
        const files = (req.files as Express.Multer.File[]) || [];
        const validated = await validateUploadedFiles(files, {
          allowedKinds: ['pdf'],
          maxFileMb: 25,
          maxPages: 100,
          minFiles: 1,
          maxFiles: 1,
        });
        const result = await renderPageThumbnails(validated[0].tempPath, ws.outputDir, 60);
        res.json(result);
      } catch (err) {
        if (err instanceof ToolError) {
          res.status(err.statusCode).json({ errorCode: err.code, error: err.message });
        } else {
          res.status(500).json({
            errorCode: 'PROCESSING_FAILED',
            error: 'Could not render page thumbnails for this PDF.',
          });
        }
      } finally {
        cleanupJobAll(ws.id);
      }
    });
  });

  router.post('/tools/inspect-metadata', processLimiter, (req, res) => {
    const ws = createJobWorkspace();
    const upload = multer({
      dest: ws.inputDir,
      limits: { fileSize: 25 * 1024 * 1024, files: 1 },
    }).array('files', 1);

    upload(req, res, async (uploadErr) => {
      try {
        if (uploadErr) {
          if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
            throw new ToolError('FILE_TOO_LARGE', 'File exceeds the 25 MB upload limit.', 413);
          }
          throw new ToolError('INVALID_FILE', 'File upload failed validation.');
        }
        const files = (req.files as Express.Multer.File[]) || [];
        const validated = await validateUploadedFiles(files, {
          allowedKinds: ['pdf'],
          maxFileMb: 25,
          maxPages: 100,
          minFiles: 1,
          maxFiles: 1,
        });
        const meta = await inspectPdfMetadata(validated[0].tempPath);
        res.json(meta);
      } catch (err) {
        if (err instanceof ToolError) {
          res.status(err.statusCode).json({ errorCode: err.code, error: err.message });
        } else {
          res.status(500).json({
            errorCode: 'PROCESSING_FAILED',
            error: 'Could not inspect PDF metadata.',
          });
        }
      } finally {
        cleanupJobAll(ws.id);
      }
    });
  });

  // Main Tool Processing Endpoint
  router.post('/tools/:toolKey/process', processLimiter, optionalAuth, (req, res) => {
    const toolKey = String(req.params.toolKey || '');
    const toolRow = db.prepare('SELECT * FROM pdf_tools WHERE tool_key = ?').get(toolKey) as
      | Record<string, unknown>
      | undefined;

    if (!toolRow) {
      return res.status(404).json({ errorCode: 'UNSUPPORTED_CONVERSION', error: 'Unknown PDF tool.' });
    }
    const tool = mapToolRow(toolRow);
    if (!tool.isEnabled) {
      return res.status(403).json({
        errorCode: 'TOOL_DISABLED',
        error: `${tool.name} is currently disabled by an administrator.`,
      });
    }

    const ws = createJobWorkspace();
    const maxBytes = tool.maxFileMb * 1024 * 1024;
    const upload = multer({
      dest: ws.inputDir,
      limits: { fileSize: maxBytes, files: tool.multiFile ? 30 : 1 },
    }).array('files', tool.multiFile ? 30 : 1);

    upload(req, res, async (uploadErr) => {
      const now = new Date();
      const retentionMinutes = getRetentionMinutes();
      const expiresAt = new Date(now.getTime() + retentionMinutes * 60_000).toISOString();
      const userId = req.authUser ? req.authUser.id : null;
      const guestToken = userId ? null : generateOpaqueToken(24);
      const guestTokenHash = guestToken ? sha256Hex(guestToken) : null;
      const uploadedFiles = (req.files as Express.Multer.File[]) || [];
      const filenames = uploadedFiles.map((f) => sanitizePlainText(f.originalname, 140));
      const sizes = uploadedFiles.map((f) => f.size);
      const totalInputBytes = sizes.reduce((a, b) => a + b, 0);

      db.prepare(`
        INSERT INTO conversion_jobs
          (id, user_id, guest_token_hash, tool_key, filenames_json, sizes_json, total_input_bytes, status, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'validating', ?, ?)
      `).run(
        ws.id,
        userId,
        guestTokenHash,
        tool.toolKey,
        JSON.stringify(filenames),
        JSON.stringify(sizes),
        totalInputBytes,
        now.toISOString(),
        expiresAt
      );

      try {
        if (uploadErr) {
          if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
            throw new ToolError(
              'FILE_TOO_LARGE',
              `File exceeds the ${tool.maxFileMb} MB per-file limit.`,
              413
            );
          }
          throw new ToolError('INVALID_FILE', 'File upload failed validation.');
        }

        const allowedKinds: Array<'pdf' | 'png' | 'jpg'> =
          tool.toolKey === 'images-to-pdf' ? ['png', 'jpg'] : ['pdf'];

        const validated = await validateUploadedFiles(uploadedFiles, {
          allowedKinds,
          maxFileMb: tool.maxFileMb,
          maxPages: tool.maxPages,
          allowEncryptedPdf: tool.toolKey === 'unlock-pdf',
          minFiles: tool.toolKey === 'merge-pdf' ? 2 : 1,
          maxFiles: tool.multiFile ? 30 : 1,
        });

        db.prepare(`UPDATE conversion_jobs SET status = 'processing' WHERE id = ?`).run(ws.id);

        let options: Record<string, unknown> = {};
        if (typeof req.body?.options === 'string') {
          try {
            options = JSON.parse(req.body.options);
          } catch {
            options = {};
          }
        } else if (req.body && typeof req.body === 'object') {
          options = req.body as Record<string, unknown>;
        }

        const result = await runPdfTool(tool.toolKey, validated, ws.outputDir, options);
        const safeRel = path.join(ws.id, 'output', path.basename(result.outputPath));
        // Confirm path confinement
        resolveSafeStoragePath(safeRel);

        const completedAt = new Date().toISOString();
        db.prepare(`
          UPDATE conversion_jobs
          SET status = 'completed',
              output_bytes = ?,
              output_filename = ?,
              output_mime = ?,
              output_rel_path = ?,
              meta_json = ?,
              completed_at = ?
          WHERE id = ?
        `).run(
          result.outputBytes,
          safeDownloadFilename(result.outputFilename),
          result.outputMime,
          safeRel,
          result.meta ? JSON.stringify(result.meta) : null,
          completedAt,
          ws.id
        );

        // Immediately delete uploaded input files after processing
        cleanupJobInputs(ws.id);

        const jobRow = db
          .prepare(
            `SELECT j.*, t.name as tool_name FROM conversion_jobs j LEFT JOIN pdf_tools t ON j.tool_key = t.tool_key WHERE j.id = ?`
          )
          .get(ws.id) as Record<string, unknown>;

        res.json({
          job: mapJobRow(jobRow),
          guestToken: guestToken || undefined,
        });
      } catch (err) {
        cleanupJobAll(ws.id);
        console.error('[PDF Ruzo Job Error]', ws.id, tool.toolKey, err instanceof Error ? err.message : 'error');
        const toolErr =
          err instanceof ToolError
            ? err
            : new ToolError('PROCESSING_FAILED', 'PDF processing failed. Please inspect your input file and options.', 500);

        db.prepare(`
          UPDATE conversion_jobs
          SET status = 'failed',
              error_code = ?,
              error_message = ?,
              output_rel_path = NULL,
              completed_at = ?
          WHERE id = ?
        `).run(toolErr.code, toolErr.message, new Date().toISOString(), ws.id);

        res.status(toolErr.statusCode).json({
          errorCode: toolErr.code,
          error: toolErr.message,
          jobId: ws.id,
        });
      }
    });
  });

  function authorizeJobAccess(req: Request, jobRow: Record<string, unknown>): boolean {
    if (jobRow.user_id) {
      return Boolean(req.authUser && req.authUser.id === String(jobRow.user_id));
    }
    const guestHeader = String(req.headers['x-guest-token'] || '');
    if (!guestHeader || !jobRow.guest_token_hash) return false;
    const suppliedHash = sha256Hex(guestHeader);
    const storedHash = String(jobRow.guest_token_hash);
    if (suppliedHash.length !== storedHash.length) return false;
    return crypto.timingSafeEqual(Buffer.from(suppliedHash), Buffer.from(storedHash));
  }

  router.get('/jobs/:jobId', optionalAuth, (req, res) => {
    const row = db
      .prepare(
        `SELECT j.*, t.name as tool_name FROM conversion_jobs j LEFT JOIN pdf_tools t ON j.tool_key = t.tool_key WHERE j.id = ?`
      )
      .get(String(req.params.jobId)) as Record<string, unknown> | undefined;

    if (!row) {
      return res.status(404).json({ errorCode: 'JOB_EXPIRED', error: 'Job not found.' });
    }
    if (!authorizeJobAccess(req, row)) {
      return res.status(403).json({ errorCode: 'FORBIDDEN', error: 'You do not have access to this job.' });
    }
    res.json({ job: mapJobRow(row) });
  });

  router.get('/jobs/:jobId/download', optionalAuth, (req, res) => {
    const jobId = String(req.params.jobId);
    const row = db.prepare('SELECT * FROM conversion_jobs WHERE id = ?').get(jobId) as
      | Record<string, unknown>
      | undefined;

    if (!row) {
      return res.status(404).json({ errorCode: 'JOB_EXPIRED', error: 'Job record was not found.' });
    }
    if (!authorizeJobAccess(req, row)) {
      return res.status(403).json({ errorCode: 'FORBIDDEN', error: 'Unauthorized download attempt.' });
    }

    const nowIso = new Date().toISOString();
    if (row.status !== 'completed' || String(row.expires_at) <= nowIso || !row.output_rel_path) {
      cleanupJobAll(jobId);
      db.prepare(`UPDATE conversion_jobs SET status = 'expired', output_rel_path = NULL WHERE id = ?`).run(jobId);
      return res.status(410).json({
        errorCode: 'JOB_EXPIRED',
        error: 'This temporary output has expired and been removed from the server.',
      });
    }

    let filePath: string;
    try {
      filePath = resolveSafeStoragePath(String(row.output_rel_path));
    } catch {
      return res.status(403).json({ errorCode: 'FORBIDDEN', error: 'Invalid file reference.' });
    }

    if (!fs.existsSync(filePath)) {
      db.prepare(`UPDATE conversion_jobs SET status = 'expired', output_rel_path = NULL WHERE id = ?`).run(jobId);
      return res.status(410).json({
        errorCode: 'JOB_EXPIRED',
        error: 'Output file is no longer retained.',
      });
    }

    const downloadName = safeDownloadFilename(String(row.output_filename || 'output.pdf'));
    res.setHeader('Content-Type', String(row.output_mime || 'application/octet-stream'));
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ errorCode: 'PROCESSING_FAILED', error: 'Error streaming output file.' });
      }
    });
    res.on('finish', () => {
      const autoDelete =
        req.query.deleteAfterDownload === '1' ||
        (req.authUser && req.authUser.preferences.autoDeleteAfterDownload);
      if (autoDelete) {
        cleanupJobAll(jobId);
        db.prepare(
          `UPDATE conversion_jobs SET status = 'expired', output_rel_path = NULL WHERE id = ?`
        ).run(jobId);
      }
    });
    stream.pipe(res);
  });

  router.delete('/jobs/:jobId/file', optionalAuth, (req, res) => {
    const jobId = String(req.params.jobId);
    const row = db.prepare('SELECT * FROM conversion_jobs WHERE id = ?').get(jobId) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      return res.status(404).json({ errorCode: 'JOB_EXPIRED', error: 'Job not found.' });
    }
    if (!authorizeJobAccess(req, row)) {
      return res.status(403).json({ errorCode: 'FORBIDDEN', error: 'Unauthorized action.' });
    }
    cleanupJobAll(jobId);
    db.prepare(`UPDATE conversion_jobs SET status = 'expired', output_rel_path = NULL WHERE id = ?`).run(jobId);
    res.json({ ok: true });
  });

  // User Dashboard, History, Profile
  router.get('/dashboard', requireAuth, (req, res) => {
    const userId = req.authUser!.id;
    const stats = db
      .prepare(`
        SELECT
          COUNT(*) as totalJobs,
          SUM(CASE WHEN status = 'completed' OR status = 'expired' THEN 1 ELSE 0 END) as completedJobs,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failedJobs,
          SUM(CASE WHEN status = 'completed' AND expires_at > ? THEN 1 ELSE 0 END) as activeOutputs,
          COALESCE(SUM(total_input_bytes), 0) as totalInputBytes,
          COALESCE(SUM(output_bytes), 0) as totalOutputBytes
        FROM conversion_jobs
        WHERE user_id = ?
      `)
      .get(new Date().toISOString(), userId) as Record<string, number>;

    const recentRows = db
      .prepare(
        `SELECT j.*, t.name as tool_name
         FROM conversion_jobs j
         LEFT JOIN pdf_tools t ON j.tool_key = t.tool_key
         WHERE j.user_id = ?
         ORDER BY j.created_at DESC
         LIMIT 8`
      )
      .all(userId) as Record<string, unknown>[];

    res.json({
      stats: {
        totalJobs: Number(stats.totalJobs || 0),
        completedJobs: Number(stats.completedJobs || 0),
        failedJobs: Number(stats.failedJobs || 0),
        activeOutputs: Number(stats.activeOutputs || 0),
        totalInputBytes: Number(stats.totalInputBytes || 0),
        totalOutputBytes: Number(stats.totalOutputBytes || 0),
      },
      recentJobs: recentRows.map(mapJobRow),
    });
  });

  router.get('/history', requireAuth, (req, res) => {
    const userId = req.authUser!.id;
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(50, Math.max(5, Number(req.query.pageSize || 12)));
    const offset = (page - 1) * pageSize;
    const toolFilter = String(req.query.toolKey || '').trim();
    const statusFilter = String(req.query.status || '').trim();
    const search = String(req.query.q || '').trim().toLowerCase();

    const conditions = ['j.user_id = ?'];
    const params: (string | number)[] = [userId];

    if (toolFilter) {
      conditions.push('j.tool_key = ?');
      params.push(toolFilter);
    }
    if (statusFilter) {
      conditions.push('j.status = ?');
      params.push(statusFilter);
    }
    if (search) {
      conditions.push('(LOWER(j.filenames_json) LIKE ? OR LOWER(t.name) LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }

    const whereClause = conditions.join(' AND ');
    const countRow = db
      .prepare(
        `SELECT COUNT(*) as total FROM conversion_jobs j LEFT JOIN pdf_tools t ON j.tool_key = t.tool_key WHERE ${whereClause}`
      )
      .get(...params) as { total: number };

    const rows = db
      .prepare(
        `SELECT j.*, t.name as tool_name
         FROM conversion_jobs j
         LEFT JOIN pdf_tools t ON j.tool_key = t.tool_key
         WHERE ${whereClause}
         ORDER BY j.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset) as Record<string, unknown>[];

    res.json({
      items: rows.map(mapJobRow),
      total: Number(countRow.total || 0),
      page,
      pageSize,
    });
  });

  router.patch('/profile', requireAuth, (req, res) => {
    const userId = req.authUser!.id;
    const displayName = sanitizeDisplayName(String(req.body?.displayName || req.authUser!.displayName));
    if (displayName.length < 2) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Display name must be at least 2 characters.' });
    }
    const rawPrefs = req.body?.preferences || req.authUser!.preferences;
    const cleanPrefs = {
      theme: rawPrefs?.theme === 'dark' ? 'dark' : 'light',
      autoDeleteAfterDownload: Boolean(rawPrefs?.autoDeleteAfterDownload),
    };
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE users SET display_name = ?, preferences_json = ?, updated_at = ? WHERE id = ?`
    ).run(displayName, JSON.stringify(cleanPrefs), now, userId);

    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    res.json({ user: mapUserRow(row) });
  });

  router.post('/profile/change-password', requireAuth, (req, res) => {
    const userId = req.authUser!.id;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as
      | { password_hash: string }
      | undefined;

    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return res.status(401).json({ errorCode: 'UNAUTHORIZED', error: 'Current password is incorrect.' });
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'New password must be 8–128 characters.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'New passwords do not match.' });
    }

    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      hashPassword(newPassword),
      new Date().toISOString(),
      userId
    );
    res.json({ ok: true });
  });

  router.post('/profile/delete-account', requireAuth, (req, res) => {
    const userId = req.authUser!.id;
    const currentPassword = String(req.body?.currentPassword || '');
    const confirmation = String(req.body?.confirmation || '');

    if (confirmation !== 'DELETE') {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Please type DELETE to confirm account deletion.' });
    }
    const row = db.prepare('SELECT password_hash, role FROM users WHERE id = ?').get(userId) as
      | { password_hash: string; role: string }
      | undefined;
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return res.status(401).json({ errorCode: 'UNAUTHORIZED', error: 'Password verification failed.' });
    }

    // Purge stored files and anonymize job records before removing user
    const userJobs = db
      .prepare('SELECT id FROM conversion_jobs WHERE user_id = ?')
      .all(userId) as Array<{ id: string }>;
    for (const j of userJobs) {
      cleanupJobAll(j.id);
    }
    db.prepare(
      `UPDATE conversion_jobs SET user_id = NULL, filenames_json = '["[redacted]"]', status = 'expired', output_rel_path = NULL WHERE user_id = ?`
    ).run(userId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    clearRefreshCookie(req, res);

    res.json({ ok: true });
  });

  // Contact form
  router.post('/contact', authLimiter, (req, res) => {
    const name = sanitizeDisplayName(String(req.body?.name || ''));
    const email = String(req.body?.email || '').trim().toLowerCase();
    const subject = sanitizePlainText(String(req.body?.subject || ''), 140);
    const message = sanitizePlainText(String(req.body?.message || ''), 2000);

    if (name.length < 2) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Please enter your name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Please enter a valid email address.' });
    }
    if (subject.length < 3 || message.length < 10) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Please enter a subject and message (at least 10 characters).' });
    }

    db.prepare(`
      INSERT INTO contact_messages (id, name, email, subject, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), name, email, subject, message, new Date().toISOString());

    res.status(201).json({ ok: true, message: 'Message received. Thank you for reaching out.' });
  });

  // ==================== ADMIN ROUTES ====================
  router.get('/admin/overview', requireAdmin, async (_req, res) => {
    const userStats = db
      .prepare(`
        SELECT
          COUNT(*) as totalUsers,
          SUM(CASE WHEN app_status = 'active' THEN 1 ELSE 0 END) as activeUsers,
          SUM(CASE WHEN app_status = 'suspended' THEN 1 ELSE 0 END) as suspendedUsers,
          SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) as adminUsers
        FROM users
      `)
      .get() as Record<string, number>;

    const jobStats = db
      .prepare(`
        SELECT
          COUNT(*) as totalJobs,
          SUM(CASE WHEN status = 'completed' OR status = 'expired' THEN 1 ELSE 0 END) as succeededJobs,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failedJobs,
          SUM(CASE WHEN status = 'completed' AND expires_at > ? THEN 1 ELSE 0 END) as activeOutputs,
          COALESCE(SUM(total_input_bytes), 0) as totalInputBytes
        FROM conversion_jobs
      `)
      .get(new Date().toISOString()) as Record<string, number>;

    const toolUsage = db
      .prepare(`
        SELECT j.tool_key as toolKey, COALESCE(t.name, j.tool_key) as toolName, COUNT(*) as count
        FROM conversion_jobs j
        LEFT JOIN pdf_tools t ON j.tool_key = t.tool_key
        GROUP BY j.tool_key
        ORDER BY count DESC
        LIMIT 10
      `)
      .all();

    const recentJobs = db
      .prepare(`
        SELECT j.id, j.tool_key as toolKey, COALESCE(t.name, j.tool_key) as toolName,
               j.status, j.total_input_bytes as totalInputBytes, j.created_at as createdAt,
               j.user_id IS NOT NULL as isRegisteredUser
        FROM conversion_jobs j
        LEFT JOIN pdf_tools t ON j.tool_key = t.tool_key
        ORDER BY j.created_at DESC
        LIMIT 10
      `)
      .all();

    const dependencies = await checkDependencies();

    res.json({
      userStats,
      jobStats,
      toolUsage,
      recentJobs,
      dependencies,
    });
  });

  router.get('/admin/users', requireAdmin, (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(50, Math.max(5, Number(req.query.pageSize || 15)));
    const offset = (page - 1) * pageSize;
    const q = String(req.query.q || '').trim().toLowerCase();

    const where = q ? 'WHERE LOWER(email) LIKE ? OR LOWER(display_name) LIKE ?' : '';
    const params = q ? [`%${q}%`, `%${q}%`] : [];

    const totalRow = db.prepare(`SELECT COUNT(*) as c FROM users ${where}`).get(...params) as { c: number };
    const rows = db
      .prepare(
        `SELECT id, email, display_name, role, app_status, email_verified, preferences_json, created_at, updated_at
         FROM users ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset) as Record<string, unknown>[];

    res.json({
      items: rows.map(mapUserRow),
      total: Number(totalRow.c || 0),
      page,
      pageSize,
    });
  });

  router.patch('/admin/users/:userId/status', requireAdmin, (req, res) => {
    const targetId = String(req.params.userId);
    const nextStatus = req.body?.appStatus === 'suspended' ? 'suspended' : 'active';

    if (targetId === req.authUser!.id) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'You cannot suspend your own administrator account.' });
    }

    const existing = db.prepare('SELECT id, email, role FROM users WHERE id = ?').get(targetId) as
      | { id: string; email: string; role: string }
      | undefined;
    if (!existing) {
      return res.status(404).json({ errorCode: 'VALIDATION_ERROR', error: 'User not found.' });
    }

    db.prepare('UPDATE users SET app_status = ?, updated_at = ? WHERE id = ?').run(
      nextStatus,
      new Date().toISOString(),
      targetId
    );
    if (nextStatus === 'suspended') {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }

    writeAuditLog(req.authUser!, 'UPDATE_USER_STATUS', 'user', targetId, {
      targetEmail: existing.email,
      appStatus: nextStatus,
    });
    res.json({ ok: true });
  });

  router.get('/admin/tools', requireAdmin, (_req, res) => {
    const tools = (
      db.prepare('SELECT * FROM pdf_tools ORDER BY sort_order ASC').all() as Record<string, unknown>[]
    ).map(mapToolRow);
    res.json({ tools });
  });

  router.patch('/admin/tools/:toolKey', requireAdmin, (req, res) => {
    const toolKey = String(req.params.toolKey);
    const existing = db.prepare('SELECT * FROM pdf_tools WHERE tool_key = ?').get(toolKey) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      return res.status(404).json({ errorCode: 'VALIDATION_ERROR', error: 'Tool not found.' });
    }

    const name = sanitizePlainText(String(req.body?.name ?? existing.name), 80);
    const description = sanitizePlainText(String(req.body?.description ?? existing.description), 260);
    const category = sanitizePlainText(String(req.body?.category ?? existing.category), 50);
    const isEnabled = req.body?.isEnabled === undefined ? Boolean(existing.is_enabled) : Boolean(req.body.isEnabled);
    const maxFileMb = Math.max(1, Math.min(200, Number(req.body?.maxFileMb ?? existing.max_file_mb)));
    const maxPages = Math.max(1, Math.min(1000, Number(req.body?.maxPages ?? existing.max_pages)));
    const limitationsNote =
      req.body?.limitationsNote !== undefined
        ? sanitizePlainText(String(req.body.limitationsNote), 400)
        : existing.limitations_note
          ? String(existing.limitations_note)
          : null;

    db.prepare(`
      UPDATE pdf_tools
      SET name = ?, description = ?, category = ?, is_enabled = ?, max_file_mb = ?, max_pages = ?, limitations_note = ?
      WHERE tool_key = ?
    `).run(name, description, category, isEnabled ? 1 : 0, maxFileMb, maxPages, limitationsNote, toolKey);

    writeAuditLog(req.authUser!, 'UPDATE_TOOL', 'pdf_tool', toolKey, {
      isEnabled,
      maxFileMb,
      maxPages,
    });

    const updated = db.prepare('SELECT * FROM pdf_tools WHERE tool_key = ?').get(toolKey) as Record<
      string,
      unknown
    >;
    res.json({ tool: mapToolRow(updated) });
  });

  router.get('/admin/analytics', requireAdmin, (req, res) => {
    const toolFilter = String(req.query.toolKey || '').trim();
    const statusFilter = String(req.query.status || '').trim();
    const days = Math.min(90, Math.max(1, Number(req.query.days || 14)));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    const conditions = ['j.created_at >= ?'];
    const params: (string | number)[] = [since];
    if (toolFilter) {
      conditions.push('j.tool_key = ?');
      params.push(toolFilter);
    }
    if (statusFilter) {
      conditions.push('j.status = ?');
      params.push(statusFilter);
    }
    const where = conditions.join(' AND ');

    const daily = db
      .prepare(`
        SELECT substr(j.created_at, 1, 10) as day,
               COUNT(*) as total,
               SUM(CASE WHEN j.status IN ('completed','expired') THEN 1 ELSE 0 END) as success,
               SUM(CASE WHEN j.status = 'failed' THEN 1 ELSE 0 END) as failed
        FROM conversion_jobs j
        WHERE ${where}
        GROUP BY substr(j.created_at, 1, 10)
        ORDER BY day ASC
      `)
      .all(...params);

    const byTool = db
      .prepare(`
        SELECT j.tool_key as toolKey, COALESCE(t.name, j.tool_key) as toolName,
               COUNT(*) as total,
               SUM(CASE WHEN j.status IN ('completed','expired') THEN 1 ELSE 0 END) as success,
               SUM(CASE WHEN j.status = 'failed' THEN 1 ELSE 0 END) as failed
        FROM conversion_jobs j
        LEFT JOIN pdf_tools t ON j.tool_key = t.tool_key
        WHERE ${where}
        GROUP BY j.tool_key
        ORDER BY total DESC
      `)
      .all(...params);

    res.json({ daily, byTool, days });
  });

  // FAQs CRUD
  router.get('/admin/faqs', requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM faqs ORDER BY sort_order ASC, created_at ASC')
      .all()
      .map((r: Record<string, unknown>) => ({
        id: String(r.id),
        question: String(r.question),
        answer: String(r.answer),
        sortOrder: Number(r.sort_order),
        isPublished: Boolean(r.is_published),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));
    res.json({ faqs: rows });
  });

  router.post('/admin/faqs', requireAdmin, (req, res) => {
    const question = sanitizePlainText(String(req.body?.question || ''), 240);
    const answer = sanitizePlainText(String(req.body?.answer || ''), 2000);
    const sortOrder = Number(req.body?.sortOrder || 10);
    const isPublished = req.body?.isPublished !== false;
    if (question.length < 5 || answer.length < 5) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Question and answer are required.' });
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO faqs (id, question, answer, sort_order, is_published, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, question, answer, sortOrder, isPublished ? 1 : 0, now, now);
    writeAuditLog(req.authUser!, 'CREATE_FAQ', 'faq', id, { question });
    res.status(201).json({ ok: true, id });
  });

  router.patch('/admin/faqs/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM faqs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      return res.status(404).json({ errorCode: 'VALIDATION_ERROR', error: 'FAQ not found.' });
    }
    const question = sanitizePlainText(String(req.body?.question ?? existing.question), 240);
    const answer = sanitizePlainText(String(req.body?.answer ?? existing.answer), 2000);
    const sortOrder = Number(req.body?.sortOrder ?? existing.sort_order);
    const isPublished =
      req.body?.isPublished === undefined ? Boolean(existing.is_published) : Boolean(req.body.isPublished);

    db.prepare(`
      UPDATE faqs SET question = ?, answer = ?, sort_order = ?, is_published = ?, updated_at = ? WHERE id = ?
    `).run(question, answer, sortOrder, isPublished ? 1 : 0, new Date().toISOString(), id);
    writeAuditLog(req.authUser!, 'UPDATE_FAQ', 'faq', id, { isPublished });
    res.json({ ok: true });
  });

  router.delete('/admin/faqs/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    db.prepare('DELETE FROM faqs WHERE id = ?').run(id);
    writeAuditLog(req.authUser!, 'DELETE_FAQ', 'faq', id, {});
    res.json({ ok: true });
  });

  // Announcements CRUD
  router.get('/admin/announcements', requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM announcements ORDER BY publish_at DESC')
      .all()
      .map((r: Record<string, unknown>) => ({
        id: String(r.id),
        title: String(r.title),
        body: String(r.body),
        status: String(r.status),
        publishAt: String(r.publish_at),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));
    res.json({ announcements: rows });
  });

  router.post('/admin/announcements', requireAdmin, (req, res) => {
    const title = sanitizePlainText(String(req.body?.title || ''), 160);
    const body = sanitizePlainText(String(req.body?.body || ''), 1000);
    const status = ['draft', 'published', 'archived'].includes(String(req.body?.status))
      ? String(req.body.status)
      : 'published';
    if (title.length < 3 || body.length < 5) {
      return res.status(400).json({ errorCode: 'VALIDATION_ERROR', error: 'Title and message are required.' });
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO announcements (id, title, body, status, publish_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, body, status, now, now, now);
    writeAuditLog(req.authUser!, 'CREATE_ANNOUNCEMENT', 'announcement', id, { title, status });
    res.status(201).json({ ok: true, id });
  });

  router.patch('/admin/announcements/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      return res.status(404).json({ errorCode: 'VALIDATION_ERROR', error: 'Announcement not found.' });
    }
    const title = sanitizePlainText(String(req.body?.title ?? existing.title), 160);
    const body = sanitizePlainText(String(req.body?.body ?? existing.body), 1000);
    const status = ['draft', 'published', 'archived'].includes(String(req.body?.status))
      ? String(req.body.status)
      : String(existing.status);

    db.prepare(`UPDATE announcements SET title = ?, body = ?, status = ?, updated_at = ? WHERE id = ?`).run(
      title,
      body,
      status,
      new Date().toISOString(),
      id
    );
    writeAuditLog(req.authUser!, 'UPDATE_ANNOUNCEMENT', 'announcement', id, { status });
    res.json({ ok: true });
  });

  router.delete('/admin/announcements/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
    writeAuditLog(req.authUser!, 'DELETE_ANNOUNCEMENT', 'announcement', id, {});
    res.json({ ok: true });
  });

  // Site Content
  router.patch('/admin/content', requireAdmin, (req, res) => {
    const allowedKeys: Array<keyof SiteContentMap> = [
      'about_headline',
      'about_body',
      'contact_email',
      'contact_hours',
      'privacy_summary',
      'terms_summary',
      'footer_note',
    ];
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO site_content (content_key, content_value, updated_by, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(content_key) DO UPDATE SET content_value = excluded.content_value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
    `);
    const updatedKeys: string[] = [];
    for (const key of allowedKeys) {
      if (req.body?.[key] !== undefined) {
        stmt.run(key, sanitizePlainText(String(req.body[key]), 2000), req.authUser!.id, now);
        updatedKeys.push(key);
      }
    }
    writeAuditLog(req.authUser!, 'UPDATE_SITE_CONTENT', 'site_content', 'global', { updatedKeys });
    res.json({ siteContent: getSiteContentMap() });
  });

  router.get('/admin/audit-logs', requireAdmin, (req, res) => {
    const limit = Math.min(100, Math.max(10, Number(req.query.limit || 40)));
    const rows = db
      .prepare('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(limit)
      .map((r: Record<string, unknown>) => ({
        id: String(r.id),
        adminUserId: String(r.admin_user_id),
        adminEmail: String(r.admin_email),
        action: String(r.action),
        targetType: String(r.target_type),
        targetId: String(r.target_id),
        safeDetailsJson: String(r.safe_details_json),
        createdAt: String(r.created_at),
      }));
    res.json({ logs: rows });
  });

  router.get('/admin/contact-messages', requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 50')
      .all();
    res.json({ messages: rows });
  });

  return router;
}
