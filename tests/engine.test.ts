import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySupplierDelay, BRANCH_MAIN, buildDataset, makeDataStale } from '../src/data';
import { computeRequirement, simulate, supplierOptions } from '../src/engine';
import { store } from '../src/store';
import { executeTool } from '../src/tools';

test('baseline: 84 sessions across two branches, and the branch view finds 12 at risk that pooling hid', () => {
  const ds = buildDataset();
  const sim = simulate(ds);
  assert.equal(sim.totalScheduled, 84);
  // Sharjah holds 12 bicarbonate cartridges for 24 sessions: pooled stock hid it.
  assert.equal(sim.totalAtRisk, 12);
  assert.equal(sim.atRiskByItem['bicarbonate'], 12);
  assert.equal(sim.firstRiskDate, '2026-12-14');
  const main = simulate(ds, { branchId: BRANCH_MAIN });
  assert.equal(main.totalScheduled, 60);
  assert.equal(main.totalAtRisk, 0);
  const waste = sim.expiryWaste.filter((w) => w.itemId === 'bicarbonate');
  assert.equal(waste.reduce((s, w) => s + w.quantity, 0), 15);
  // No supplier sells bicarbonate: that is stated, but it no longer stops the run,
  // because a transfer or an alert is still possible.
  assert.equal(sim.confidence.level, 'medium');
  assert.ok(sim.confidence.reasons.some((r) => /bicarbonate/.test(r)));
});

test('disruption: the five-day delay puts 15 sessions at risk at Dubai from 9 Dec, 12 at Sharjah', () => {
  const ds = applySupplierDelay(buildDataset(), '2026-12-13');
  const sim = simulate(ds);
  assert.equal(sim.totalAtRisk, 27);
  assert.equal(sim.firstRiskDate, '2026-12-09');
  const byDate = new Map(sim.days.map((d) => [d.date, d.atRisk]));
  assert.equal(byDate.get('2026-12-09'), 5);
  assert.equal(byDate.get('2026-12-10'), 5);
  assert.equal(byDate.get('2026-12-12'), 5);
  assert.equal(byDate.get('2026-12-14'), 2);
  assert.equal(sim.atRiskByItem['dialyzer'], 15);
  assert.equal(sim.atRiskByItem['bicarbonate'], 12);
  // One branch's stock is not used for the other branch's sessions.
  assert.equal(simulate(ds, { branchId: BRANCH_MAIN }).atRiskByItem['bicarbonate'], undefined);
});

test('requirement is calculated by the engine, not guessed: 15 shortfall + 7 buffer = 22', () => {
  const req = computeRequirement(applySupplierDelay(buildDataset(), '2026-12-13'), 'dialyzer');
  assert.equal(req.sessionsAtRisk, 15);
  assert.equal(req.safetyBuffer, 7);
  assert.equal(req.requiredQuantity, 22);
  assert.equal(req.requiredBy, '2026-12-09');
  // The same requirement read at the branch that is short: 5 sessions a day, so a
  // 5-unit buffer rather than 7.
  const branchReq = computeRequirement(applySupplierDelay(buildDataset(), '2026-12-13'), 'dialyzer', BRANCH_MAIN);
  assert.equal(branchReq.sessionsAtRisk, 15);
  assert.equal(branchReq.safetyBuffer, 5);
  assert.equal(branchReq.requiredQuantity, 20);
});

test('supplier ranking puts feasibility first: only the fast supplier can meet 9 Dec', () => {
  const ds = applySupplierDelay(buildDataset(), '2026-12-13');
  const options = supplierOptions(ds, 'dialyzer', 22, '2026-12-09');
  assert.equal(options[0].supplierId, 'SUP-FAST');
  assert.equal(options[0].feasible, true);
  assert.equal(options[1].supplierId, 'SUP-SLOW');
  assert.equal(options[1].feasible, false);
});

test('proposal quantity is engine-derived and re-simulation proves the risk it covers is resolved', () => {
  store.reset(applySupplierDelay(buildDataset(), '2026-12-13'));
  const p = store.propose('dialyzer', 'SUP-FAST', 'agent', BRANCH_MAIN);
  assert.equal(p.quantity, 20);
  assert.equal(p.expectedDelivery, '2026-12-09');
  assert.equal(p.verification.atRiskBefore, 15);
  assert.equal(p.verification.atRiskAfter, 0);
  assert.equal(p.verification.resolved, true);
  // Center-wide the bicarbonate shortage at Sharjah is untouched by this purchase.
  const center = store.propose('dialyzer', 'SUP-FAST');
  assert.equal(center.quantity, 22);
  assert.equal(center.verification.atRiskBefore, 27);
  assert.equal(center.verification.atRiskAfter, 12);
});

test('duplicate proposals are suppressed by idempotency key', () => {
  store.reset(applySupplierDelay(buildDataset(), '2026-12-13'));
  store.propose('dialyzer', 'SUP-FAST');
  store.propose('dialyzer', 'SUP-FAST');
  assert.equal(store.proposals.length, 1);
});

test('unauthorised approval is blocked and logged; pharmacist approval succeeds', () => {
  store.reset(applySupplierDelay(buildDataset(), '2026-12-13'));
  const p = store.propose('dialyzer', 'SUP-FAST');
  const denied = store.approve({ userId: 'clerk01', role: 'inventory_clerk' }, p.proposalId);
  assert.equal(denied.ok, false);
  assert.ok(store.audit.some((e) => e.action === 'approval_denied' && e.actorId === 'clerk01'));
  const allowed = store.approve({ userId: 'pharm01', role: 'pharmacist' }, p.proposalId);
  assert.equal(allowed.ok, true);
  assert.ok(store.audit.some((e) => e.action === 'proposal_approved' && e.actorId === 'pharm01'));
});

test('a supervisor is refused: the pharmacist is the only approver', () => {
  store.reset(applySupplierDelay(buildDataset(), '2026-12-13'));
  const p = store.propose('dialyzer', 'SUP-FAST');
  const denied = store.approve({ userId: 'sup01', role: 'supervisor' }, p.proposalId);
  assert.equal(denied.ok, false);
  assert.ok(store.audit.some((e) => e.action === 'approval_denied' && e.actorId === 'sup01'));
});

test('the agent has no approval tool: approve_purchase_order is rejected and writes nothing', () => {
  store.reset(applySupplierDelay(buildDataset(), '2026-12-13'));
  const before = store.audit.length;
  assert.throws(() => executeTool('approve_purchase_order', { proposal_id: 'anything' }), /Unknown tool/);
  assert.equal(store.audit.length, before);
});

test('stale inventory forces low confidence and the agent refuses to propose', () => {
  store.reset(makeDataStale(applySupplierDelay(buildDataset(), '2026-12-13')));
  const sim = store.simulate();
  assert.equal(sim.confidence.level, 'low');
  const out = executeTool('propose_purchase_order', { item_id: 'dialyzer', supplier_id: 'SUP-FAST' }) as Record<string, unknown>;
  assert.equal(out.refused, true);
  assert.equal(store.proposals.length, 0);
});

test('what-if simulation never changes operational data', () => {
  store.reset(applySupplierDelay(buildDataset(), '2026-12-13'));
  const before = JSON.stringify(store.dataset);
  const out = executeTool('simulate_session_increase', { percent: 20 }) as Record<string, unknown>;
  assert.equal(out.simulation_only, true);
  assert.equal(JSON.stringify(store.dataset), before);
  assert.equal(store.proposals.length, 0);
});
