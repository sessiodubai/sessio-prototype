/**
 * The agent's decision: what should be done about what the projection found.
 *
 * For every branch that is short of an item, the agent considers, in order:
 *   1. a transfer of stock another branch holds above its own need (no money, and
 *      only if the units are used before they expire),
 *   2. a purchase from a supplier who can deliver before the first risk date,
 *   3. an alert to a person when neither works.
 * Then, for the stock that no branch needs, it considers a cut of the next
 * planned order, and finally an alert.
 *
 * Nothing here approves anything and nothing here invents a number: every
 * quantity, date and proof comes from the engine.
 */
import {
  buildProposal, buildReductionProposal, buildTransferProposal, computeRequirement, computeWaste,
  plannedOrderFor, simulate, supplierOptions,
} from './engine';
import type { ExtraDelivery, ProposalDraft, TransferDraft } from './engine';
import type { Dataset, WasteReport } from './types';

export type PlanActionKind = 'transfer' | 'purchase' | 'cut' | 'alert';

/** One option the agent looked at and did not take, with the reason in plain words. */
export interface PlanConsidered {
  kind: PlanActionKind;
  branchId: string;
  itemId: string;
  itemName: string;
  reason: string;
}

export interface PlanAction {
  kind: PlanActionKind;
  branchId: string;
  branchName: string;
  itemId: string;
  itemName: string;
  unit: string;
  quantity: number;
  currency: string;
  /** Money this action spends (purchase), keeps (cut) or avoids (transfer). */
  money: number;
  /** One plain line for the dashboard and the email. */
  headline: string;
  /** Why this action, in the engine's own numbers. */
  reason: string;
  transfer?: TransferDraft;
  purchase?: ProposalDraft;
  cut?: ProposalDraft;
  alert?: { reason: string; details: string };
}

export interface BranchPlan {
  branchId: string;
  branchName: string;
  sessionsScheduled: number;
  atRiskBefore: number;
  atRiskAfter: number;
  firstRiskDate: string | null;
  actions: PlanAction[];
  considered: PlanConsidered[];
  waste: WasteReport;
}

function plural(label: string, quantity: number): string {
  if (Math.abs(quantity) === 1) return label;
  return label.endsWith('s') ? label : label + 's';
}

function branchName(ds: Dataset, branchId: string): string {
  return ds.branches.find((b) => b.branchId === branchId)?.name ?? branchId;
}

function itemWords(ds: Dataset, itemId: string): { name: string; unit: string } {
  const item = ds.items.find((i) => i.itemId === itemId);
  return { name: item?.name ?? itemId, unit: item?.unit ?? 'unit' };
}

/**
 * The plan for one branch. Pure: it builds drafts, it does not store them.
 * The caller decides which drafts become proposals a human sees.
 */
