/**
 * The morning brief: the one email the automatic run sends the pharmacist each
 * morning with the whole picture, not only the purchase order.
 *
 * It carries, in this order: where the center stands (sessions at risk per
 * branch and the first risk date, stock expiring before use, stock above what
 * the schedule uses), the dashboard as a small table, every decision the agent
 * prepared with its proof, and where the approval happens. The run also renders
 * the dashboard as a standalone HTML page and attaches it, so the pharmacist can
 * see the state without opening the app.
 *
 * Two rules, the same two the rest of the automatic path follows:
 *   1. It notifies. The message carries the numbers and a link to the approval
 *      in the dashboard. It cannot approve anything: the approve call lives in
 *      the UI and in the store, and nothing here imports it. Replying to the
 *      email is not an approval, and the message says so.
 *   2. It is honest about delivery. Without SMTP settings the message is written
 *      to the in-app outbox and marked as such, so the demo never claims an
 *      email left the building when it did not. With SMTP settings it is sent
 *      with its attachment and the real result is recorded.
 */
import { store, AUTOMATION_ACTOR } from './store';
import { persistEmail } from './persistence';
import { sendMail, smtpConfigFromEnv, SmtpConfig } from './smtp';
import type { Branch, Dataset, EmailMessage, Proposal } from './types';

export const DEFAULT_PHARMACIST_EMAIL = 'pharmacist@sessio.demo';
export const DEFAULT_PHARMACIST_NAME = 'Responsible Pharmacist';

export interface PharmacistContact {
  name: string;
  email: string;
}

export function pharmacistContact(env: NodeJS.ProcessEnv = process.env): PharmacistContact {
  return {
    name: String(env.SESSIO_PHARMACIST_NAME ?? '').trim() || DEFAULT_PHARMACIST_NAME,
    email: String(env.SESSIO_PHARMACIST_EMAIL ?? '').trim() || DEFAULT_PHARMACIST_EMAIL,
  };
}

/** The pharmacist at a branch that receives stock. */
export function branchPharmacistContact(branch: Branch, env: NodeJS.ProcessEnv = process.env): PharmacistContact {
  const envKey = 'SESSIO_BRANCH_PHARMACIST_EMAIL_' + branch.branchId.replace(/^BR-/, '').toUpperCase();
  const fallback = 'pharmacist.' + branch.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '@sessio.demo';
  return {
    name: branch.pharmacistName || ('Pharmacist, ' + branch.name),
    email: String(env[envKey] ?? '').trim() || branch.pharmacistEmail || fallback,
  };
}

/** Where the pharmacist approves: the pending-proposals table in the dashboard. */
export function approvalUrl(env: NodeJS.ProcessEnv = process.env): string {
  const base = String(env.SESSIO_BASE_URL ?? '').trim() || 'http://localhost:' + String(process.env.PORT ?? '8080');
  return base.replace(/\/+$/, '') + '/dashboard?scroll=pending';
}

/** One branch's line in the brief. */
export interface BriefBranch {
  branchId: string;
  branchName: string;
  sessionsScheduled: number;
  atRisk: number;
  firstRiskDate: string | null;
  limitingItem: string | null;
}

/** One decision the agent prepared. */
export interface BriefAction {
  kind: 'transfer' | 'purchase' | 'cut' | 'alert';
  headline: string;
  /** The proof, one short line each. */
  lines: string[];
  proposalId: string | null;
}

/** The waste figures, in money, as the engine computed them. */
export interface BriefWaste {
  currency: string;
  expiringUnusedValue: number;
  expiringUnusedUnits: number;
  expiringCount: number;
  expiringTop: { itemName: string; unit: string; quantity: number; batchId: string; expiry: string } | null;
  excessValue: number;
  excessUnits: number;
  excessCount: number;
  excessTop: { itemName: string; unit: string; excess: number; value: number } | null;
}

