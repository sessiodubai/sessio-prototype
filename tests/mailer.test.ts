import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server, Socket } from 'node:net';
import { applySupplierDelay, buildDataset, makeDataStale } from '../src/data';
import { store } from '../src/store';
import { resetAutomation, runAutomaticCheck } from '../src/automation';
import { whenIdle } from '../src/mailer';

const delayScenario = () => applySupplierDelay(buildDataset(), '2026-12-13');
const staleScenario = () => makeDataStale(applySupplierDelay(buildDataset(), '2026-12-13'));

const SMTP_VARS = [
  'SESSIO_SMTP_HOST', 'SESSIO_SMTP_PORT', 'SESSIO_SMTP_SECURE', 'SESSIO_SMTP_USER',
  'SESSIO_SMTP_PASS', 'SESSIO_SMTP_FROM', 'SESSIO_SMTP_FROM_NAME', 'SESSIO_SMTP_TIMEOUT_MS',
  'SESSIO_PHARMACIST_EMAIL', 'SESSIO_PHARMACIST_NAME', 'SESSIO_BASE_URL',
];

function clearMailEnv(): void {
  for (const key of SMTP_VARS) delete process.env[key];
}

/** A tiny SMTP server that records what it is handed. No TLS, no auth. */
function fakeSmtp(): Promise<{ server: Server; port: number; messages: string[]; sockets: Socket[]; close: () => Promise<void> }> {
  const messages: string[] = [];
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    let buffer = '';
    let inData = false;
    let current = '';
    socket.setEncoding('utf8');
    socket.write('220 test.local ESMTP\r\n');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        const index = buffer.indexOf('\r\n');
        if (index < 0) return;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            messages.push(current);
            current = '';
            socket.write('250 2.0.0 Ok: queued as TEST1\r\n');
          } else {
            current += line + '\r\n';
          }
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-test.local\r\n250-SIZE 1000000\r\n250 8BITMIME\r\n');
        } else if (upper.startsWith('MAIL FROM')) {
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.5 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 2.0.0 Ok\r\n');
        }
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({
        server,
        port,
        messages,
        sockets,
        close: () => new Promise<void>((done) => {
          for (const socket of sockets) socket.destroy();
          server.close(() => done());
        }),
      });
    });
  });
}

/** The base64 body of a received message, decoded. Handles a multipart message too. */
function decodeBody(raw: string): string {
  const split = raw.indexOf('\r\n\r\n');
  const body = split >= 0 ? raw.slice(split + 4) : raw;
  const firstPart = body.split(/--[^\r\n]+/).find((part) => /Content-Type: text\/plain/.test(part)) ?? body;
  const text = firstPart.slice(firstPart.indexOf('\r\n\r\n') + 4);
  return Buffer.from(text.replace(/\r\n/g, ''), 'base64').toString('utf8');
}

test('the automatic run writes the morning brief to the outbox when SMTP is not configured', () => {
  clearMailEnv();
  store.reset(delayScenario());
  resetAutomation();

  const run = runAutomaticCheck('schedule');

  assert.ok(run.email, 'the run should have emailed the pharmacist the morning brief');
  assert.equal(run.email!.proposalIds!.length, 4);
  assert.equal(run.email!.to, 'pharmacist@sessio.demo');
  assert.equal(run.email!.delivery, 'outbox');
  assert.equal(run.email!.status, 'outbox');
  assert.match(run.email!.subject, /4 decisions waiting for your approval/);
  assert.match(run.email!.body, /Al Noor Medical/);
  assert.match(run.email!.body, /Buy 14 Dialyzers from Al Noor Medical \(fast\), arriving 2026-12-09/);
  assert.match(run.email!.body, /dashboard\?scroll=pending/);
  assert.match(run.email!.detail, /SMTP/);
  assert.match(run.email!.detail, /sessio-dashboard-2026-12-07\.html/);

  // The dashboard travels with the brief, rendered by the run itself.
  assert.equal(run.email!.attachmentName, 'sessio-dashboard-2026-12-07.html');
  assert.match(run.email!.attachmentHtml!, /Dubai/);
  assert.match(run.email!.attachmentHtml!, /Sharjah/);
  assert.match(run.email!.attachmentHtml!, /What the agent proposes/);

  assert.equal(store.outbox.length, 1);
  assert.equal(store.outbox[0].emailId, run.email!.emailId);
  assert.match(run.summary, /outbox/);
});