export function buildBranchPlan(ds: Dataset, branchId: string, nowIso: string): BranchPlan {
  const sim = simulate(ds, { branchId });
  const waste = computeWaste(ds, branchId);
  const actions: PlanAction[] = [];
  const considered: PlanConsidered[] = [];
  const inFlight: ExtraDelivery[] = [];

  const atRiskItems = Object.entries(sim.atRiskByItem)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .map(([itemId]) => itemId);

  for (const itemId of atRiskItems) {
    const words = itemWords(ds, itemId);

    // 1. The cheap option first: stock another branch holds above its own need.
    let best: TransferDraft | null = null;
    for (const other of ds.branches.filter((b) => b.branchId !== branchId)) {
      try {
        const draft = buildTransferProposal(ds, itemId, other.branchId, branchId, nowIso);
        if (!best || draft.quantity > best.quantity) best = draft;
      } catch (e) {
        considered.push({
          kind: 'transfer', branchId: other.branchId, itemId, itemName: words.name,
          reason: 'No transfer from ' + branchName(ds, other.branchId) + ': ' + (e as Error).message,
        });
      }
    }
    if (best) {
      const proof = best.transferProof;
      actions.push({
        kind: 'transfer',
        branchId,
        branchName: branchName(ds, branchId),
        itemId,
        itemName: words.name,
        unit: words.unit,
        quantity: best.quantity,
        currency: ds.settings.currency,
        money: proof.moneyNotSpent,
        headline: 'Move ' + best.quantity + ' ' + plural(words.name, best.quantity) + ' from ' +
          branchName(ds, proof.fromBranchId) + ' to ' + branchName(ds, branchId) + ', no money',
        reason: best.reason,
        transfer: best,
      });
      inFlight.push({ itemId, quantity: best.quantity, date: proof.arrivalDate, label: 'TRANSFER' });
    }

    // 2. What the transfer could not cover: buy it, if a supplier can make the date.
    const afterTransfer = simulate(ds, { branchId, extraDeliveries: inFlight });
    const stillAtRisk = afterTransfer.atRiskByItem[itemId] ?? 0;
    if (stillAtRisk > 0) {
      const requirement = computeRequirement(ds, itemId, branchId, { extraDeliveries: inFlight });
      const options = supplierOptions(ds, itemId, requirement.requiredQuantity, requirement.requiredBy ?? ds.now.slice(0, 10));
      const chosen = options.find((o) => o.feasible);
      if (chosen) {
        const draft = buildProposal(ds, itemId, chosen.supplierId, nowIso, branchId, { extraDeliveries: inFlight });
        actions.push({
          kind: 'purchase',
          branchId,
          branchName: branchName(ds, branchId),
          itemId,
          itemName: words.name,
          unit: words.unit,
          quantity: draft.quantity,
          currency: chosen.currency,
          money: chosen.unitPrice * draft.quantity,
          headline: 'Buy ' + draft.quantity + ' ' + plural(words.name, draft.quantity) + ' from ' + chosen.name +
            ', arriving ' + chosen.earliestDelivery,
          reason: draft.reason + ' Cheapest supplier that can deliver by ' + requirement.requiredBy + '.',
          purchase: draft,
        });
        inFlight.push({ itemId, quantity: draft.quantity, date: draft.expectedDelivery, label: 'PURCHASE' });
        for (const refused of options.filter((o) => o.supplierId !== chosen.supplierId)) {
          considered.push({
            kind: 'purchase', branchId, itemId, itemName: words.name,
            reason: refused.name + ' at ' + refused.unitPrice + ' ' + refused.currency + ' refused: ' +
              (refused.feasible
                ? 'the cheaper and faster option was taken.'
                : 'it cannot deliver before ' + requirement.requiredBy + ' (earliest ' + refused.earliestDelivery + ').'),
          });
        }
      } else {
        actions.push({
          kind: 'alert',
          branchId,
          branchName: branchName(ds, branchId),
          itemId,
          itemName: words.name,
          unit: words.unit,
          quantity: stillAtRisk,
          currency: ds.settings.currency,
          money: 0,
          headline: 'Alert a person: ' + stillAtRisk + ' session(s) at risk for ' + words.name,
          reason: 'No branch has stock to send and no supplier can deliver ' + words.name + ' by ' +
            (requirement.requiredBy ?? 'the first risk date') + '.',
          alert: {
            reason: stillAtRisk + ' session(s) at risk at ' + branchName(ds, branchId) + ' for ' + words.name +
              ' and nothing the agent can do about it.',
            details: 'Options considered: ' + considered.filter((c) => c.itemId === itemId).map((c) => c.reason).join(' '),
          },
        });
      }
    }
  }

  // 3. Stock that no branch needs: cut the next planned order rather than let it sit.
  const cutTargets = waste.excessStock.slice().sort((a, b) => b.value - a.value);
  for (const row of cutTargets) {
    const planned = plannedOrderFor(ds, row.itemId, branchId);
    if (!planned) {
      considered.push({
        kind: 'cut', branchId, itemId: row.itemId, itemName: row.itemName,
        reason: 'No planned order to cut for ' + row.itemName + '.',
      });
      continue;
    }
    try {
      const draft = buildReductionProposal(ds, row.itemId, nowIso, 30, branchId);
      actions.push({
        kind: 'cut',
        branchId,
        branchName: branchName(ds, branchId),
        itemId: row.itemId,
        itemName: row.itemName,
        unit: row.unit,
        quantity: draft.quantity,
        currency: ds.settings.currency,
        money: draft.proof ? draft.proof.moneyFreed : 0,
        headline: 'Cut ' + draft.quantity + ' ' + plural(row.itemName, draft.quantity) +
          ' from planned order ' + planned.orderId,
        reason: draft.reason,
        cut: draft,
      });
    } catch (e) {
      considered.push({
        kind: 'cut', branchId, itemId: row.itemId, itemName: row.itemName,
        reason: 'No cut for ' + row.itemName + ': ' + (e as Error).message,
      });
    }
    break; // one cut per branch per run, the one with the most money tied up
  }

  const afterAll = simulate(ds, { branchId, extraDeliveries: inFlight });
  return {
    branchId,
    branchName: branchName(ds, branchId),
    sessionsScheduled: sim.totalScheduled,
    atRiskBefore: sim.totalAtRisk,
    atRiskAfter: afterAll.totalAtRisk,
    firstRiskDate: sim.firstRiskDate,
    actions,
    considered,
    waste,
  };
}

/** The plan for the whole center: one per branch, plus the center's own totals. */
export function buildPlan(ds: Dataset, nowIso: string): { branches: BranchPlan[]; atRiskBefore: number; atRiskAfter: number } {
  const branches = ds.branches.map((b) => buildBranchPlan(ds, b.branchId, nowIso));
  return {
    branches,
    atRiskBefore: branches.reduce((sum, b) => sum + b.atRiskBefore, 0),
    atRiskAfter: branches.reduce((sum, b) => sum + b.atRiskAfter, 0),
  };
}
