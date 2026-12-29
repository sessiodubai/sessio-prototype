/**
 * Runs one automatic check from the command line and prints what it read, what
 * it found, what it prepared and the audit events it wrote. Same code path the
 * in-process schedule uses, so this is the quickest way to see the autonomous
 * run without the UI. It makes no model call and needs no API key.
 *
 *   npm run check
 *   npm run check -- --scenario stale
 */
import { store } from './store';
import { applySupplierDelay, buildDataset, makeDataStale } from './data';
import { runAutomaticCheck } from './automation';
import { approvalUrl, whenIdle } from './mailer';

type Scenario = 'baseline' | 'delay' | 'stale';

function pickScenario(argv: string[]): Scenario {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = a.startsWith('--scenario=') ? a.slice('--scenario='.length) : (a === '--scenario' ? argv[i + 1] : '');
    if (value === 'baseline' || value === 'delay' || value === 'stale') return value;
  }
  return (process.env.SESSIO_SCENARIO as Scenario) || 'delay';
}

function buildScenario(scenario: Scenario) {
  if (scenario === 'delay') return applySupplierDelay(buildDataset(), '2026-12-13');
  if (scenario === 'stale') return makeDataStale(applySupplierDelay(buildDataset(), '2026-12-13'));
  return buildDataset();
}

const scenario = pickScenario(process.argv.slice(2));
store.reset(buildScenario(scenario), scenario);

const run = runAutomaticCheck('manual');

console.log('=== AUTOMATIC RUN (no prompt, no model) ===');
console.log('scenario        ', scenario);
console.log('run id          ', run.runId);
console.log('trigger         ', run.trigger);
console.log('read            ', run.read.sessionsInHorizon + ' scheduled sessions ' + run.read.horizon.start + ' -> ' + run.read.horizon.end +
  ' | ' + run.read.items + ' items from ' + run.read.batches + ' batches | ' + run.read.confirmedOrders + ' confirmed order(s)');
console.log('inventory as of ', run.read.lastInventoryUpdate + ' (' + run.read.dataAgeHours + 'h old)');
console.log('found           ', run.found.totalAtRisk + ' of ' + run.found.totalScheduled + ' sessions at risk' +
  (run.found.firstRiskDate ? ', first ' + run.found.firstRiskDate : '') +
  (run.found.limitingItem ? ', limiting item ' + run.found.limitingItem : ''));
console.log('confidence      ', run.found.confidence.level, '-', run.found.confidence.reasons.join(' '));
console.log('outcome         ', run.outcome);
if (run.proposal) {
  console.log('proposal        ', run.proposal.proposalId);
  console.log('  quantity      ', run.proposal.quantity + ' ' + run.proposal.itemId + ' from ' + run.proposal.supplierName);
  console.log('  delivery      ', run.proposal.expectedDelivery + ', required by ' + run.proposal.requiredBy);
  console.log('  re-simulation ', run.proposal.atRiskBefore + ' -> ' + run.proposal.atRiskAfter + ' sessions at risk');
  console.log('  status        ', run.proposal.status + ' (a human must approve; the automatic run cannot)');
}
if (run.escalation) {
  console.log('escalation      ', run.escalation.reason);
  for (const issue of run.escalation.dataIssues) console.log('  stale/missing ', issue);
}
if (run.error) console.log('error           ', run.error);
console.log('summary         ', run.summary);
if (run.email) {
  console.log('email           ', run.email.to + ' - ' + run.email.subject);
  console.log('  delivery      ', run.email.delivery === 'smtp'
    ? 'SMTP: ' + run.email.status + ' - ' + run.email.detail
    : 'outbox: SMTP is not configured, so the message was written and shown, not transmitted');
  console.log('  approval link ', approvalUrl());
  for (const line of run.email.body.split('\n')) console.log('  | ' + line);
} else {
  console.log('email            none (nothing was prepared for the pharmacist)');
}

console.log('\n=== AUDIT (automatic events only) ===');
for (const event of store.audit.filter((e) => e.automatic)) {
  console.log(event.eventId + '  ' + event.actorId + '  ' + event.action + '  ' + (event.previousStatus ?? '-') + ' -> ' + (event.newStatus ?? '-'));
  console.log('   ' + event.rationale);
}
console.log('\nAll data is synthetic. Nothing was approved or ordered.');

// A configured SMTP server answers asynchronously; wait for the real result.
void whenIdle().then(() => {
  if (run.email && run.email.delivery === 'smtp') {
    console.log('SMTP result: ' + run.email.status + ' - ' + run.email.detail);
  }
});
