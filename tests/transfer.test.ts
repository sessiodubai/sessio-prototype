import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySupplierDelay, BRANCH_MAIN, BRANCH_SECOND, buildDataset } from '../src/data';
import { buildTransferProposal, computeRequirement, simulate } from '../src/engine';
import { buildBranchPlan } from '../src/plan';
import { store } from '../src/store';
import { resetAutomation, runAutomaticCheck } from '../src/automation';

const delayScenario = () => applySupplierDelay(buildDataset(), '2026-12-13');

test('transfer: stock another branch holds above its own need moves instead of being bought', () => {
  const ds = delayScenario();
  const plan = buildBranchPlan(ds, BRANCH_MAIN, ds.now);

  assert.equal(plan.actions[0].kind, 'transfer');
  assert.equal(plan.actions[0].itemId, 'dialyzer');
  assert.equal(plan.actions[0].quantity, 6);
  assert.equal(plan.actions[0].money, 6 * 320);

  const proof = plan.actions[0].transfer!.transferProof;
  assert.equal(proof.fromBranchId, BRANCH_SECOND);
  assert.equal(proof.toBranchId, BRANCH_MAIN);
  assert.equal(proof.arrivalDate, '2026-12-08');
  assert.equal(proof.lastUsedDate, '2026-12-09');
  // Sharjah holds 30 dialyzers for 24 sessions: 6 is the surplus, no more.
  assert.equal(proof.donorSurplus, 6);
  // The recipient improves and the donor is untouched.
  assert.equal(proof.atRiskBefore, 15);
  assert.equal(proof.atRiskAfter, 9);
  assert.equal(proof.donorAtRiskBefore, proof.donorAtRiskAfter);

  // The purchase covers only what the transfer could not.
  const purchase = plan.actions[1];
  assert.equal(purchase.kind, 'purchase');
  assert.equal(purchase.quantity, 14);
  assert.equal(purchase.purchase!.atRiskBefore, 9);
  assert.equal(purchase.purchase!.atRiskAfter, 0);
  assert.equal(plan.atRiskAfter, 0);
});

test('transfer: refused when the donor has no surplus, so the plan buys instead', () => {
  const ds = delayScenario();
  // Sharjah keeps only what its own 24 sessions need.
  ds.batches.find((b) => b.batchId === 'D-2')!.remaining = 24;
  assert.throws(() => buildTransferProposal(ds, 'dialyzer', BRANCH_SECOND, BRANCH_MAIN, ds.now),
    /holds no Dialyzer above what its own sessions need/);

  const plan = buildBranchPlan(ds, BRANCH_MAIN, ds.now);
  assert.equal(plan.actions.some((a) => a.kind === 'transfer'), false);
  assert.equal(plan.actions[0].kind, 'purchase');
  assert.equal(plan.actions[0].quantity, 20);
  assert.equal(plan.atRiskAfter, 0);
  // The refusal is on the record with its reason, not hidden.
  assert.ok(plan.considered.some((c) => c.kind === 'transfer' && /no Dialyzer above/.test(c.reason)));
});

test('transfer: a short-dated batch only travels for the days the recipient can use it', () => {
  const ds = delayScenario();
  // Dubai's bicarbonate expires on the 10th; Sharjah runs two sessions a day.
  for (const batch of ds.batches.filter((b) => b.itemId === 'bicarbonate' && b.branchId === BRANCH_MAIN)) {
    batch.expiry = '2026-12-10';
  }
  const draft = buildTransferProposal(ds, 'bicarbonate', BRANCH_MAIN, BRANCH_SECOND, ds.now);
  const short = draft.transferProof.batches.find((b) => b.expiry === '2026-12-10');
  assert.ok(short, 'the short-dated batch is drawn first');
  // Arrives on the 8th: the 8th, 9th and 10th are three days x 2 sessions = 6 units,
  // and no more can come from a batch that dies on the 10th.
  assert.equal(short!.quantity, 6);
});

test('transfer: the near-expiry batch travels only for the days the recipient really uses it', () => {
  const ds = delayScenario();
  // A short-dated batch at Dubai that Sharjah can consume before it expires.
  const short = ds.batches.find((b) => b.batchId === 'BC-1')!;
  short.expiry = '2026-12-09';
  const draft = buildTransferProposal(ds, 'bicarbonate', BRANCH_MAIN, BRANCH_SECOND, ds.now);
  const drawn = draft.transferProof.batches.find((b) => b.batchId === 'BC-1');
  assert.ok(drawn, 'the short-dated batch should be drawn first');
  // Arrives on the 8th; Sharjah runs 2 sessions a day, so 4 of its units can be used
  // on the 8th and 9th, and no more.
  assert.ok(drawn!.quantity <= 4, 'only what is consumed before expiry: ' + drawn!.quantity);
  assert.ok(draft.transferProof.lastUsedDate <= '2026-12-20');
});