test('the brief carries the whole picture: risk per branch, waste, the dashboard table and every decision', () => {
  clearMailEnv();
  store.reset(delayScenario());
  resetAutomation();

  const run = runAutomaticCheck('schedule');
  const body = run.email!.body;

  // Risk per branch, with the first risk date of each.
  assert.match(body, /27 of 84 scheduled sessions at risk: 15 at Dubai \(dialyzer\), first risk 2026-12-09; 12 at Sharjah \(bicarbonate\), first risk 2026-12-14/);
  // The waste and the frozen money, both halves, priced and not called a saving.
  assert.match(body, /Expiring before it can be used: 15 Bicarbonate cartridges, 825 AED, batch BC-3, expires 2026-12-11/);
  assert.match(body, /That stock is already paid for/);
  assert.match(body, /Above what the schedule uses: 39,802 AED across 5 items/);
  assert.match(body, /not a saving and not a booked loss/);
  // The dashboard as a table, so she does not have to open the app.
  assert.match(body, /The dashboard, in one look/);
  assert.match(body, /Dubai +60 +15 +2026-12-09/);
  assert.match(body, /Sharjah +24 +12 +2026-12-14/);
  assert.match(body, /All branches +84 +27/);
  assert.match(body, /sessio-dashboard-2026-12-07\.html/);
  // One line per decision, the cheap one first; the proofs live on the attached page.
  assert.match(body, /\u2022 Approve: Move 6 Dialyzers from Sharjah to Dubai, no money \(PROP-TRANSFER-dialyzer-BR-SHJ-BR-DXB-6\)\./);
  assert.match(body, /\u2022 Approve: Buy 14 Dialyzers from Al Noor Medical \(fast\), arriving 2026-12-09/);
  assert.match(body, /\u2022 Approve: Cut 60 Bloodlines from planned order PO-2001/);
  assert.match(body, /\u2022 Approve: Move 12 Bicarbonate cartridges from Dubai to Sharjah, no money/);
  assert.match(body, /The proof behind each decision/);
  assert.ok(run.email!.body.split(/\s+/).filter(Boolean).length < 300, 'short enough to read in a minute');
  assert.deepEqual(run.email!.proposalIds, run.actions.map((a) => a.proposalId));
  // One gate, and the email never counts as one.
  assert.match(body, /Approved in the dashboard, by a pharmacist or a supervisor/);
  assert.match(body, /Replying to this email is not an approval/);
  assert.match(body, /cannot approve anything/);
  assert.equal(store.proposals.every((p) => p.status === 'pending_approval'), true, 'the email approved nothing');
});

test('the email is audited as automatic and the proposal is still waiting for a human', () => {
  clearMailEnv();
  store.reset(delayScenario());
  resetAutomation();

  const run = runAutomaticCheck('schedule');
  const prepared = store.audit.filter((e) => e.action === 'pharmacist_email_prepared');

  assert.equal(prepared.length, 1);
  assert.equal(prepared[0].automatic, true);
  assert.equal(prepared[0].trigger, 'schedule');
  assert.equal(prepared[0].targetId, run.actions[0].proposalId);
  assert.match(prepared[0].rationale, /approves nothing/);
  assert.match(prepared[0].rationale, /sessio-dashboard-2026-12-07\.html/);

  // Emailing is not approving: every proposal is untouched and nothing was ordered.
  assert.ok(store.proposals.every((p) => p.status === 'pending_approval'));
  assert.equal(store.audit.some((e) => e.action === 'proposal_approved'), false);
  assert.equal(store.supplierNotifications.length, 0);
});

test('a repeated run on the same day does not send the pharmacist a second brief', () => {
  clearMailEnv();
  store.reset(delayScenario());
  resetAutomation();

  const first = runAutomaticCheck('schedule');
  const second = runAutomaticCheck('schedule');

  assert.equal(store.outbox.length, 1);
  assert.equal(first.email!.emailId, store.outbox[0].emailId);
  assert.equal(second.email, null, 'the second run reused the open proposals, so it sent nothing');
  assert.ok(store.audit.some((e) => e.action === 'pharmacist_email_skipped' && e.automatic === true));
});

