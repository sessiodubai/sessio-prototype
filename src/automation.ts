/**
 * Autonomous morning run.
 *
 * The agent in src/agent.ts only works when a person opens the app and asks a
 * question. This module is the part that runs on its own: a timer inside the
 * app process that reads the session schedule and the stock, computes the
 * at-risk sessions with the deterministic engine, and prepares a purchase
 * proposal through the same proposal path a manual run uses.
 *
 * Two rules are structural, not conventional:
 *   1. It makes no model call. Everything here is the deterministic engine, so
 *      the automatic run works with no API key and produces the same answer
 *      every time for the same data.
 *   2. It never approves anything. This module does not import the approval
 *      path and there is no approval call in it. A proposal it prepares sits as
 *      `pending_approval` until a pharmacist approves it in the
 *      UI, exactly like a manually prepared one.
 */
import { AUTOMATION_ACTOR, store } from './store';
import { computeRequirement, computeWaste, simulate, supplierOptions } from './engine';
import { prepareMorningBrief, briefAlreadySent, briefKeyFor, approvalUrl } from './mailer';
import type { BriefAction, BriefWaste } from './mailer';
import { buildPlan } from './plan';
import { buildSnapshot } from './snapshot';
import type { ProposalDraft } from './engine';
import type { ConfidenceResult, Dataset, EmailMessage, Proposal, ProposalOrigin, SimulationResult } from './types';

export type AutomationTrigger = 'schedule' | 'manual' | 'startup' | 'reset';
export type AutomationOutcome = 'proposal_prepared' | 'escalated' | 'no_risk' | 'error';

export { AUTOMATION_ACTOR };
const MAX_RUNS = 50;

export interface AutomationRead {
  syntheticNow: string;
  horizon: { start: string; end: string };
  sessionsScheduled: number;
  sessionsInHorizon: number;
  items: number;
  batches: number;
  confirmedOrders: number;
  lastInventoryUpdate: string;
  dataAgeHours: number;
}

export interface AutomationBranchView {
  branchId: string;
  branchName: string;
  /** The item name behind limitingItem, for the dashboard. */
  limitingItemName?: string | null;
  sessionsScheduled: number;
  atRisk: number;
  firstRiskDate: string | null;
  atRiskByItem: Record<string, number>;
}

export interface AutomationActionView {
  kind: 'transfer' | 'purchase' | 'cut' | 'alert';
  branchId: string;
  branchName: string;
  itemId: string;
  itemName: string;
  quantity: number;
  money: number;
  currency: string;
  headline: string;
  reason: string;
  proposalId: string | null;
  status: string;
}

export interface AutomationFound {
  /** Per-branch picture, so a shortage at one site is never hidden by stock at another. */
  branches: AutomationBranchView[];
  totalScheduled: number;
  totalAtRisk: number;
  firstRiskDate: string | null;
  atRiskByItem: Record<string, number>;
  limitingItem: string | null;
  confidence: ConfidenceResult;
}

export interface AutomationProposalView {
  proposalId: string;
  itemId: string;
  supplierId: string;
  supplierName: string;
  quantity: number;
  requiredBy: string;
  expectedDelivery: string;
  atRiskBefore: number;
  atRiskAfter: number;
  resolved: boolean;
  status: Proposal['status'];
  /** False when an identical proposal was already open, so nothing new was created. */
  createdNow: boolean;
}

export interface AutomationEscalation {
  reason: string;
  details: string;
  /** The specific data that is stale, missing or contradictory, in plain words. */
  dataIssues: string[];
}

export interface AutomationReductionView {
  proposalId: string;
  itemId: string;
  itemName: string;
  quantity: number;
  remainingQuantity: number;
  moneyFreed: number;
  status: Proposal['status'];
  createdNow: boolean;
}