test('alert: when no branch has stock and no supplier can deliver, the run raises an alert, not a proposal', () => {
  const ds = delayScenario();
  // Dubai holds exactly what its own sessions need, Sharjah holds none, and no
  // supplier sells bicarbonate: nothing to transfer and nothing to buy.
  const bicarb = (id: string) => ds.batches.find((b) => b.batchId === id)!;
  bicarb('BC-1').remaining = 60;
  bicarb('BC-2').remaining = 0;
  bicarb('BC-3').remaining = 0;
  bicarb('BC-4').remaining = 0;
  store.reset(ds);
  resetAutomation();

  const run = runAutomaticCheck('schedule');
  const alert = run.actions.find((a) => a.kind === 'alert');
  assert.ok(alert, 'the plan should carry an alert for the bicarbonate');
  assert.equal(alert!.proposalId, null);
  assert.match(alert!.headline, /Alert a person/);
  assert.ok(store.escalations.some((e) => /bicarbonate/i.test(e.reason + ' ' + e.details)));
  // The dialyzer side still gets its transfer and purchase.
  assert.ok(run.actions.some((a) => a.kind === 'transfer' && a.itemId === 'dialyzer'));
  assert.equal(store.proposals.some((p) => p.itemId === 'bicarbonate'), false);
});

test('transfer: approving one records a simulated movement and still changes no stock', () => {
  store.reset(delayScenario());
  resetAutomation();
  const run = runAutomaticCheck('schedule');
  const transfer = run.actions.find((a) => a.kind === 'transfer')!;
  const before = JSON.stringify(store.dataset);

  const denied = store.approve({ userId: 'clerk01', role: 'inventory_clerk' }, transfer.proposalId!);
  assert.equal(denied.ok, false);

  const approved = store.approve({ userId: 'pharm01', role: 'pharmacist' }, transfer.proposalId!);
  assert.equal(approved.ok, true);
  assert.match(approved.message, /Transfer recorded between branches/);
  assert.ok(store.audit.some((e) => e.action === 'supplier_notification_simulated' &&
    /Simulated transfer only/.test(e.rationale)));
  assert.equal(JSON.stringify(store.dataset), before, 'the dataset is untouched: nothing moved in reality');
  assert.equal(simulate(store.dataset).totalAtRisk, 27, 'the projection is unchanged until the data is');
});

const MAIL_VARS = ['SESSIO_SMTP_HOST', 'SESSIO_SMTP_PORT', 'SESSIO_SMTP_SECURE', 'SESSIO_SMTP_USER',
  'SESSIO_SMTP_PASS', 'SESSIO_SMTP_FROM', 'SESSIO_SMTP_FROM_NAME', 'SESSIO_SMTP_TIMEOUT_MS',
  'SESSIO_PHARMACIST_EMAIL', 'SESSIO_PHARMACIST_NAME', 'SESSIO_BASE_URL'];

test('branch email: nothing goes to the other branch before the approval', () => {
  for (const key of MAIL_VARS) delete process.env[key];
  store.reset(delayScenario());
  resetAutomation();
  const run = runAutomaticCheck('schedule');
  const transfer = run.actions.find((a) => a.kind === 'transfer')!;

  // The morning brief exists; the branch note does not.
  assert.equal(store.outbox.filter((e) => e.kind === 'branch').length, 0);
  assert.equal(store.outbox.length, 1, 'only the morning brief so far');
  assert.ok(store.audit.some((e) => e.action === 'transfer_proposed' && e.targetId === transfer.proposalId));
  assert.equal(store.audit.some((e) => e.action === 'branch_email_prepared'), false);
});

