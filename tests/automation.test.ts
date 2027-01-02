import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applySupplierDelay, buildDataset, makeDataStale } from '../src/data';
import { store } from '../src/store';
import {
  automationState, resetAutomation, runAutomaticCheck, startScheduler, stopScheduler,
} from '../src/automation';

const delayScenario = () => applySupplierDelay(buildDataset(), '2026-12-13');
const staleScenario = () => makeDataStale(applySupplierDelay(buildDataset(), '2026-12-13'));

test('automatic run prepares a plan on the seeded scenario: transfer, buy, cut, transfer', () => {
  store.reset(delayScenario());
  resetAutomation();

  const run = runAutomaticCheck('schedule');

  assert.equal(run.outcome, 'proposal_prepared');
  assert.equal(run.found.totalScheduled, 84);
  assert.equal(run.found.totalAtRisk, 27);
  assert.equal(run.found.firstRiskDate, '2026-12-09');
  assert.equal(run.found.confidence.level, 'medium');
  // The branch view is what finds the second shortage.
  assert.equal(run.found.branches.length, 2);
  assert.deepEqual(run.found.branches.map((b) => [b.branchName, b.atRisk]), [['Dubai', 15], ['Sharjah', 12]]);

  // The order of the plan: the cheap transfer first, then a purchase for what is
  // left, then the cut, then the transfer that saves the other branch.
  assert.deepEqual(run.actions.map((a) => a.kind), ['transfer', 'purchase', 'cut', 'transfer']);

  const transfer = run.actions[0];
  assert.equal(transfer.itemId, 'dialyzer');
  assert.equal(transfer.quantity, 6);
  assert.equal(transfer.branchName, 'Dubai');
  assert.ok(transfer.proposalId);

  const purchase = run.actions[1];
  assert.equal(purchase.quantity, 14);
  assert.equal(purchase.money, 14 * 320);
  assert.match(purchase.headline, /Al Noor Medical/);

  const cut = run.actions[2];
  assert.equal(cut.kind, 'cut');
  assert.equal(cut.quantity, 60);
  assert.equal(cut.money, 9000);

  const back = run.actions[3];
  assert.equal(back.itemId, 'bicarbonate');
  assert.equal(back.quantity, 12);
  assert.equal(back.branchName, 'Sharjah');

  assert.equal(store.proposals.length, 4);
  assert.equal(store.proposals.filter((p) => p.kind === 'transfer').length, 2);
  assert.equal(store.proposals.filter((p) => p.kind === 'reduction').length, 1);
  assert.ok(store.proposals.every((p) => p.status === 'pending_approval'));
  assert.ok(store.proposals.every((p) => p.preparedBy === 'automation'));
  assert.ok(store.proposals.every((p) => p.branchId || p.toBranchId));

  // The plan resolves every session the projection flagged.
  assert.equal(run.reduction!.quantity, 60);
  assert.equal(run.reduction!.moneyFreed, 9000);
});

test('every automatic run is written to the audit trail and marked automatic', () => {
  store.reset(delayScenario());
  resetAutomation();

  const run = runAutomaticCheck('schedule');
  const automatic = store.audit.filter((e) => e.automatic === true);

  assert.ok(automatic.length >= 3, 'started, assessed and prepared should all be recorded');
  assert.ok(automatic.every((e) => e.actorId === 'scheduler'));
  assert.ok(automatic.every((e) => e.trigger === 'schedule'));
  assert.deepEqual(automatic.map((e) => e.action), [
    'automation_run_started', 'automation_risk_assessed', 'transfer_proposed', 'proposal_created',
    'reduction_proposed', 'transfer_proposed', 'automation_plan_prepared', 'pharmacist_email_prepared',
  ]);
  // What it read is in the trail, not only what it found.
  const started = automatic[0];
  assert.match(started.rationale, /84 scheduled sessions/);
  assert.match(started.rationale, /2026-12-07 to 2026-12-20/);
  assert.match(started.rationale, /Inventory snapshot 2026-12-07T02:30:00Z/);
  assert.deepEqual(run.auditEventIds, automatic.map((e) => e.eventId));
});

test('low confidence: the automatic run escalates, names the stale data, and prepares nothing', () => {
  store.reset(staleScenario());
  resetAutomation();

  const run = runAutomaticCheck('schedule');

  assert.equal(run.outcome, 'escalated');
  assert.equal(run.proposal, null);
  assert.equal(store.proposals.length, 0);
  assert.ok(run.escalation);
  assert.ok(run.escalation!.dataIssues.length > 0);
  assert.match(run.escalation!.dataIssues.join(' '), /Inventory snapshot is \d+h old/);
  assert.match(run.escalation!.dataIssues.join(' '), /2026-11-25T05:30:00Z/);
  assert.match(run.escalation!.details, /Inventory snapshot is \d+h old/);
  assert.equal(store.escalations.length, 1);
  assert.ok(store.audit.some((e) => e.action === 'escalated_to_human' && e.automatic === true));
});