/** The dashboard page the run renders for itself, attached to the brief. */
export interface BriefSnapshot {
  name: string;
  html: string;
}

export interface MorningBriefInput {
  runId: string;
  trigger: string;
  /** Real clock of the run. */
  ranAt: string;
  /** The dataset's synthetic clock, used for the stored record. */
  now: string;
  currency: string;
  branches: BriefBranch[];
  totalSessions: number;
  totalAtRisk: number;
  waste: BriefWaste | null;
  actions: BriefAction[];
  snapshot: BriefSnapshot | null;
}

function money(value: number): string {
  return value.toLocaleString('en-US');
}

function localStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  // The brief is written in the center's zone, so the stamp matches the schedule
  // the dashboard shows instead of the server's own clock.
  const parts: Record<string, string> = {};
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  for (const part of fmt.formatToParts(date)) parts[part.type] = part.value;
  return parts.day + '/' + parts.month + ' ' + parts.hour + ':' + parts.minute;
}

/** English plural for a label, so "22 unit" never ships. */
function plural(label: string, quantity: number): string {
  if (Math.abs(quantity) === 1) return label;
  return label.endsWith('s') ? label : label + 's';
}

function trimNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

/** The subject names the asks, so the pharmacist knows from the inbox alone. */
function subjectFor(input: MorningBriefInput): string {
  const asks = input.actions.filter((a) => a.kind !== 'alert');
  if (asks.length === 0) {
    return '[Sessio] Morning brief: nothing waiting for you today';
  }
  return '[Sessio] Morning brief: ' + asks.length + ' decision' + (asks.length === 1 ? '' : 's') +
    ' waiting for your approval (' + asks[0].headline.replace(/^[A-Z]/, (c) => c.toLowerCase()) +
    (asks.length > 1 ? ', and ' + (asks.length - 1) + ' more' : '') + ')';
}

/** A fixed-width table, because the brief is read in a mail client, not a browser. */
function branchTable(input: MorningBriefInput): string[] {
  const nameWidth = Math.max(12, ...input.branches.map((b) => b.branchName.length), 'All branches'.length);
  const pad = (text: string, width: number) => text + ' '.repeat(Math.max(0, width - text.length));
  const rows: string[] = [];
  rows.push('  ' + pad('Branch', nameWidth) + '  Sessions  At risk  First risk');
  for (const b of input.branches) {
    rows.push('  ' + pad(b.branchName, nameWidth) + '  ' +
      pad(String(b.sessionsScheduled), 8) + '  ' +
      pad(String(b.atRisk), 7) + '  ' + (b.firstRiskDate ?? '-'));
  }
  rows.push('  ' + pad('All branches', nameWidth) + '  ' +
    pad(String(input.totalSessions), 8) + '  ' + pad(String(input.totalAtRisk), 7) + '  -');
  return rows;
}