test('no brief when the run escalates; a cut-only brief when nothing is at risk but stock is', () => {
  clearMailEnv();

  store.reset(staleScenario());
  resetAutomation();
  const escalated = runAutomaticCheck('schedule');
  assert.equal(escalated.outcome, 'escalated');
  assert.equal(escalated.email, null);
  assert.equal(store.outbox.length, 0);

  // Covered at both branches, but stock still sits above what the schedule uses.
  const covered = buildDataset();
  covered.batches.find((b) => b.batchId === 'BC-4')!.remaining = 40;
  store.reset(covered);
  resetAutomation();
  const nothing = runAutomaticCheck('schedule');
  assert.equal(nothing.outcome, 'proposal_prepared');
  assert.equal(nothing.found.totalAtRisk, 0);
  assert.ok(nothing.email, 'no risk, but the cut still needs the pharmacist, so the brief still goes out');
  assert.match(nothing.email!.body, /No scheduled session is at risk on the current stock/);
  assert.match(nothing.email!.body, /Approve: Cut 60 Bloodlines/);
  assert.equal(/Approve: (Buy|Move)/.test(nothing.email!.body), false, 'nothing is bought or moved when no session is at risk');
  assert.equal(store.outbox.length, 1);
});

test('with SMTP configured the message is actually transmitted and the result is recorded', async () => {
  clearMailEnv();
  const smtp = await fakeSmtp();
  process.env.SESSIO_SMTP_HOST = '127.0.0.1';
  process.env.SESSIO_SMTP_PORT = String(smtp.port);
  process.env.SESSIO_SMTP_SECURE = 'false';
  process.env.SESSIO_SMTP_FROM = 'sessio@demo.local';
  process.env.SESSIO_PHARMACIST_EMAIL = 'dr.pharmacist@demo.local';

  try {
    store.reset(delayScenario());
    resetAutomation();

    const run = runAutomaticCheck('schedule');
    assert.ok(run.email);
    assert.equal(run.email!.delivery, 'smtp');
    assert.equal(run.email!.to, 'dr.pharmacist@demo.local');
    assert.equal(run.email!.status, 'sending', 'the outbox record exists before the send resolves');

    await whenIdle();

    assert.equal(smtp.messages.length, 1, 'the fake server should have received exactly one message');
    const raw = smtp.messages[0];
    assert.match(raw, /To: .*dr\.pharmacist@demo\.local/);
    assert.match(raw, /Content-Type: text\/plain; charset=UTF-8/);
    const body = decodeBody(raw);
    assert.match(body, new RegExp(run.proposal!.proposalId));
    assert.match(body, /Approved in the dashboard, by a pharmacist or a supervisor/);

    assert.equal(store.outbox[0].status, 'sent');
    assert.ok(store.outbox[0].sentAt);
    const sent = store.audit.filter((e) => e.action === 'pharmacist_email_sent');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].automatic, true);
    assert.equal(sent[0].newStatus, 'sent');
  } finally {
    await smtp.close();
    clearMailEnv();
  }
});

test('a failed transmission is recorded as failed instead of claimed as sent', async () => {
  clearMailEnv();
  process.env.SESSIO_SMTP_HOST = '127.0.0.1';
  process.env.SESSIO_SMTP_PORT = '1';
  process.env.SESSIO_SMTP_SECURE = 'false';
  process.env.SESSIO_SMTP_TIMEOUT_MS = '2000';

  try {
    store.reset(delayScenario());
    resetAutomation();

    const run = runAutomaticCheck('schedule');
    assert.ok(run.email);
    await whenIdle();

    assert.equal(store.outbox[0].status, 'failed');
    assert.equal(store.outbox[0].sentAt, null);
    assert.ok(store.audit.some((e) => e.action === 'pharmacist_email_failed' && e.newStatus === 'failed'));
  } finally {
    clearMailEnv();
  }
});
