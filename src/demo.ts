import { store } from './store';
import { applySupplierDelay, buildDataset, makeDataStale } from './data';
import { computeRequirement, computeWaste, simulate, supplierOptions } from './engine';
import { executeTool } from './tools';

function line() { console.log('-'.repeat(72)); }
function header(t: string) { console.log('\n' + t); line(); }

// 1. BASELINE
store.reset(buildDataset());
let sim = store.simulate();
header('1. BASELINE (confirmed dialyzer order arrives 8 Dec)');
console.log('window            ', sim.horizonStart, '->', sim.horizonEnd);
console.log('scheduled sessions', sim.totalScheduled);
console.log('sessions at risk  ', sim.totalAtRisk);
console.log('confidence        ', sim.confidence.level);
const waste = sim.expiryWaste.filter((w) => w.quantity > 0);
console.log('expiry waste      ', waste.map((w) => w.itemId + ' ' + w.quantity + ' exp ' + w.expiry).join('; ') || 'none');
console.log('near expiry       ', sim.nearExpiry.map((w) => w.itemId + ' ' + w.quantity + ' exp ' + w.expiry).join('; ') || 'none');
const wasteMoney = computeWaste(store.dataset);
console.log('stock on hand     ', wasteMoney.totals.stockOnHandValue, wasteMoney.currency, '(reference prices)');
console.log('expiring unused   ', wasteMoney.totals.expiringUnusedValue, wasteMoney.currency, '=', wasteMoney.totals.expiringUnusedUnits, 'units');
console.log('excess stock      ', wasteMoney.totals.excessValue, wasteMoney.currency, '=', wasteMoney.totals.excessUnits, 'units above the ' + wasteMoney.totals.sessionsScheduled + ' scheduled sessions');

// 2. DISRUPTION
store.reset(applySupplierDelay(buildDataset(), '2026-12-13'));
sim = store.simulate();
header('2. DISRUPTION (same order slips 5 days, to 13 Dec)');
console.log('sessions at risk  ', sim.totalAtRisk, '| first risk', sim.firstRiskDate, '| by item', JSON.stringify(sim.atRiskByItem));
for (const d of sim.days) {
  if (d.atRisk > 0 || d.date === '2026-12-09') {
    console.log('  ' + d.date + '  scheduled ' + d.scheduled + '  at risk ' + d.atRisk + (d.limitingItem ? '  limiting ' + d.limitingItem : ''));
  }
}

// 3. REQUIREMENT AND SUPPLIERS
const req = computeRequirement(store.dataset, 'dialyzer');
header('3. ENGINE REQUIREMENT AND SUPPLIER RANKING');
console.log('sessions at risk before next confirmed delivery:', req.sessionsAtRisk);
console.log('safety buffer (1 day x 7 sessions)             :', req.safetyBuffer);
console.log('engine-required quantity                       :', req.requiredQuantity);
console.log('required by                                    :', req.requiredBy);
for (const o of supplierOptions(store.dataset, 'dialyzer', req.requiredQuantity, req.requiredBy ?? store.now().slice(0, 10))) {
  console.log('  #' + o.rank + ' ' + o.supplierId.padEnd(9) + ' feasible=' + String(o.feasible).padEnd(5) +
    ' earliest=' + o.earliestDelivery + ' price=' + o.unitPrice + ' ' + o.currency);
}

// 4. PROPOSAL + VERIFICATION
header('4. PROPOSAL (engine calculates quantity, then re-simulates)');
const proposal = store.propose('dialyzer', 'SUP-FAST');
console.log('proposal          ', proposal.proposalId);
console.log('quantity          ', proposal.quantity, 'from', proposal.supplier.name);
console.log('expected delivery ', proposal.expectedDelivery);
console.log('at risk before    ', proposal.verification.atRiskBefore);
console.log('at risk after     ', proposal.verification.atRiskAfter);
console.log('resolved          ', proposal.verification.resolved);
console.log('reason            ', proposal.reason);
const duplicate = store.propose('dialyzer', 'SUP-FAST');
console.log('duplicate attempt ', duplicate.proposalId, '(same proposal id, no second proposal created:', store.proposals.length === 1, ')');

// 5. HUMAN APPROVAL
header('5. HUMAN APPROVAL (role enforced server-side, agent has no approve tool)');
console.log('clerk     :', store.approve({ userId: 'clerk01', role: 'inventory_clerk' }, proposal.proposalId).message);
console.log('pharmacist:', store.approve({ userId: 'pharm01', role: 'pharmacist' }, proposal.proposalId).message);
try {
  executeTool('approve_purchase_order', { proposal_id: proposal.proposalId });
} catch (e) {
  console.log('model tries to approve:', (e as Error).message);
}

const auditAfterApproval = store.audit.slice();

// 6. SAFE ABSTENTION
header('6. LOW CONFIDENCE -> ABSTAIN (stale inventory feed)');
store.reset(makeDataStale(applySupplierDelay(buildDataset(), '2026-12-13')));
sim = store.simulate();
console.log('confidence        ', sim.confidence.level, '|', sim.confidence.reasons.join(' '));
const refused = executeTool('propose_purchase_order', { item_id: 'dialyzer', supplier_id: 'SUP-FAST' }) as Record<string, unknown>;
console.log('proposal refused  ', refused.refused === true, '|', refused.reason);
const esc = executeTool('escalate_to_human', { reason: 'Inventory data is stale; cannot produce a verified procurement recommendation.', details: 'Last inventory update 2026-11-25.' }) as Record<string, unknown>;
console.log('escalation        ', JSON.stringify(esc));

// 7. AUDIT TRAIL
header('7. AUDIT TRAIL');
console.log('-- procurement run --');
for (const e of auditAfterApproval) {
  console.log(e.eventId + '  ' + e.actorId.padEnd(9) + e.actorRole.padEnd(18) + e.action.padEnd(32) + e.previousStatus + ' -> ' + e.newStatus);
}
console.log('-- abstention run --');
for (const e of store.audit) {
  console.log(e.eventId + '  ' + e.actorId.padEnd(9) + e.actorRole.padEnd(18) + e.action.padEnd(32) + e.previousStatus + ' -> ' + e.newStatus);
}
console.log('\nAll data is synthetic. No supplier was contacted and no purchase was made.');
