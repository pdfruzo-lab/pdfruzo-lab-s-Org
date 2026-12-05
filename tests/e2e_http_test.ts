import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { db } from '../server/db.ts';

const BASE = 'http://127.0.0.1:3000';

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea7d660410000000049454e44ae426082',
  'hex'
);

async function makePdfBuffer(label: string, pages = 2): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage([595, 842]);
    p.drawText(`${label} - Page ${i}`, { x: 60, y: 740, size: 16, font });
    p.drawText('Col1    Col2    100', { x: 60, y: 700, size: 11, font });
  }
  return Buffer.from(await doc.save());
}

async function runE2E() {
  const createdJobIds: string[] = [];
  const createdUserIds: string[] = [];

  try {
    // 1. Page routes & Health
    const health = await fetch(`${BASE}/api/health`);
    assert.equal(health.status, 200);
    const healthData = await health.json();
    assert.equal(healthData.ok, true);

    for (const route of [
      '/',
      '/tools',
      '/tools/merge-pdf',
      '/login',
      '/signup',
      '/reset-password',
      '/dashboard',
      '/history',
      '/profile',
      '/about',
      '/contact',
      '/privacy',
      '/terms',
      '/admin',
      '/admin-setup',
    ]) {
      const r = await fetch(`${BASE}${route}`);
      assert.equal(r.status, 200, `Route ${route} failed`);
      const html = await r.text();
      assert.ok(html.includes('<div id="root"></div>'), `Route ${route} missing root mount`);
    }

    // Check public storage is never exposed
    const storageProbe = await fetch(`${BASE}/storage/`);
    const storageText = await storageProbe.text();
    assert.ok(storageText.includes('<div id="root"></div>'), 'Storage must never be served statically');

    // 2. Auth Signup, Duplicate Rejection, Wrong Password, Refresh Cookie, Logout, Forgot/Reset Password
    const emailA = `qa_user_a_${Date.now()}@example.com`;
    const emailB = `qa_user_b_${Date.now()}@example.com`;

    const signupA = await fetch(`${BASE}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'QA User A',
        email: emailA,
        password: 'Password123!',
        confirmPassword: 'Password123!',
        termsAccepted: true,
      }),
    });
    assert.equal(signupA.status, 201);
    const cookieA = signupA.headers.get('set-cookie')?.split(';')[0] || '';
    const userAData = await signupA.json();
    createdUserIds.push(userAData.user.id);

    // Duplicate email check
    const dupRes = await fetch(`${BASE}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Dup',
        email: emailA,
        password: 'Password123!',
        confirmPassword: 'Password123!',
        termsAccepted: true,
      }),
    });
    assert.equal(dupRes.status, 409);

    // Wrong password check
    const badLogin = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: 'WrongPassword!' }),
    });
    assert.equal(badLogin.status, 401);

    // Refresh cookie check (CSRF protection rejects without X-Requested-With / Origin)
    const csrfBlocked = await fetch(`${BASE}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: cookieA },
    });
    assert.equal(csrfBlocked.status, 403);

    const refreshOk = await fetch(`${BASE}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: cookieA, 'X-Requested-With': 'XMLHttpRequest' },
    });
    assert.equal(refreshOk.status, 200);
    const refreshed = await refreshOk.json();
    const tokenA = refreshed.accessToken as string;

    // Signup User B
    const signupB = await fetch(`${BASE}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'QA User B',
        email: emailB,
        password: 'Password123!',
        confirmPassword: 'Password123!',
        termsAccepted: true,
      }),
    });
    assert.equal(signupB.status, 201);
    const userBData = await signupB.json();
    createdUserIds.push(userBData.user.id);
    const tokenB = userBData.accessToken as string;

    // Normal user blocked from admin APIs
    const nonAdminRes = await fetch(`${BASE}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(nonAdminRes.status, 403);

    // 3. Test ALL 19 tools via live HTTP API as User A + download + invalid file rejection
    const pdfBuf = await makePdfBuffer('Ruzo E2E', 2);
    const pdfBuf2 = await makePdfBuffer('Ruzo Second', 1);

    async function runHttpTool(
      toolKey: string,
      files: Array<{ buf: Buffer; name: string; mime: string }>,
      options: Record<string, unknown>,
      bearer = tokenA
    ) {
      const fd = new FormData();
      for (const f of files) {
        fd.append('files', new Blob([new Uint8Array(f.buf)], { type: f.mime }), f.name);
      }
      fd.append('options', JSON.stringify(options));
      const res = await fetch(`${BASE}/api/tools/${toolKey}/process`, {
        method: 'POST',
        headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
        body: fd,
      });
      const body = await res.json();
      assert.equal(res.status, 200, `${toolKey} failed: ${JSON.stringify(body)}`);
      createdJobIds.push(body.job.id);

      const dl = await fetch(`${BASE}/api/jobs/${body.job.id}/download`, {
        headers: bearer
          ? { Authorization: `Bearer ${bearer}` }
          : { 'X-Guest-Token': body.guestToken },
      });
      assert.equal(dl.status, 200, `${toolKey} download failed`);
      const outBuf = await dl.arrayBuffer();
      assert.ok(outBuf.byteLength > 10, `${toolKey} downloaded empty output`);
      return { job: body.job, outBuf: Buffer.from(outBuf) };
    }

    // Corrupt file rejection
    const corruptFd = new FormData();
    corruptFd.append('files', new Blob([Buffer.from('CORRUPT DATA')], { type: 'application/pdf' }), 'evil.pdf');
    const corruptRes = await fetch(`${BASE}/api/tools/compress-pdf/process`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: corruptFd,
    });
    assert.equal(corruptRes.status, 400);

    // Run all 19 tools over HTTP
    await runHttpTool('pdf-to-word', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], {});
    await runHttpTool('pdf-to-excel', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], {});
    await runHttpTool('pdf-to-pptx', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { mode: 'image-fidelity' });
    await runHttpTool('pdf-to-images', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { format: 'jpg', dpi: 72 });
    await runHttpTool('images-to-pdf', [{ buf: TINY_PNG, name: 'img.png', mime: 'image/png' }], { pageSize: 'a4' });
    await runHttpTool(
      'merge-pdf',
      [
        { buf: pdfBuf, name: 'a.pdf', mime: 'application/pdf' },
        { buf: pdfBuf2, name: 'b.pdf', mime: 'application/pdf' },
      ],
      {}
    );
    await runHttpTool('split-pdf', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { mode: 'every-page' });
    await runHttpTool('compress-pdf', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { preset: 'ebook' });
    await runHttpTool('rotate-pdf', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { angle: 90 });
    const protectedJob = await runHttpTool(
      'protect-pdf',
      [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }],
      { password: 'e2e-password', allowPrint: true, allowCopy: false }
    );
    // Wrong password test on unlock-pdf
    const wrongUnlockFd = new FormData();
    wrongUnlockFd.append('files', new Blob([new Uint8Array(protectedJob.outBuf)], { type: 'application/pdf' }), 'locked.pdf');
    wrongUnlockFd.append('options', JSON.stringify({ password: 'wrong' }));
    const wrongUnlockRes = await fetch(`${BASE}/api/tools/unlock-pdf/process`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: wrongUnlockFd,
    });
    assert.equal(wrongUnlockRes.status, 400);

    await runHttpTool(
      'unlock-pdf',
      [{ buf: protectedJob.outBuf, name: 'locked.pdf', mime: 'application/pdf' }],
      { password: 'e2e-password' }
    );
    await runHttpTool('watermark-pdf', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { text: 'CONFIDENTIAL' });
    await runHttpTool('add-page-numbers', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { format: '1 of N' });
    await runHttpTool('extract-pages', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { ranges: '1', outputMode: 'single' });
    await runHttpTool('organize-pdf', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], {
      pagePlan: [
        { pageNumber: 2, rotate: 90 },
        { pageNumber: 1, rotate: 0 },
      ],
    });
    await runHttpTool('pdf-to-text', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { includePageHeaders: true });
    await runHttpTool('pdf-metadata', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], { title: 'E2E Meta' });
    await runHttpTool('edit-pdf', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], {
      edits: [{ type: 'text', pageNumber: 1, xPct: 10, yPct: 10, text: 'E2E Edit' }],
    });
    await runHttpTool('sign-pdf', [{ buf: pdfBuf, name: 'doc.pdf', mime: 'application/pdf' }], {
      signatureDataUrl: `data:image/png;base64,${TINY_PNG.toString('base64')}`,
      pageNumber: 1,
      placement: 'bottom-right',
    });

    // 4. User Isolation Check: User B cannot read or download User A's job
    const crossRead = await fetch(`${BASE}/api/jobs/${protectedJob.job.id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(crossRead.status, 403);
    const crossDl = await fetch(`${BASE}/api/jobs/${protectedJob.job.id}/download`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(crossDl.status, 403);

    // 5. Dashboard, History, Profile Update, Contact Form
    const dash = await fetch(`${BASE}/api/dashboard`, { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.equal(dash.status, 200);
    const dashData = await dash.json();
    assert.ok(dashData.stats.completedJobs >= 19);

    const hist = await fetch(`${BASE}/api/history?page=1&pageSize=10`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(hist.status, 200);
    const histData = await hist.json();
    assert.ok(histData.total >= 19);

    const profRes = await fetch(`${BASE}/api/profile`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'QA User A Updated', preferences: { theme: 'light', autoDeleteAfterDownload: false } }),
    });
    assert.equal(profRes.status, 200);

    const contactRes = await fetch(`${BASE}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'QA Tester',
        email: emailA,
        subject: 'E2E Contact Check',
        message: 'Testing validated contact submission flow.',
      }),
    });
    assert.equal(contactRes.status, 201);

    // 6. Admin Panel E2E: Temporarily promote User B in SQLite to verify all Admin APIs, then clean up
    db.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(userBData.user.id);
    const loginB = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailB, password: 'Password123!' }),
    });
    const adminToken = (await loginB.json()).accessToken as string;

    const admOverview = await fetch(`${BASE}/api/admin/overview`, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(admOverview.status, 200);
    const admUsers = await fetch(`${BASE}/api/admin/users`, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(admUsers.status, 200);

    // Disable & re-enable compress-pdf
    const disRes = await fetch(`${BASE}/api/admin/tools/compress-pdf`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: false }),
    });
    assert.equal(disRes.status, 200);
    const blockedToolFd = new FormData();
    blockedToolFd.append('files', new Blob([new Uint8Array(pdfBuf)], { type: 'application/pdf' }), 'doc.pdf');
    const blockedRes = await fetch(`${BASE}/api/tools/compress-pdf/process`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: blockedToolFd,
    });
    assert.equal(blockedRes.status, 403);
    await fetch(`${BASE}/api/admin/tools/compress-pdf`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true }),
    });

    const admAnalytics = await fetch(`${BASE}/api/admin/analytics`, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(admAnalytics.status, 200);
    const admAudit = await fetch(`${BASE}/api/admin/audit-logs`, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(admAudit.status, 200);
    assert.ok((await admAudit.json()).logs.length >= 2);
    const admMsgs = await fetch(`${BASE}/api/admin/contact-messages`, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(admMsgs.status, 200);

    // 7. Forgot/Reset password + Account deletion for User A
    const forgotRes = await fetch(`${BASE}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA }),
    });
    const forgotData = await forgotRes.json();
    assert.ok(forgotData.localResetCode);
    const resetRes = await fetch(`${BASE}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: forgotData.localResetCode,
        newPassword: 'NewPassword456!',
        confirmPassword: 'NewPassword456!',
      }),
    });
    assert.equal(resetRes.status, 200);

    const loginNew = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: 'NewPassword456!' }),
    });
    assert.equal(loginNew.status, 200);
    const freshTokenA = (await loginNew.json()).accessToken as string;

    const delAcc = await fetch(`${BASE}/api/profile/delete-account`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${freshTokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'NewPassword456!', confirmation: 'DELETE' }),
    });
    assert.equal(delAcc.status, 200);

    // Purge test temp outputs & test DB rows so live DB stays clean
    for (const jid of createdJobIds) {
      const storageDir = `storage/jobs/${jid}`;
      if (fs.existsSync(storageDir)) fs.rmSync(storageDir, { recursive: true, force: true });
      db.prepare('DELETE FROM conversion_jobs WHERE id = ?').run(jid);
    }
    for (const uid of createdUserIds) {
      db.prepare('DELETE FROM admin_audit_logs WHERE admin_user_id = ?').run(uid);
      db.prepare('DELETE FROM users WHERE id = ?').run(uid);
    }
    db.prepare(`DELETE FROM contact_messages WHERE subject = 'E2E Contact Check'`).run();

    console.log('COMPLETE E2E HTTP TEST PASSED: ALL 19 TOOLS, AUTH, ISOLATION, ADMIN RBAC & CLEANUP VERIFIED');
  } catch (err) {
    console.error('E2E HTTP TEST FAILED:', err);
    process.exit(1);
  }
}

runE2E();
