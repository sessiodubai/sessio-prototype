import { loadEnv } from './env';
loadEnv();
import { store } from './store';
import { applySupplierDelay, buildDataset } from './data';
import { computeRequirement, simulate, supplierOptions } from './engine';
import { recentRuns, verifyPersistence } from './persistence';

/**
 * One-command proof that the audit trail and proposals are persisted:
 * write a full approval cycle, then read it back from Firestore.
 */
async function main() {
  const check = await verifyPersistence();
  console.log('persistence :', check.mode);
  console.log('detail      :', check.detail);
  if (!check.ok) {
    console.log('\nFAIL: Firestore is not reachable, so nothing was written.');
    process.exit(1);
  }

  const ds = applySupplierDelay(buildDataset(), '2026-12-13');
  store.reset(ds, 'delay');
  const sim = simulate(ds);
  const itemId = Object.keys(sim.atRiskByItem)[0] ?? ds.items[0].itemId;
  const requirement = computeRequirement(ds, itemId);
  const options = supplierOptions(ds, itemId, requirement.requiredQuantity, requirement.requiredBy ?? '9999-12-31');
  const chosen = options.find((o) => o.feasible) ?? options[0];

  const proposal = store.propose(itemId, chosen.supplierId);
  const denied = store.approve({ userId: 'clerk01', role: 'inventory_clerk' }, proposal.proposalId);
  const approved = store.approve({ userId: 'pharm01', role: 'pharmacist' }, proposal.proposalId);

  console.log('runId       :', store.runId);
  console.log('proposal    :', proposal.proposalId, proposal.quantity, 'units,', proposal.atRiskBefore, '->', proposal.atRiskAfter);
  console.log('clerk       :', denied.message);
  console.log('pharmacist  :', approved.message);

  await new Promise((r) => setTimeout(r, 2500));

  const runs = await recentRuns(1);
  const run = runs[0];
  if (!run || run.runId !== store.runId) {
    console.log('\nFAIL: the run could not be read back from Firestore.');
    process.exit(1);
  }

  console.log('\nRead back from Firestore (' + run.runId + '):');
  for (const a of run.audit) {
    console.log('  ' + a.eventId + '  ' + a.actorRole.padEnd(15) + a.action.padEnd(30) + (a.previousStatus ?? '-') + ' -> ' + (a.newStatus ?? '-'));
  }
  console.log('  proposals: ' + run.proposals.length);

  if (run.audit.length >= 4) {
    console.log('\nPASS: the audit trail is stored in Firestore and survives a restart.');
    process.exit(0);
  }
  console.log('\nFAIL: expected at least 4 audit rows, found ' + run.audit.length + '.');
  process.exit(1);
}

main().catch((e) => {
  console.error('ERROR:', (e as Error).message);
  process.exit(1);
});