test('the automatic run never produces an approved order, even when run repeatedly', () => {
  store.reset(delayScenario());
  resetAutomation();

  const first = runAutomaticCheck('schedule');
  const second = runAutomaticCheck('schedule');

  assert.equal(first.outcome, 'proposal_prepared');
  assert.equal(second.outcome, 'proposal_prepared');
  assert.deepEqual(second.actions.map((a) => a.proposalId), first.actions.map((a) => a.proposalId));

  assert.equal(store.proposals.length, 4);
  assert.ok(store.proposals.every((p) => p.status !== 'approved'));
  assert.equal(store.audit.some((e) => e.action === 'proposal_approved'), false);
  assert.equal(store.supplierNotifications.length, 0, 'nothing was ordered');
  assert.equal(store.outbox.filter((e) => e.status === 'sent').length, 0, 'no email left the machine');
});

test('an automatically prepared proposal still needs a human: clerk denied, pharmacist approves', () => {
  store.reset(delayScenario());
  resetAutomation();

  const run = runAutomaticCheck('schedule');
  const proposalId = run.actions.find((a) => a.kind === 'purchase')!.proposalId!;

  const denied = store.approve({ userId: 'clerk01', role: 'inventory_clerk' }, proposalId);
  assert.equal(denied.ok, false);
  assert.equal(store.proposals[0].status, 'pending_approval');

  const allowed = store.approve({ userId: 'pharm01', role: 'pharmacist' }, proposalId);
  assert.equal(allowed.ok, true);
  assert.equal(store.proposals.find((p) => p.proposalId === proposalId)!.status, 'approved');
  assert.ok(store.audit.some((e) => e.action === 'proposal_approved' && e.automatic !== true));
});

test('a run that finds nothing is recorded too', () => {
  // Covered at both branches and no planned order to cut: nothing to propose.
  const covered = buildDataset();
  covered.batches.find((b) => b.batchId === 'BC-4')!.remaining = 40;
  covered.orders = covered.orders.filter((o) => o.status !== 'planned');
  store.reset(covered);
  resetAutomation();

  const run = runAutomaticCheck('schedule');

  assert.equal(run.outcome, 'no_risk');
  assert.equal(run.found.totalAtRisk, 0);
  assert.equal(run.proposal, null);
  assert.equal(run.actions.length, 0);
  assert.equal(store.proposals.length, 0);
  assert.ok(store.audit.some((e) => e.action === 'automation_no_action' && e.automatic === true));
  assert.equal(automationState().lastRun!.runId, run.runId);
  assert.equal(automationState().recentRuns.length, 1);
});

test('the automatic path makes no model call: it does not touch the agent or the Gemini client', () => {
  const source = readFileSync(join(process.cwd(), 'src/automation.ts'), 'utf8');
  assert.equal(/from '\.\/agent'/.test(source), false);
  assert.equal(/@google\/genai/.test(source), false);
  assert.equal(/GEMINI/.test(source), false);
  assert.equal(/approve\(/.test(source), false, 'the automation module must not call the approval path');
});

test('schedule defaults to daily at 07:00 and can be shortened by an environment variable', () => {
  delete process.env.SESSIO_AUTOMATION;
  delete process.env.SESSIO_AUTOMATION_INTERVAL_MINUTES;
  delete process.env.SESSIO_AUTOMATION_AT;

  const daily = startScheduler();
  assert.equal(daily.mode, 'daily');
  assert.equal(daily.at, '07:00');
  assert.ok(daily.nextRunAt);
  assert.ok(new Date(daily.nextRunAt!).getTime() > Date.now(), 'next run must be in the future');
  assert.equal(automationState().schedule.mode, 'daily');
  stopScheduler();

  process.env.SESSIO_AUTOMATION_INTERVAL_MINUTES = '2';
  const interval = startScheduler();
  assert.equal(interval.mode, 'interval');
  assert.equal(interval.intervalMinutes, 2);
  stopScheduler();
  delete process.env.SESSIO_AUTOMATION_INTERVAL_MINUTES;

  process.env.SESSIO_AUTOMATION = 'off';
  const off = startScheduler();
  assert.equal(off.mode, 'off');
  stopScheduler();
  delete process.env.SESSIO_AUTOMATION;
});
