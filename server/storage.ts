import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db } from './db.ts';

export const STORAGE_ROOT = path.resolve(process.cwd(), 'storage');
export const JOBS_STORAGE_ROOT = path.join(STORAGE_ROOT, 'jobs');

if (!fs.existsSync(JOBS_STORAGE_ROOT)) {
  fs.mkdirSync(JOBS_STORAGE_ROOT, { recursive: true, mode: 0o700 });
}

export function getRetentionMinutes(): number {
  const parsed = Number(process.env.JOB_RETENTION_MINUTES || 60);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 1440 ? parsed : 60;
}

export function resolveSafeStoragePath(relPath: string): string {
  const resolved = path.resolve(JOBS_STORAGE_ROOT, relPath);
  if (!resolved.startsWith(JOBS_STORAGE_ROOT + path.sep)) {
    throw new Error('Unsafe storage path blocked');
  }
  return resolved;
}

export function createJobWorkspace(jobId?: string) {
  const id = jobId || crypto.randomUUID();
  const jobDir = resolveSafeStoragePath(id);
  const inputDir = path.join(jobDir, 'input');
  const outputDir = path.join(jobDir, 'output');
  fs.mkdirSync(inputDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  return { id, jobDir, inputDir, outputDir };
}

export function cleanupJobInputs(jobId: string): void {
  try {
    const inputDir = resolveSafeStoragePath(path.join(jobId, 'input'));
    if (fs.existsSync(inputDir)) {
      fs.rmSync(inputDir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup errors
  }
}

export function cleanupJobAll(jobId: string): void {
  try {
    const jobDir = resolveSafeStoragePath(jobId);
    if (fs.existsSync(jobDir)) {
      fs.rmSync(jobDir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup errors
  }
}

export function expireOldJobs(): void {
  const now = new Date().toISOString();
  try {
    const rows = db
      .prepare(
        `SELECT id, output_rel_path FROM conversion_jobs
         WHERE status IN ('completed', 'queued', 'validating', 'processing')
           AND expires_at <= ?`
      )
      .all(now) as Array<{ id: string; output_rel_path: string | null }>;

    if (rows.length > 0) {
      const updateStmt = db.prepare(`
        UPDATE conversion_jobs
        SET status = 'expired', output_rel_path = NULL
        WHERE id = ?
      `);
      for (const row of rows) {
        cleanupJobAll(row.id);
        updateStmt.run(row.id);
      }
    }

    // Also remove orphaned folders on disk whose jobs are expired/missing
    if (fs.existsSync(JOBS_STORAGE_ROOT)) {
      const dirs = fs.readdirSync(JOBS_STORAGE_ROOT);
      const existsStmt = db.prepare(
        `SELECT status FROM conversion_jobs WHERE id = ?`
      );
      for (const d of dirs) {
        const row = existsStmt.get(d) as { status: string } | undefined;
        if (!row || row.status === 'expired' || row.status === 'failed') {
          const dirPath = resolveSafeStoragePath(d);
          const stat = fs.statSync(dirPath);
          // Give in-flight requests a 2-minute grace window if not in DB yet
          if (Date.now() - stat.mtimeMs > 120_000 || (row && (row.status === 'expired' || row.status === 'failed'))) {
            cleanupJobAll(d);
          }
        }
      }
    }
  } catch {
    // safe background cleanup
  }
}

let cleanupInterval: NodeJS.Timeout | null = null;
export function startCleanupScheduler(): void {
  if (cleanupInterval) return;
  expireOldJobs();
  cleanupInterval = setInterval(expireOldJobs, 60_000);
  cleanupInterval.unref();
}