export interface AutomationRun {
  runId: string;
  trigger: AutomationTrigger;
  /** Real clock, so the UI can say when the check actually ran. */
  ranAt: string;
  /** The dataset's synthetic clock. */
  syntheticNow: string;
  storeRunId: string;
  durationMs: number;
  read: AutomationRead;
  found: AutomationFound;
  outcome: AutomationOutcome;
  /** The agent's plan for the center: transfers, purchases, cuts and alerts. */
  actions: AutomationActionView[];
  proposal: AutomationProposalView | null;
  /** The message the run sent the pharmacist about the proposal, when it sent one. */
  email: EmailMessage | null;
  /** The order cut the same run prepared from the waste side, when it prepared one. */
  reduction: AutomationReductionView | null;
  escalation: AutomationEscalation | null;
  summary: string;
  auditEventIds: string[];
  error: string | null;
}

export interface AutomationScheduleInfo {
  mode: 'off' | 'interval' | 'daily';
  detail: string;
  at: string | null;
  intervalMinutes: number | null;
  nextRunAt: string | null;
  timezone: string;
}

export interface PendingProposalView {
  fromBranchId?: string;
  toBranchId?: string;
  /** 'purchase' buys stock for a shortage; 'reduction' cuts a planned order; 'transfer' moves stock between branches. */
  kind?: 'purchase' | 'reduction' | 'transfer';
  reason?: string;
  moneyFreed?: number | null;
  proposalId: string;
  itemId: string;
  supplierId: string;
  supplierName: string;
  quantity: number;
  requiredBy: string;
  expectedDelivery: string;
  status: Proposal['status'];
  preparedBy: ProposalOrigin;
  createdAt: string;
  atRiskBefore: number;
  atRiskAfter: number;
}

export interface AutomationStateView {
  schedule: AutomationScheduleInfo;
  lastRun: AutomationRun | null;
  recentRuns: AutomationRun[];
  pendingProposals: PendingProposalView[];
  /** Messages to the pharmacist, oldest first. */
  outbox: EmailMessage[];
}

