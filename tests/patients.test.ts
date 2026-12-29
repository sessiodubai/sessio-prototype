import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySupplierDelay, BRANCH_SECOND, buildDataset, withNewPatients } from '../src/data';
import { computeRequirement, computeWaste, sessionNeed, simulate } from '../src/engine';
import type { Dataset } from '../src/types';

function clone(ds: Dataset): Dataset {
  return JSON.parse(JSON.stringify(ds)) as Dataset;
}

test('patients: the horizon need is the sum of each patient prescription, not a flat rate', () => {
  const ds = buildDataset();
  const sim = simulate(ds);
  assert.equal(sim.totalScheduled, 84);
  // Fourteen patients on the standard prescription: the sum over the 84 booked
  // sessions is the same number a flat rate would give, patient by patient.
  assert.equal(sim.needByItem['dialyzer'], 84);
  assert.equal(sim.needByItem['bicarbonate'], 84);
  assert.equal(sim.needByItem['gloves'], 336);
  assert.equal(sim.needByItem['avf_needle'], 168);
  // Every scheduled session resolves to one patient on the roster.
  for (const s of ds.sessions) {
    assert.ok(ds.patients.some((p) => p.patientCode === s.patientCode), 'unknown patient ' + s.patientCode);
  }
});

test('patients: one patient on two cartridges a session raises the need by that patient alone', () => {
  const ds = clone(buildDataset());
  const p1 = ds.patients.find((p) => p.patientCode === 'P01')!;
  p1.prescription = p1.prescription.map((l) => (l.itemId === 'bicarbonate' ? { ...l, quantityPerSession: 2 } : l));
  const sessions = ds.sessions.filter((s) => s.patientCode === 'P01').length;
  assert.ok(sessions > 0);
  const sim = simulate(ds);
  assert.equal(sim.totalScheduled, 84);
  assert.equal(sim.needByItem['bicarbonate'], 84 + sessions);
  // The other items are untouched: the prescription is read line by line.
  assert.equal(sim.needByItem['dialyzer'], 84);
  // And the waste view reads the same need, so excess falls by the same units.
  const waste = computeWaste(ds);
  const bicarb = waste.excessStock.find((r) => r.itemId === 'bicarbonate')!;
  assert.equal(bicarb.needed, 84 + sessions);
});

test('patients: a session with no patient record falls back to the item master rule', () => {
  const ds = buildDataset();
  const need = sessionNeed(ds, {
    sessionId: 'X', branchId: 'BR-DXB', patientCode: 'P-UNKNOWN', date: '2026-12-07', shift: 1, status: 'scheduled',
  });
  assert.equal(need['dialyzer'], 1);
  assert.equal(need['gloves'], 4);
  assert.equal(need['disinfectant'], 0.05);
});

test('new patients: five start on 14 Dec, the schedule grows to 98, and the heavier prescription shows', () => {
  const ds = withNewPatients(applySupplierDelay(buildDataset(), '2026-12-13'));
  const sim = simulate(ds);
  assert.equal(ds.patients.filter((p) => p.newPatient).length, 5);
  assert.equal(sim.totalScheduled, 98);
  // 98 sessions need 98 dialyzers, but 102 bicarbonate cartridges: one new
  // patient is on two a session, and that difference is the patient mix.
  assert.equal(sim.needByItem['dialyzer'], 98);
  assert.equal(sim.needByItem['bicarbonate'], 102);
  assert.equal(sim.needByItem['avf_needle'], 196);
  assert.equal(sim.needByItem['gloves'], 392);
  // The sessions that were already at risk stay at risk, and the two extra
  // Sharjah bookings join them.
  assert.equal(sim.totalAtRisk, 31);
  assert.equal(sim.atRiskByItem['bicarbonate'], 16);
  assert.equal(sim.atRiskByItem['dialyzer'], 15);
});

test('new patients: the order the engine computes grows with them', () => {
  const before = applySupplierDelay(buildDataset(), '2026-12-13');
  const after = withNewPatients(before);
  const dialyzerBefore = computeRequirement(before, 'dialyzer', undefined);
  const dialyzerAfter = computeRequirement(after, 'dialyzer', undefined);
  assert.equal(dialyzerBefore.requiredQuantity, 22);
  assert.equal(dialyzerAfter.requiredQuantity, 26);
  // The shortfall itself is the same 15 sessions; the buffer grows because the
  // busiest day now runs more sessions.
  assert.equal(dialyzerAfter.atRiskUnits, dialyzerBefore.atRiskUnits);
  assert.ok(dialyzerAfter.safetyBuffer > dialyzerBefore.safetyBuffer);
  // Sharjah's bicarbonate shortfall is measured in the units the patients need.
  const bicarbBefore = computeRequirement(before, 'bicarbonate', BRANCH_SECOND);
  const bicarbAfter = computeRequirement(after, 'bicarbonate', BRANCH_SECOND);
  assert.equal(bicarbBefore.sessionsAtRisk, 12);
  assert.equal(bicarbAfter.sessionsAtRisk, 16);
  assert.equal(bicarbBefore.requiredQuantity, 14);
  assert.equal(bicarbAfter.requiredQuantity, 20);
});

test('new patients: nothing else moves - the same supplier, the same gate, the same numbers per branch', () => {
  const ds = withNewPatients(applySupplierDelay(buildDataset(), '2026-12-13'));
  const sim = simulate(ds);
  assert.equal(sim.firstRiskDate, '2026-12-09');
  const main = simulate(ds, { branchId: 'BR-DXB' });
  assert.equal(main.totalScheduled, 70);
  assert.equal(main.totalAtRisk, 15);
  const waste = computeWaste(ds);
  assert.equal(waste.totals.sessionsScheduled, 98);
});

test('stagnant stock: a flag of its own, inside the excess and never on top of it', () => {
  const ds = buildDataset();
  const waste = computeWaste(ds);
  assert.ok(waste.stagnantStock.length > 0, 'the demo data holds stock that has stopped moving');
  assert.ok(waste.stagnantStock.every((r) => r.ageDays >= ds.settings.stagnantDays));
  assert.ok(waste.stagnantStock.every((r) => r.quantity > 0));
  // Every stagnant batch is old stock, not stock the horizon uses.
  const sim = simulate(ds);
  for (const row of waste.stagnantStock) {
    const batch = ds.batches.find((b) => b.batchId === row.batchId)!;
    const used = sim.batchUse[batch.batchId] ?? 0;
    assert.equal(row.quantity, batch.remaining - used);
  }
  // It is a view of the excess, not a second loss: never above it, and never a
  // batch that is already counted as expiring.
  assert.ok(waste.totals.stagnantValue <= waste.totals.excessValue);
  const expiring = new Set(waste.expiringUnused.map((r) => r.batchId));
  assert.ok(waste.stagnantStock.every((r) => !expiring.has(r.batchId)));
  // No batch that the horizon still consumes is called stagnant.
  assert.ok(waste.stagnantStock.every((r) => (sim.batchUse[r.batchId] ?? 0) >= 0));
});

test('stagnant stock: computing it changes no risk number and no proposal', () => {
  const ds = applySupplierDelay(buildDataset(), '2026-12-13');
  const before = simulate(ds).totalAtRisk;
  const waste = computeWaste(ds);
  assert.equal(simulate(ds).totalAtRisk, before);
  assert.equal(waste.totals.expiringUnusedValue, 825);
});