export function composeMorningBrief(input: MorningBriefInput): { subject: string; body: string } {
  const subject = subjectFor(input);
  const currency = input.waste?.currency ?? input.currency;
  const lines: string[] = [];

  lines.push('Hello,');
  lines.push('');
  lines.push('The automatic check in Sessio ran on its own this morning (' + localStamp(input.now) +
    ') without anyone opening the app. Here is where the center stands, and what is waiting for you.');
  lines.push('');

  // 1. Where it stands: risk per branch, then the two waste figures.
  lines.push('Where it stands');
  const atRiskBranches = input.branches.filter((b) => b.atRisk > 0);
  if (atRiskBranches.length === 0) {
    lines.push('\u2022 No scheduled session is at risk on the current stock.');
  } else {
    lines.push('\u2022 ' + input.totalAtRisk + ' of ' + input.totalSessions + ' scheduled sessions at risk: ' +
      atRiskBranches.map((b) => b.atRisk + ' at ' + b.branchName +
        (b.limitingItem ? ' (' + b.limitingItem + ')' : '') +
        (b.firstRiskDate ? ', first risk ' + b.firstRiskDate : '')).join('; ') + '.');
  }
  if (input.waste && input.waste.expiringUnusedValue > 0) {
    const top = input.waste.expiringTop;
    lines.push('\u2022 Expiring before it can be used: ' +
      (top ? trimNumber(top.quantity) + ' ' + plural(top.itemName, top.quantity) + ', ' : '') +
      money(input.waste.expiringUnusedValue) + ' ' + currency +
      (top ? ', batch ' + top.batchId + ', expires ' + top.expiry : '') +
      '. That stock is already paid for.');
  }
  if (input.waste && input.waste.excessValue > 0) {
    const top = input.waste.excessTop;
    lines.push('\u2022 Above what the schedule uses: ' + money(input.waste.excessValue) + ' ' + currency +
      (input.waste.excessCount ? ' across ' + input.waste.excessCount + ' items' : '') +
      (top ? ', the largest line ' + trimNumber(top.excess) + ' ' + plural(top.itemName, top.excess) +
        ' (' + money(top.value) + ' ' + currency + ')' : '') + '.');
  }
  if (input.waste && (input.waste.expiringUnusedValue > 0 || input.waste.excessValue > 0)) {
    lines.push('  Both figures are the price of the stock, not a saving and not a booked loss.');
  }
  lines.push('');

  // 2. The dashboard, as a table: the same figures, without opening the app.
  lines.push('The dashboard, in one look');
  for (const row of branchTable(input)) lines.push(row);
  if (input.waste) {
    lines.push('  Expiring before use ' + money(input.waste.expiringUnusedValue) + ' ' + currency +
      ' \u00b7 Above what the schedule uses ' + money(input.waste.excessValue) + ' ' + currency +
      ' \u00b7 Decisions waiting: ' + input.actions.filter((a) => a.kind !== 'alert').length);
  }
  if (input.snapshot) {
    lines.push('  Attached: ' + input.snapshot.name);
  }
  lines.push('');

  // 3. Every decision on one line. The proof behind each one is on the attached
  //    page, which the run renders from the same numbers.
  lines.push('What needs your approval');
  for (const action of input.actions) {
    const label = action.kind === 'alert' ? 'Alert' : 'Approve';
    lines.push('\u2022 ' + label + ': ' + action.headline + (action.proposalId ? ' (' + action.proposalId + ')' : '') + '.');
  }
  lines.push('  The proof behind each decision - the surplus it comes from, the dates, the re-simulation - is on the attached page.');
  if (input.actions.some((a) => a.kind === 'transfer')) {
    lines.push('  Approving a transfer also emails the receiving branch\'s pharmacist to confirm.');
  }
  lines.push('');

  // 4. Where the decision happens, and the gate.
  lines.push('How to approve');
  lines.push('\u2022 Approved in the dashboard, by a pharmacist:');
  lines.push('  ' + approvalUrl());
  lines.push('\u2022 Replying to this email is not an approval. The automatic run cannot approve anything, ' +
    'and every step it took is in the audit trail.');
  lines.push('');
  lines.push('The data in this build is synthetic, for the demo.');
  lines.push('Sessio automatic run ' + input.runId);

  return { subject, body: lines.join('\n') };
}

/** One brief per day per set of proposals: a repeated run on the same day is silent. */
export function briefKeyFor(now: string, proposalIds: string[]): string {
  const ids = proposalIds.slice().sort();
  return now.slice(0, 10) + '|' + (ids.length ? ids.join('+') : 'no-proposals');
}

/** True when the pharmacist already has this morning's brief. */
export function briefAlreadySent(key: string): boolean {
  return store.outbox.some((email) => email.briefKey === key);
}

function nextEmailId(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return 'MAIL-' + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '-' +
    pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + '-' +
    Math.floor(Math.random() * 1e4).toString(36);
}