let runs: AutomationRun[] = [];
let seq = 0;
let timer: NodeJS.Timeout | null = null;
let schedule: AutomationScheduleInfo = {
  mode: 'off', detail: 'not started', at: null, intervalMinutes: null, nextRunAt: null,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function nextRunId(): string {
  seq++;
  // The demo runs on a simulated clock, so the id names the scenario day in the
  // center's zone, not the wall clock of whichever machine serves the request.
  const d = new Date(store.dataset?.now ?? Date.now());
  const parts: Record<string, string> = {};
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  for (const part of fmt.formatToParts(d)) parts[part.type] = part.value;
  return 'AUTO-' + parts.year + parts.month + parts.day +
    '-' + parts.hour + parts.minute + parts.second + '-' + pad(seq);
}

function hoursBetween(fromIso: string, toIso: string): number {
  return (new Date(toIso).getTime() - new Date(fromIso).getTime()) / 36e5;
}

/**
 * The data that makes the engine abstain, stated as data rather than as a
 * generic warning, so the escalation names the stale feed instead of saying
 * "low confidence".
 */
function dataIssues(ds: Dataset, sim: SimulationResult): string[] {
  const issues: string[] = [];
  const ageHours = hoursBetween(ds.lastInventoryUpdate, ds.now);
  if (ageHours > ds.settings.freshnessThresholdHours) {
    issues.push('Inventory snapshot is ' + Math.round(ageHours) + 'h old (last update ' +
      ds.lastInventoryUpdate + ', threshold ' + ds.settings.freshnessThresholdHours + 'h).');
  }
  const missingRules = ds.items.filter((i) => i.quantityPerSession <= 0);
  if (missingRules.length > 0) {
    issues.push('Missing consumption rule per session for: ' + missingRules.map((i) => i.itemId).join(', ') + '.');
  }
  const unverified = ds.suppliers.filter((s) => hoursBetween(s.lastVerified + 'T00:00:00Z', ds.now) > 24 * 30);
  if (unverified.length > 0) {
    issues.push('Supplier availability not verified in the last 30 days: ' +
      unverified.map((s) => s.supplierId + ' (last verified ' + s.lastVerified + ')').join(', ') + '.');
  }
  for (const itemId of Object.keys(sim.atRiskByItem)) {
    const requiredBy = sim.firstRiskDate ?? ds.now.slice(0, 10);
    if (supplierOptions(ds, itemId, 1, requiredBy).every((o) => !o.feasible)) {
      issues.push('No supplier can deliver ' + itemId + ' by ' + requiredBy + '.');
    }
  }
  return issues;
}

function limitingItemOf(atRiskByItem: Record<string, number>): string | null {
  const entries = Object.entries(atRiskByItem).sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
  return entries.length ? entries[0][0] : null;
}

function supplierName(supplierId: string): string {
  return store.dataset.suppliers.find((s) => s.supplierId === supplierId)?.name ?? supplierId;
}



/** The proof lines the brief carries for one action, from the draft the engine built. */
function plural(label: string, quantity: number): string {
  if (Math.abs(quantity) === 1) return label;
  return label.endsWith('s') ? label : label + 's';
}

function briefLinesFor(ds: Dataset, action: PlanActionLike): string[] {
  const item = ds.items.find((i) => i.itemId === action.itemId);
  const unit = item?.unit ?? 'unit';
  const name = item?.name ?? action.itemId;
  const branchName = ds.branches.find((b) => b.branchId === action.branchId)?.name ?? action.branchId;
  if (action.kind === 'transfer' && action.transfer) {
    const proof = action.transfer.transferProof;
    const fromName = ds.branches.find((b) => b.branchId === proof.fromBranchId)?.name ?? proof.fromBranchId;
    const toName = ds.branches.find((b) => b.branchId === proof.toBranchId)?.name ?? proof.toBranchId;
    const nearExpiry = proof.batches.filter((b) => b.expiry <= proof.lastUsedDate);
    return [
      proof.quantity + ' ' + plural(name, proof.quantity) + ' from ' + fromName + ', no money spent. Arrives ' +
        proof.arrivalDate + ', used at ' + toName + ' by ' + proof.lastUsedDate +
        (nearExpiry.length
          ? ', before batch ' + nearExpiry[0].batchId + ' expires on ' + nearExpiry[0].expiry
          : ', from batch ' + proof.batches[0].batchId + ' expiring ' + proof.batches[0].expiry) + '.',
      toName + ': ' + proof.atRiskBefore + ' -> ' + proof.atRiskAfter + ' sessions at risk. ' +
        fromName + ': ' + proof.donorAtRiskBefore + ' -> ' + proof.donorAtRiskAfter + '.',
    ];
  }
  if (action.kind === 'purchase' && action.purchase) {
    const draft = action.purchase;
    const supplier = draft.supplier;
    return [
      'From ' + supplier.name + ': ' + draft.quantity + ' ' + plural(name, draft.quantity) + ' at ' + supplier.unitPrice + ' ' +
        supplier.currency + ' a unit, ' + (supplier.unitPrice * draft.quantity).toLocaleString('en-US') + ' ' +
        supplier.currency + '. Delivery ' + draft.expectedDelivery + ', required by ' + draft.requiredBy + '.',
      branchName + ': sessions at risk ' + draft.atRiskBefore + ' -> ' + draft.atRiskAfter + '.',
    ];
  }
  if (action.kind === 'cut' && action.cut && action.cut.proof) {
    const draft = action.cut;
    const proof = draft.proof!;
    return [
      'Off planned order ' + draft.plannedOrderId + ', leaving ' + proof.remainingQuantity + ' on the order. Keeps ' +
        proof.moneyFreed.toLocaleString('en-US') + ' ' + ds.settings.currency + '.',
      'Re-checked over ' + proof.horizonDays + ' days with the cut applied: ' + proof.atRiskBefore + ' -> ' +
        proof.atRiskAfter + ' sessions at risk.',
    ];
  }
  return [action.reason];
}

/** The bits of a plan action this file reads. Kept structural so plan.ts owns the type. */
interface PlanActionLike {
  kind: 'transfer' | 'purchase' | 'cut' | 'alert';
  branchId: string;
  itemId: string;
  reason: string;
  transfer?: import('./engine').TransferDraft;
  purchase?: ProposalDraft;
  cut?: ProposalDraft;
}

/** The purchase half of the brief, with the item master's words and the last price. */
function purchaseBrief(proposal: AutomationProposalView) {
  const ds = store.dataset;
  const item = ds.items.find((i) => i.itemId === proposal.itemId);
  const price = ds.supplierItems.find((si) => si.supplierId === proposal.supplierId && si.itemId === proposal.itemId);
  return {
    proposalId: proposal.proposalId,
    itemName: item?.name ?? proposal.itemId,
    unit: item?.unit ?? 'unit',
    quantity: proposal.quantity,
    supplierName: proposal.supplierName,
    unitPrice: price ? price.unitPrice : null,
    currency: price ? price.currency : ds.settings.currency,
    expectedDelivery: proposal.expectedDelivery,
    requiredBy: proposal.requiredBy,
    atRiskBefore: proposal.atRiskBefore,
    atRiskAfter: proposal.atRiskAfter,
  };
}

/** The cut half of the brief: the planned order and the money the cut keeps. */
function cutBrief(reduction: AutomationReductionView) {
  const ds = store.dataset;
  const item = ds.items.find((i) => i.itemId === reduction.itemId);
  const stored = store.proposals.find((p) => p.proposalId === reduction.proposalId);
  const proof = stored?.proof;
  return {
    proposalId: reduction.proposalId,
    itemName: item?.name ?? reduction.itemName,
    unit: item?.unit ?? 'unit',
    quantity: reduction.quantity,
    plannedOrderId: stored?.plannedOrderId ?? '-',
    remainingQuantity: reduction.remainingQuantity,
    moneyFreed: reduction.moneyFreed,
    horizonDays: proof?.horizonDays ?? 0,
    atRiskBefore: proof?.atRiskBefore ?? 0,
    atRiskAfter: proof?.atRiskAfter ?? 0,
  };
}

/** The waste figures in money, with the largest line of each, for the brief. */
function wasteBrief(ds: Dataset): BriefWaste | null {
  try {
    const waste = computeWaste(ds);
    const topExp = waste.expiringUnused.slice().sort((a, b) => b.value - a.value)[0];
    const topExcess = waste.excessStock.slice().sort((a, b) => b.value - a.value)[0];
    return {
      currency: waste.currency,
      expiringUnusedValue: waste.totals.expiringUnusedValue,
      expiringUnusedUnits: waste.totals.expiringUnusedUnits,
      expiringCount: waste.expiringUnused.length,
      expiringTop: topExp
        ? { itemName: topExp.itemName, unit: topExp.unit, quantity: topExp.quantity,
            batchId: topExp.batchId, expiry: topExp.expiry }
        : null,
      excessValue: waste.totals.excessValue,
      excessUnits: waste.totals.excessUnits,
      excessCount: waste.excessStock.length,
      excessTop: topExcess
        ? { itemName: topExcess.itemName, unit: topExcess.unit, excess: topExcess.excess, value: topExcess.value }
        : null,
    };
  } catch {
    return null;
  }
}

/**
 * One automatic check. Reads the live dataset, computes risk with the engine,
 * and either prepares a proposal (risk present, confidence not low), escalates
 * (low confidence, or no supplier can meet the date), or records that there was
 * nothing to do. Every outcome writes to the audit trail, marked automatic.
 *
 * Fully synchronous, so two runs cannot interleave in one process.
 */
export function runAutomaticCheck(trigger: AutomationTrigger = 'schedule'): AutomationRun {
  const startedMs = Date.now();
  const runId = nextRunId();
  const auditFrom = store.audit.length;
  const ds = store.dataset;
  const sim = simulate(ds);
  const limitingItem = limitingItemOf(sim.atRiskByItem);

  const read: AutomationRead = {
    syntheticNow: ds.now,
    horizon: { start: sim.horizonStart, end: sim.horizonEnd },
    sessionsScheduled: ds.sessions.filter((s) => s.status === 'scheduled').length,
    sessionsInHorizon: sim.totalScheduled,
    items: ds.items.length,
    batches: ds.batches.length,
    confirmedOrders: ds.orders.filter((o) => o.status === 'approved').length,
    lastInventoryUpdate: ds.lastInventoryUpdate,
    dataAgeHours: Math.round(hoursBetween(ds.lastInventoryUpdate, ds.now)),
  };

  const branchViews: AutomationBranchView[] = ds.branches.map((b) => {
    const branchSim = simulate(ds, { branchId: b.branchId });
    return {
      branchId: b.branchId,
      branchName: b.name,
      sessionsScheduled: branchSim.totalScheduled,
      atRisk: branchSim.totalAtRisk,
      firstRiskDate: branchSim.firstRiskDate,
      atRiskByItem: branchSim.atRiskByItem,
      limitingItemName: (() => {
        const id = limitingItemOf(branchSim.atRiskByItem);
        return id ? (ds.items.find((i) => i.itemId === id)?.name ?? id) : null;
      })(),
    };
  });

  const found: AutomationFound = {
    branches: branchViews,
    totalScheduled: sim.totalScheduled,
    totalAtRisk: sim.totalAtRisk,
    firstRiskDate: sim.firstRiskDate,
    atRiskByItem: sim.atRiskByItem,
    limitingItem,
    confidence: sim.confidence,
  };

  const meta = { automatic: true, trigger };

  store.log(AUTOMATION_ACTOR, 'agent', 'automation_run_started', runId, null, 'running',
    'Automatic run (' + trigger + ') read ' + read.sessionsInHorizon + ' scheduled sessions over ' +
    read.horizon.start + ' to ' + read.horizon.end + ' across ' + branchViews.length + ' branch(es): ' +
    branchViews.map((b) => b.branchName + ' ' + b.sessionsScheduled + ' sessions').join(', ') + '. ' +
    read.items + ' items across ' + read.batches + ' stock batches and ' + read.confirmedOrders +
    ' confirmed order(s). Inventory snapshot ' + read.lastInventoryUpdate + ' (' + read.dataAgeHours + 'h old).', meta);

  store.log(AUTOMATION_ACTOR, 'agent', 'automation_risk_assessed', runId, null, null,
    found.totalAtRisk + ' of ' + found.totalScheduled + ' sessions at risk' +
    (found.firstRiskDate ? ', first risk date ' + found.firstRiskDate : '') +
    (limitingItem ? ', limiting item ' + limitingItem : '') + '. ' +
    branchViews.map((b) => b.branchName + ': ' + b.atRisk + ' at risk' +
      (b.firstRiskDate ? ' from ' + b.firstRiskDate : '')).join('; ') +
    '. Data confidence ' + found.confidence.level + ': ' + found.confidence.reasons.join(' '), meta);

  let outcome: AutomationOutcome = 'error';
  let actions: AutomationActionView[] = [];
  let briefActions: BriefAction[] = [];
  let email: EmailMessage | null = null;
  let escalation: AutomationEscalation | null = null;
  let summary = '';
  let error: string | null = null;

  try {
    if (found.confidence.level === 'low') {
      const issues = dataIssues(ds, sim);
      const reason = 'Automatic run ' + runId + ' stopped: data confidence is LOW, so no procurement proposal was prepared.';
      const details = 'Stale or incomplete data: ' + issues.join(' ') +
        ' Confidence reasons: ' + found.confidence.reasons.join(' ');
      store.escalate(reason, details, meta);
      escalation = { reason, details, dataIssues: issues };
      outcome = 'escalated';
      summary = 'Escalated instead of proposing: data confidence is LOW (' +
        (issues[0] ?? found.confidence.reasons[0] ?? 'unspecified') + ')';
    } else {
      const plan = buildPlan(ds, ds.now);
      for (const branchPlan of plan.branches) {
        for (const action of branchPlan.actions) {
          if (action.kind === 'alert') {
            store.escalate(action.alert!.reason, action.alert!.details, meta);
            actions.push({
              kind: 'alert', branchId: action.branchId, branchName: action.branchName, itemId: action.itemId,
              itemName: action.itemName, quantity: action.quantity, money: 0, currency: action.currency,
              headline: action.headline, reason: action.reason, proposalId: null, status: 'open',
            });
            briefActions.push({
              kind: 'alert', headline: action.headline, proposalId: null, lines: [action.reason],
            });
            continue;
          }
          const draft = (action.transfer ?? action.purchase ?? action.cut)!;
          const stored = store.persistDraft(draft as ProposalDraft, 'automation');
          actions.push({
            kind: action.kind, branchId: action.branchId, branchName: action.branchName, itemId: action.itemId,
            itemName: action.itemName, quantity: action.quantity, money: action.money, currency: action.currency,
            headline: action.headline, reason: action.reason, proposalId: stored.proposalId, status: stored.status,
          });
          briefActions.push({
            kind: action.kind, headline: action.headline, proposalId: stored.proposalId,
            lines: briefLinesFor(ds, action),
          });
        }
      }
      const proposals = actions.filter((a) => a.proposalId !== null);
      outcome = proposals.length > 0 ? 'proposal_prepared' : actions.length > 0 ? 'escalated' : 'no_risk';
      summary = actions.length === 0
        ? 'No sessions at risk between ' + sim.horizonStart + ' and ' + sim.horizonEnd + ' and nothing to cut.'
        : actions.map((a) => a.headline + ' (' + a.branchName + ')').join('. ') + '.';
      store.log(AUTOMATION_ACTOR, 'agent', 'automation_plan_prepared', runId, null,
        proposals.length ? 'pending_approval' : 'open',
        'The plan for this run: ' + summary +
        ' Every proposal waits for a pharmacist; the run approved nothing.', meta);
    }
  } catch (e) {
    error = String((e as Error).message ?? e);
    outcome = 'error';
    summary = 'Automatic run failed: ' + error;
    store.log(AUTOMATION_ACTOR, 'agent', 'automation_failed', runId, 'running', 'failed',
      'Automatic run failed before preparing anything: ' + error, meta);
  }

  if (outcome === 'no_risk' && actions.length === 0) {
    store.log(AUTOMATION_ACTOR, 'agent', 'automation_no_action', runId, null, 'no_action',
      'No sessions at risk between ' + sim.horizonStart + ' and ' + sim.horizonEnd +
      '; nothing prepared. Data confidence ' + found.confidence.level + '.', meta);
  }

  // The morning brief: one email a day with the whole picture, the plan, and the
  // dashboard as it stood at this run. One per day per set of proposals, so a
  // repeated run (or a two-minute demo interval) does not send it twice.
  if (outcome !== 'escalated' && outcome !== 'error' && (actions.length > 0 || found.totalAtRisk > 0)) {
    const key = briefKeyFor(ds.now, actions.map((a) => a.proposalId).filter((id): id is string => !!id));
    if (briefAlreadySent(key)) {
      store.log(AUTOMATION_ACTOR, 'agent', 'pharmacist_email_skipped', runId, 'emailed', 'skipped',
        'The pharmacist already has the morning brief for this run (' + key + '); this run did not send another one.', meta);
    } else {
      email = prepareMorningBrief({
        runId,
        trigger,
        ranAt: new Date().toISOString(),
        now: ds.now,
        currency: ds.settings.currency,
        branches: branchViews.map((b) => ({
          branchId: b.branchId, branchName: b.branchName, sessionsScheduled: b.sessionsScheduled,
          atRisk: b.atRisk, firstRiskDate: b.firstRiskDate,
          limitingItem: limitingItemOf(b.atRiskByItem),
        })),
        totalSessions: found.totalScheduled,
        totalAtRisk: found.totalAtRisk,
        waste: wasteBrief(ds),
        actions: briefActions,
        snapshot: buildSnapshot({
          runId, now: ds.now, ranAt: new Date().toISOString(),
          branches: branchViews.map((b) => ({
            branchName: b.branchName, sessionsScheduled: b.sessionsScheduled, atRisk: b.atRisk,
            firstRiskDate: b.firstRiskDate, limitingItem: limitingItemOf(b.atRiskByItem),
          })),
          totalSessions: found.totalScheduled, totalAtRisk: found.totalAtRisk,
          waste: wasteBrief(ds),
          actions: briefActions.map((a, i) => ({
            kind: a.kind, branchName: actions[i]?.branchName ?? '',
            headline: a.headline, lines: a.lines, proposalId: a.proposalId,
          })),
          approvalUrl: approvalUrl(),
          currency: ds.settings.currency,
        }),
      });
      summary += email.status === 'outbox'
        ? ' Morning brief to the pharmacist written to the outbox (' + email.to + '), with the dashboard attached.'
        : ' Emailing the pharmacist the morning brief (' + email.to + '), with the dashboard attached.';
    }
  }

  const firstPurchase = actions.find((a) => a.kind === 'purchase');
  const firstCut = actions.find((a) => a.kind === 'cut');
  const proposalView: AutomationProposalView | null = firstPurchase && firstPurchase.proposalId
    ? {
        proposalId: firstPurchase.proposalId, itemId: firstPurchase.itemId,
        supplierId: '', supplierName: firstPurchase.headline, quantity: firstPurchase.quantity,
        requiredBy: '', expectedDelivery: '', atRiskBefore: 0, atRiskAfter: 0, resolved: true,
        status: 'pending_approval', createdNow: true,
      }
    : null;
  const reductionView: AutomationReductionView | null = firstCut && firstCut.proposalId
    ? {
        proposalId: firstCut.proposalId, itemId: firstCut.itemId, itemName: firstCut.itemName,
        quantity: firstCut.quantity, remainingQuantity: 0, moneyFreed: firstCut.money,
        status: 'pending_approval', createdNow: true,
      }
    : null;

  const run: AutomationRun = {
    runId,
    trigger,
    ranAt: new Date().toISOString(),
    syntheticNow: ds.now,
    storeRunId: store.runId,
    durationMs: Date.now() - startedMs,
    read,
    found,
    outcome,
    actions,
    proposal: proposalView,
    email,
    reduction: reductionView,
    escalation,
    summary,
    auditEventIds: store.audit.slice(auditFrom).map((e) => e.eventId),
    error,
  };
  runs.unshift(run);
  if (runs.length > MAX_RUNS) runs = runs.slice(0, MAX_RUNS);
  return run;
}

export function pendingProposals(): PendingProposalView[] {
  return store.proposals
    .filter((p) => p.status === 'pending_approval')
    .map((p) => ({
      proposalId: p.proposalId,
      itemId: p.itemId,
      supplierId: p.supplierId,
      supplierName: p.kind === 'transfer'
        ? 'Transfer from ' + (store.dataset.branches.find((b) => b.branchId === p.fromBranchId)?.name ?? p.fromBranchId)
        : supplierName(p.supplierId),
      quantity: p.quantity,
      requiredBy: p.requiredBy,
      expectedDelivery: p.expectedDelivery,
      status: p.status,
      preparedBy: p.preparedBy ?? 'agent',
      createdAt: p.createdAt,
      atRiskBefore: p.atRiskBefore,
      atRiskAfter: p.atRiskAfter,
      kind: p.kind ?? 'purchase',
      reason: p.reason,
      moneyFreed: p.proof ? p.proof.moneyFreed : (p.transferProof ? p.transferProof.moneyNotSpent : null),
      fromBranchId: p.fromBranchId,
      toBranchId: p.toBranchId,
    }));
}

export function automationState(): AutomationStateView {
  return {
    schedule,
    lastRun: runs.length ? runs[0] : null,
    recentRuns: runs.slice(0, 10),
    pendingProposals: pendingProposals(),
    outbox: store.outbox.slice(-10),
  };
}

export function lastRun(): AutomationRun | null {
  return runs.length ? runs[0] : null;
}

export function resetAutomation(): void {
  runs = [];
  seq = 0;
  stopScheduler();
}

/**
 * Offset of a time zone from UTC, in minutes, at a given instant. The centre
 * runs on Dubai time whatever the host clock says, so the brief lands at 07:00
 * there and not at 07:00 wherever the server happens to sit.
 */
function zoneOffsetMinutes(timeZone: string, at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(at);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    return (asUtc - at.getTime()) / 60000;
  } catch {
    return 0;
  }
}