test('branch email: approving a transfer emails the receiving branch, with the batch and the dates', () => {
  for (const key of MAIL_VARS) delete process.env[key];
  store.reset(delayScenario());
  resetAutomation();
  const run = runAutomaticCheck('schedule');
  const transfer = run.actions.find((a) => a.kind === 'transfer')!;
  const proof = store.proposals.find((p) => p.proposalId === transfer.proposalId)!.transferProof!;

  const approved = store.approve({ userId: 'pharm01', role: 'pharmacist' }, transfer.proposalId!);
  assert.equal(approved.ok, true);

  const notes = store.outbox.filter((e) => e.kind === 'branch');
  assert.equal(notes.length, 1, 'exactly one note, and only after the approval');
  const note = notes[0];
  // The branch that receives the stock, not the one that sent it.
  assert.equal(note.to, 'pharmacist.dubai@sessio.demo');
  assert.equal(note.toName, 'Pharmacist, Dubai');
  assert.equal(note.proposalId, transfer.proposalId);
  assert.match(note.subject, /6 Dialyzers on the way to Dubai/);
  assert.match(note.subject, /do you need them/);
  // Everything she asked the email to carry.
  assert.match(note.body, /Item: Dialyzer \(unit\)/);
  assert.match(note.body, /Quantity: 6/);
  assert.match(note.body, new RegExp('Batch: ' + proof.batches[0].batchId + ', expires ' + proof.batches[0].expiry));
  assert.match(note.body, /arrives Dubai on 08\/12/);
  assert.match(note.body, new RegExp('Proposal: ' + transfer.proposalId + ', approved by pharm01 \\(pharmacist\\)'));
  assert.match(note.body, /Reply to this email to confirm you need them/);
  // It is honest about what it is and what it is not.
  assert.match(note.body, /it follows an approval that a pharmacist already gave/);
  assert.match(note.body, /synthetic, for the demo/);
  assert.equal(note.status, 'outbox', 'SMTP is not configured, so nothing claims to be sent');
  assert.match(note.detail, /Nothing was transmitted|recorded in the app outbox/);

  // Audited, and after the approval in the record, never before it.
  const actions = store.audit.map((e) => e.action);
  const approvalAt = actions.indexOf('proposal_approved');
  const noteAt = actions.indexOf('branch_email_prepared');
  assert.ok(approvalAt >= 0 && noteAt > approvalAt, 'the approval comes first in the audit');
  const event = store.audit[noteAt];
  assert.equal(event.targetId, transfer.proposalId);
  assert.match(event.rationale, /pharmacist\.dubai@sessio\.demo at Dubai/);
  assert.equal(event.automatic, true);
  assert.equal(event.trigger, 'transfer_approved');
  assert.equal(JSON.stringify(store.dataset), JSON.stringify(delayScenario()), 'nothing moved in reality');
});

test('branch email: a refused approval, and a purchase approval, send nothing to the other branch', () => {
  for (const key of MAIL_VARS) delete process.env[key];
  store.reset(delayScenario());
  resetAutomation();
  const run = runAutomaticCheck('schedule');
  const transfer = run.actions.find((a) => a.kind === 'transfer')!;
  const purchase = run.actions.find((a) => a.kind === 'purchase')!;

  const denied = store.approve({ userId: 'clerk01', role: 'inventory_clerk' }, transfer.proposalId!);
  assert.equal(denied.ok, false);
  assert.equal(store.outbox.filter((e) => e.kind === 'branch').length, 0, 'a refused approval sends nothing');

  const bought = store.approve({ userId: 'pharm01', role: 'pharmacist' }, purchase.proposalId!);
  assert.equal(bought.ok, true);
  assert.equal(store.outbox.filter((e) => e.kind === 'branch').length, 0, 'a purchase is not a branch transfer');
});

test('dashboard purchase panel: computed for one branch with the transfer in flight, never pooled', () => {
  const ds = delayScenario();
  // What the old panel showed: a requirement pooled across both branches.
  const pooled = computeRequirement(ds, 'dialyzer');
  assert.equal(pooled.sessionsAtRisk, 15);
  assert.equal(pooled.requiredQuantity, 22, 'the pooled number the branch build exists to replace');

  // What the panel must show: Dubai, after the 6 dialyzers it is sent arrive.
  const plan = buildBranchPlan(ds, BRANCH_MAIN, ds.now);
  const transfer = plan.actions.find((a) => a.kind === 'transfer' && a.transfer)!;
  const purchase = plan.actions.find((a) => a.kind === 'purchase')!;
  const inFlight = [{
    itemId: transfer.itemId, quantity: transfer.quantity,
    date: transfer.transfer!.transferProof.arrivalDate, label: 'TRANSFER',
  }];
  const branch = computeRequirement(ds, 'dialyzer', BRANCH_MAIN, { extraDeliveries: inFlight });
  assert.equal(branch.sessionsAtRisk, 9, 'at risk after the transfer');
  assert.equal(branch.safetyBuffer, 5);
  assert.equal(branch.requiredQuantity, 14);
  assert.equal(branch.requiredQuantity, purchase.quantity, 'the panel and the plan agree on the quantity');
  assert.equal(branch.requiredBy, purchase.purchase!.requiredBy, 'and on the deadline');
});