/**
 * Compose, record and (when SMTP is configured) send. Returns the stored record
 * synchronously: the outbox entry and the audit line exist before this returns,
 * so a scheduled run stays synchronous. Delivery continues in the background and
 * updates the same record when it resolves.
 */
export function prepareMorningBrief(input: MorningBriefInput): EmailMessage {
  const contact = pharmacistContact();
  const config = smtpConfigFromEnv();
  const { subject, body } = composeMorningBrief(input);
  const proposalIds = input.actions.map((a) => a.proposalId).filter((id): id is string => !!id);
  const briefKey = briefKeyFor(input.now, proposalIds);
  const email: EmailMessage = {
    emailId: nextEmailId(),
    to: contact.email,
    toName: contact.name,
    from: config ? config.from : 'sessio@sessio.demo',
    subject,
    body,
    proposalId: proposalIds[0] ?? null,
    proposalIds,
    briefKey,
    attachmentName: input.snapshot ? input.snapshot.name : null,
    attachmentHtml: input.snapshot ? input.snapshot.html : null,
    runId: input.runId,
    trigger: input.trigger,
    createdAt: input.now,
    delivery: config ? 'smtp' : 'outbox',
    status: config ? 'sending' : 'outbox',
    detail: config
      ? 'Sending it over SMTP (' + config.host + ':' + config.port + ')' +
        (input.snapshot ? ' with ' + input.snapshot.name + ' attached.' : '.')
      : 'Demo build: the email is recorded in the app outbox instead of being sent' +
        (input.snapshot ? ', with ' + input.snapshot.name + ' attached in the record.' : '.') +
        '',
    sentAt: null,
  };

  const deliveryNote = config
    ? 'Sending it over SMTP to ' + config.host + ':' + config.port + '.'
    : 'Demo build: it is in the app outbox and nothing was transmitted.';

  const covers = proposalIds.length ? proposalIds.join(', ') : 'no proposal';

  store.queueEmail(email);
  store.log(AUTOMATION_ACTOR, 'agent', 'pharmacist_email_prepared', proposalIds[0] ?? email.emailId, null, email.status,
    'Automatic run emailed the pharmacist the morning brief covering ' + covers + ' to ' + contact.email +
    ' ("' + subject + '")' + (input.snapshot ? ', with the dashboard attached as ' + input.snapshot.name : '') +
    '. ' + deliveryNote +
    ' The message only reports and links to the approval in the dashboard; it approves nothing.',
    { automatic: true, trigger: input.trigger });

  if (config) {
    inflight = inflight.then(() => deliver(email, config)).catch(() => undefined);
  }
  return email;
}

/* ------------------------------------------------------------------------- *
 * The second email: the receiving branch, after a transfer is approved.
 *
 * The rule she set: nothing goes to the other branch before the approval. When
 * a pharmacist approves a transfer, the run emails the pharmacist at the branch
 * that will receive the stock, with the item, the quantity, the batch and its
 * expiry, the arrival date and the proposal id, and asks them to confirm they
 * need it. It is audited like every other step, and it approves nothing.
 * ------------------------------------------------------------------------- */

function itemOf(dataset: Dataset, itemId: string): { name: string; unit: string } {
  const item = dataset.items.find((i) => i.itemId === itemId);
  return { name: item ? item.name : itemId, unit: item ? item.unit : 'unit' };
}

function branchOf(dataset: Dataset, branchId: string): Branch {
  const branch = dataset.branches.find((b) => b.branchId === branchId);
  return branch ?? { branchId, name: branchId, city: '' };
}

/** Day and month, the way the rest of the demo writes a date. */
function shortDate(date: string): string {
  const parts = date.slice(0, 10).split('-');
  return parts.length === 3 ? parts[2] + '/' + parts[1] : date;
}