function msUntilNext(at: string, timeZone: string, from = new Date()): number {
  const [h, m] = at.split(':').map((n) => Number(n));
  const hour = Number.isFinite(h) ? h : 7;
  const minute = Number.isFinite(m) ? m : 0;
  const offset = zoneOffsetMinutes(timeZone, from);
  const wallNow = new Date(from.getTime() + offset * 60000);
  const targetWall = new Date(wallNow.getTime());
  targetWall.setUTCHours(hour, minute, 0, 0);
  if (targetWall.getTime() <= wallNow.getTime()) targetWall.setUTCDate(targetWall.getUTCDate() + 1);
  let targetUtc = targetWall.getTime() - offset * 60000;
  const offsetAtTarget = zoneOffsetMinutes(timeZone, new Date(targetUtc));
  if (offsetAtTarget !== offset) targetUtc = targetWall.getTime() - offsetAtTarget * 60000;
  return targetUtc - from.getTime();
}

const ZONE_LABELS: Record<string, string> = {
  'Asia/Dubai': 'Dubai time',
  'Africa/Cairo': 'Cairo time',
  'Asia/Riyadh': 'Riyadh time',
  'UTC': 'UTC',
};

function zoneLabel(timeZone: string): string {
  return ZONE_LABELS[timeZone] ?? timeZone;
}

