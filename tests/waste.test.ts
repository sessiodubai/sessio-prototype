import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySupplierDelay, BRANCH_MAIN, buildDataset } from '../src/data';
import { buildReductionProposal, computeWaste, plannedOrderFor, simulate } from '../src/engine';
import { store } from '../src/store';

test('waste: need is consumption per session x the scheduled sessions', () => {
  const w = computeWaste(buildDataset());
  assert.equal(w.totals.sessionsScheduled, 84);
  const byItem = new Map(w.excessStock.map((r) => [r.itemId, r]));
  // 84 sessions, 4 pairs of gloves each
  assert.equal(byItem.get('gloves')!.needed, 336);
  assert.equal(byItem.get('gloves')!.onHand, 1900); // 1500 at Dubai + 400 at Sharjah
  assert.equal(byItem.get('gloves')!.excess, 1564);
  // 84 sessions, 2 needles each
  assert.equal(byItem.get('avf_needle')!.needed, 168);
  assert.equal(byItem.get('avf_needle')!.excess, 352);
});

test('waste: the 15 bicarbonate cartridges that expire on 11 Dec are valued in money', () => {
  const w = computeWaste(buildDataset());
  const bicarb = w.expiringUnused.filter((r) => r.itemId === 'bicarbonate');
  assert.equal(bicarb.length, 1);
  assert.equal(bicarb[0].batchId, 'BC-3');
  assert.equal(bicarb[0].quantity, 15);
  assert.equal(bicarb[0].expiry, '2026-12-11');
  assert.equal(bicarb[0].value, 825);
  assert.equal(w.totals.expiringUnusedValue, 825);
  assert.equal(w.currency, 'AED');
});

test('waste: a batch counted as expiring is not counted again as excess', () => {
  const w = computeWaste(buildDataset());
  const bicarb = w.excessStock.find((r) => r.itemId === 'bicarbonate')!;
  assert.equal(bicarb.onHand, 112); // 60 + 40 + 12, the 15 expiring cartridges left out
  assert.equal(bicarb.needed, 84);
  assert.equal(bicarb.excess, 28);
  assert.equal(bicarb.value, 28 * 55);
});

test('waste: an item that is short has no excess', () => {
  const w = computeWaste(applySupplierDelay(buildDataset(), '2026-12-13'));
  assert.equal(w.excessStock.some((r) => r.itemId === 'dialyzer'), false);
});

test('waste: computing the waste side changes no risk number', () => {
  const ds = applySupplierDelay(buildDataset(), '2026-12-13');
  const before = simulate(ds);
  computeWaste(ds);
  const after = simulate(ds);
  assert.equal(after.totalAtRisk, before.totalAtRisk);
  assert.equal(after.totalAtRisk, 27);
  assert.equal(after.firstRiskDate, '2026-12-09');
});

test('reduction: the bicarbonate order at Dubai is cut by exactly the waste plus the excess, and proven', () => {
  const ds = buildDataset();
  const planned = plannedOrderFor(ds, 'bicarbonate', BRANCH_MAIN)!;
  assert.equal(planned.orderId, 'PO-2002');
  assert.equal(planned.quantity, 60);
  const draft = buildReductionProposal(ds, 'bicarbonate', ds.now, 30, BRANCH_MAIN);
  assert.equal(draft.kind, 'reduction');
  // 40 above what Dubai's 60 sessions need + 15 expiring before use
  assert.equal(draft.proof!.excessUnits, 40);
  assert.equal(draft.proof!.expiringUnits, 15);
  assert.equal(draft.quantity, 55);
  assert.equal(draft.proof!.remainingQuantity, 5);
  assert.equal(draft.proof!.moneyFreed, 55 * 55);
  assert.equal(draft.proof!.resolved, true);
  assert.equal(draft.proof!.atRiskAfter, draft.proof!.atRiskBefore);
});

test('reduction: one unit past the proven cut puts a session at risk', () => {
  const ds = buildDataset();
  const baseline = simulate(ds, { horizonDays: 30, branchId: BRANCH_MAIN });
  const proven = simulate(ds, { horizonDays: 30, branchId: BRANCH_MAIN, stockReduction: [{ itemId: 'bicarbonate', quantity: 55 }] });
  const tooFar = simulate(ds, { horizonDays: 30, branchId: BRANCH_MAIN, stockReduction: [{ itemId: 'bicarbonate', quantity: 56 }] });
  assert.equal(proven.totalAtRisk, baseline.totalAtRisk);
  assert.ok(tooFar.totalAtRisk > baseline.totalAtRisk);
});

test('reduction: the cut is capped at the planned order and refused when there is nothing to cut', () => {
  const ds = buildDataset();
  const bloodline = buildReductionProposal(ds, 'bloodline', ds.now);
  // 156 excess (240 on hand across both branches, 84 sessions need 84) but only 60 planned
  assert.equal(bloodline.proof!.excessUnits, 156);
  assert.equal(bloodline.quantity, 60);
  assert.equal(bloodline.proof!.remainingQuantity, 0);
  assert.throws(() => buildReductionProposal(ds, 'dialyzer', ds.now));
});

test('reduction: the pharmacist gate is the same one, and a clerk is still refused', () => {
  store.reset(buildDataset());
  const draft = buildReductionProposal(store.dataset, 'bicarbonate', store.now());
  const proposal = { ...draft, status: 'pending_approval' as const };
  store.proposals.push(proposal);
  const denied = store.approve({ userId: 'clerk01', role: 'inventory_clerk' }, proposal.proposalId);
  assert.equal(denied.ok, false);
  assert.match(denied.message, /Denied: role inventory_clerk cannot approve proposals/);
  const approved = store.approve({ userId: 'pharm01', role: 'pharmacist' }, proposal.proposalId);
  assert.equal(approved.ok, true);
  const actions = store.audit.map((a) => a.action);
  assert.ok(actions.includes('approval_denied'));
  assert.ok(actions.includes('proposal_approved'));
});