export function composeBranchEmail(proposal: Proposal, dataset: Dataset, approvedBy: string): { subject: string; body: string } {
  const proof = proposal.transferProof;
  const item = itemOf(dataset, proposal.itemId);
  const from = branchOf(dataset, proof?.fromBranchId ?? proposal.fromBranchId ?? '');
  const to = branchOf(dataset, proof?.toBranchId ?? proposal.toBranchId ?? '');
  const quantity = proof?.quantity ?? proposal.quantity;
  const batches = proof?.batches ?? [];
  const arrival = proof?.arrivalDate ?? proposal.expectedDelivery;
  const subject = '[Sessio] ' + trimNumber(quantity) + ' ' + plural(item.name, quantity) + ' on the way to ' +
    to.name + ' on ' + shortDate(arrival) + ': do you need them? (' + proposal.proposalId + ')';

  const lines: string[] = [];
  lines.push('Hello,');
  lines.push('');
  lines.push('The pharmacist at ' + from.name + ' approved a transfer to you this morning, so ' +
    trimNumber(quantity) + ' ' + plural(item.name, quantity) + ' are on their way to ' + to.name + '.');
  lines.push('This email asks one thing: do you need them?');
  lines.push('');
  lines.push('What is coming');
  lines.push('  Item: ' + item.name + ' (' + item.unit + ')');
  lines.push('  Quantity: ' + trimNumber(quantity));
  if (batches.length) {
    lines.push('  Batch: ' + batches.map((b) => b.batchId + ', expires ' + b.expiry).join('; '));
    if (proof) lines.push('  Earliest expiry of the batch sent: ' + proof.earliestExpiry);
  }
  lines.push('  Leaves ' + from.name + ' on ' + shortDate(dataset.now) + ', arrives ' + to.name + ' on ' + shortDate(arrival));
  if (proof) {
    lines.push('  Last used at ' + to.name + ' by ' + shortDate(proof.lastUsedDate) + ', before that expiry');
  }
  lines.push('  Proposal: ' + proposal.proposalId + ', approved by ' + approvedBy);
  lines.push('');
  lines.push('Why it comes to you');
  if (proof) {
    lines.push('  ' + to.name + ' is ' + trimNumber(proof.quantity) + ' ' + plural(item.name, proof.quantity) +
      ' short for its scheduled sessions; ' + from.name + ' holds ' + trimNumber(proof.donorSurplus) +
      ' above what its own sessions need, so none of its own coverage is lost.');
    lines.push('  ' + from.name + ' at risk before the transfer: ' + proof.donorAtRiskBefore +
      ', after: ' + proof.donorAtRiskAfter + '. ' + to.name + ' at risk before: ' + proof.atRiskBefore +
      ', after: ' + proof.atRiskAfter + '.');
  } else {
    lines.push('  ' + proposal.reason);
  }
  lines.push('');
  lines.push('What to do');
  lines.push('  Reply to this email to confirm you need them, or say so if the quantity is wrong for your sessions.');
  lines.push('  The reply is read by a person. The automatic run cannot approve, reject or move anything, and this');
  lines.push('  email moved nothing by itself: it follows an approval that a pharmacist already gave.');
  lines.push('');
  lines.push('Every step is in the audit trail.');
  lines.push('The data in this build is synthetic, for the demo.');
  lines.push('Sessio automatic run ' + store.runId);

  return { subject, body: lines.join('\n') };
}

/**
 * Composes, records and (when SMTP is configured) sends the branch email. Called
 * from the store the moment a transfer is approved, so the order is fixed: the
 * approval is on the record first, the email after it.
 */