function fire(trigger: AutomationTrigger): void {
  try {
    const run = runAutomaticCheck(trigger);
    console.log('[automation] ' + run.runId + ' ' + run.outcome + ' - ' + run.summary);
  } catch (e) {
    console.error('[automation] run failed:', (e as Error).message);
  }
}

export function stopScheduler(): void {
  if (timer) clearTimeout(timer as NodeJS.Timeout);
  if (timer) clearInterval(timer as NodeJS.Timeout);
  timer = null;
  schedule = { ...schedule, mode: 'off', detail: 'stopped', nextRunAt: null };
}

/**
 * Starts the in-process schedule.
 *   SESSIO_AUTOMATION=off                      disable it
 *   SESSIO_AUTOMATION_INTERVAL_MINUTES=2       repeat every N minutes (demo)
 *   SESSIO_AUTOMATION_AT=07:00                 daily at that hour, in the center's zone
 *   SESSIO_TZ=Asia/Dubai                       the center's zone (default Asia/Dubai)
 */
export function startScheduler(): AutomationScheduleInfo {
  stopScheduler();
  // The center the product is sold to runs on its own clock: the brief lands at
  // 07:00 Dubai time. SESSIO_TZ overrides it for a center in another zone.
  const timezone = String(process.env.SESSIO_TZ ?? '').trim() || 'Asia/Dubai';

  if (String(process.env.SESSIO_AUTOMATION ?? '').toLowerCase() === 'off') {
    schedule = { mode: 'off', detail: 'disabled by SESSIO_AUTOMATION=off', at: null, intervalMinutes: null, nextRunAt: null, timezone };
    return schedule;
  }

  const minutes = Number(process.env.SESSIO_AUTOMATION_INTERVAL_MINUTES ?? '');
  if (Number.isFinite(minutes) && minutes > 0) {
    const every = Math.max(1, Math.round(minutes));
    const ms = every * 60000;
    timer = setInterval(() => fire('schedule'), ms);
    timer.unref();
    schedule = {
      mode: 'interval',
      detail: 'every ' + every + ' minute' + (every === 1 ? '' : 's'),
      at: null,
      intervalMinutes: every,
      nextRunAt: new Date(Date.now() + ms).toISOString(),
      timezone,
    };
    return schedule;
  }

  const at = String(process.env.SESSIO_AUTOMATION_AT ?? '07:00');
  const arm = () => {
    const delay = msUntilNext(at, timezone);
    timer = setTimeout(() => {
      fire('schedule');
      arm();
    }, delay);
    timer.unref();
    schedule = {
      mode: 'daily',
      detail: 'every day at ' + at + ' ' + zoneLabel(timezone),
      at,
      intervalMinutes: null,
      nextRunAt: new Date(Date.now() + delay).toISOString(),
      timezone,
    };
  };
  arm();
  return schedule;
}

export { schedule as automationSchedule };