export function prepareBranchEmail(proposal: Proposal, dataset: Dataset, approvedBy: string): EmailMessage | null {
  if (proposal.kind !== 'transfer' || !proposal.transferProof) return null;
  const to = branchOf(dataset, proposal.transferProof.toBranchId);
  const contact = branchPharmacistContact(to);
  const config = smtpConfigFromEnv();
  const { subject, body } = composeBranchEmail(proposal, dataset, approvedBy);
  const email: EmailMessage = {
    emailId: nextEmailId(),
    to: contact.email,
    toName: contact.name,
    from: config ? config.from : 'sessio@sessio.demo',
    subject,
    body,
    proposalId: proposal.proposalId,
    proposalIds: [proposal.proposalId],
    kind: 'branch',
    attachmentName: null,
    attachmentHtml: null,
    runId: store.runId,
    trigger: 'transfer_approved',
    createdAt: dataset.now,
    delivery: config ? 'smtp' : 'outbox',
    status: config ? 'sending' : 'outbox',
    detail: config
      ? 'Sending it over SMTP (' + config.host + ':' + config.port + ') to the receiving branch.'
      : 'Demo build: branch emails are recorded in the app outbox instead of being sent. ' +
        'Nothing was transmitted.',
    sentAt: null,
  };

  store.queueEmail(email);
  store.log(AUTOMATION_ACTOR, 'agent', 'branch_email_prepared', proposal.proposalId, 'approved', email.status,
    "The transfer was approved, so the run emailed the receiving branch's pharmacist (" + contact.email + ' at ' +
    to.name + ') with the item, quantity, batch and expiry, arrival date and proposal id, asking them to confirm ' +
    'they need it. ' + (config ? 'Sending it over SMTP.' : 'Nothing was transmitted.') +
    ' The email follows the approval; it is not an approval and it moves nothing.',
    { automatic: true, trigger: 'transfer_approved' });

  if (config) {
    inflight = inflight.then(() => deliver(email, config)).catch(() => undefined);
  }
  return email;
}

/** The store calls this after a transfer is approved. Nothing is emailed before. */
store.onTransferApproved = (proposal, approvedBy) => {
  prepareBranchEmail(proposal, store.dataset, approvedBy);
};

let inflight: Promise<void> = Promise.resolve();

/** Resolves when every queued delivery has finished. Used by the CLI and tests. */
export function whenIdle(): Promise<void> {
  return inflight;
}

async function deliver(email: EmailMessage, config: SmtpConfig): Promise<void> {
  const result = await sendMail(config, {
    to: email.to,
    toName: email.toName,
    subject: email.subject,
    text: email.body,
    attachments: email.attachmentName && email.attachmentHtml
      ? [{ filename: email.attachmentName, content: email.attachmentHtml, contentType: 'text/html; charset=UTF-8' }]
      : undefined,
  });

  email.status = result.ok ? 'sent' : 'failed';
  email.detail = result.detail;
  email.sentAt = result.ok ? new Date().toISOString() : null;
  persistEmail(store.runId, email);

  const covers = (email.proposalIds && email.proposalIds.length ? email.proposalIds : [email.proposalId ?? email.emailId])
    .join(', ');

  const isBranch = email.kind === 'branch';
  store.log(AUTOMATION_ACTOR, 'agent',
    result.ok ? (isBranch ? 'branch_email_sent' : 'pharmacist_email_sent')
      : (isBranch ? 'branch_email_failed' : 'pharmacist_email_failed'),
    email.proposalId ?? email.emailId, 'sending', email.status,
    (result.ok
      ? (isBranch
        ? 'The receiving branch\'s pharmacist was emailed the transfer note covering ' + covers + ' at ' + email.to + '. '
        : 'The pharmacist was emailed the morning brief covering ' + covers + ' at ' + email.to +
          (email.attachmentName ? ', with ' + email.attachmentName + ' attached' : '') + '. ')
      : (isBranch
        ? 'The transfer note to the receiving branch\'s pharmacist covering ' + covers + ' did not go out. '
        : 'The morning brief to the pharmacist covering ' + covers + ' did not go out. ')) + result.detail,
    { automatic: true, trigger: email.trigger });
}

/** Kept for the CLI check output: the proposal ids the last brief carried. */
export function briefCovers(email: EmailMessage): string {
  return (email.proposalIds && email.proposalIds.length ? email.proposalIds : [email.proposalId ?? '-']).join(', ');
}
