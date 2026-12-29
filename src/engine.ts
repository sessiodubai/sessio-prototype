import {
  ConfidenceResult, Dataset, DayResult, DialysisSession, ExcessRow, Proposal, SimulationResult, StagnantRow, SupplierItem,
  TransferProof, WasteLine, WasteReport, WasteRow,
} from './types';
import { addDays, isOperatingDay } from './data';

export interface ExtraDelivery {
  itemId: string;
  quantity: number;
  date: string;
  label?: string;
}

export interface SimulateOptions {
  /** Project one branch only: its own sessions, its own shelf, its own deliveries. */
  branchId?: string;
  startDate?: string;
  horizonDays?: number;
  extraDeliveries?: ExtraDelivery[];
  sessionMultiplier?: number;
  /**
   * Units taken off the shelf before the projection runs, consumed FEFO. Used to
   * check that cutting a planned order leaves the schedule covered.
   */
  stockReduction?: { itemId: string; quantity: number }[];
}

interface WorkingBatch {
  batchId: string;
  itemId: string;
  remaining: number;
  expiry: string;
  received: string;
}

function hoursBetween(fromIso: string, toIso: string): number {
  return (new Date(toIso).getTime() - new Date(fromIso).getTime()) / 36e5;
}

function itemById(ds: Dataset, itemId: string) {
  const item = ds.items.find((i) => i.itemId === itemId);
  if (!item) throw new Error('Unknown item: ' + itemId);
  return item;
}

/**
 * What one scheduled session uses, item by item.
 *
 * The patient's own prescription is the source: the dialyzer and the dialysate
 * the nephrologist named, at the quantity that patient needs. A session whose
 * patient has no record falls back to the item master's standard rule, so a
 * schedule imported without prescriptions still projects.
 */
export function sessionNeed(ds: Dataset, session: DialysisSession): Record<string, number> {
  const need: Record<string, number> = {};
  const patient = ds.patients.find((p) => p.patientCode === session.patientCode);
  if (patient) {
    for (const line of patient.prescription) {
      if (line.quantityPerSession <= 0) continue;
      need[line.itemId] = round2((need[line.itemId] ?? 0) + line.quantityPerSession);
    }
    return need;
  }
  for (const item of ds.items) {
    if (item.quantityPerSession > 0) need[item.itemId] = item.quantityPerSession;
  }
  return need;
}

/** The center as a whole: every branch projected on its own shelf, then summed. */
export function simulate(ds: Dataset, opts: SimulateOptions = {}): SimulationResult {
  if (opts.branchId || ds.branches.length <= 1) return simulateOne(ds, opts);
  const results = ds.branches.map((b) => simulateOne(ds, { ...opts, branchId: b.branchId }));
  return mergeBranchResults(ds, results);
}

function mergeBranchResults(ds: Dataset, results: SimulationResult[]): SimulationResult {
  const first = results[0];
  const atRiskByItem: Record<string, number> = {};
  let totalScheduled = 0;
  let totalAtRisk = 0;
  let firstRiskDate: string | null = null;
  const needByItem: Record<string, number> = {};
  const atRiskNeedByItem: Record<string, number> = {};
  const batchUse: Record<string, number> = {};
  for (const r of results) {
    totalScheduled += r.totalScheduled;
    totalAtRisk += r.totalAtRisk;
    for (const [itemId, count] of Object.entries(r.atRiskByItem)) {
      atRiskByItem[itemId] = (atRiskByItem[itemId] ?? 0) + count;
    }
    for (const [itemId, units] of Object.entries(r.needByItem)) {
      needByItem[itemId] = round2((needByItem[itemId] ?? 0) + units);
    }
    for (const [itemId, units] of Object.entries(r.atRiskNeedByItem)) {
      atRiskNeedByItem[itemId] = round2((atRiskNeedByItem[itemId] ?? 0) + units);
    }
    for (const [batchId, units] of Object.entries(r.batchUse)) {
      batchUse[batchId] = round2((batchUse[batchId] ?? 0) + units);
    }
    if (r.firstRiskDate && (!firstRiskDate || r.firstRiskDate < firstRiskDate)) firstRiskDate = r.firstRiskDate;
  }
  const days: DayResult[] = first.days.map((day, i) => {
    const sameDay = results.map((r) => r.days[i]).filter(Boolean);
    const endStock: Record<string, number> = {};
    for (const item of ds.items) {
      endStock[item.itemId] = Number(sameDay
        .reduce((sum, d) => sum + (d.endStock[item.itemId] ?? 0), 0).toFixed(2));
    }
    return {
      date: day.date,
      operating: day.operating,
      scheduled: sameDay.reduce((sum, d) => sum + d.scheduled, 0),
      atRisk: sameDay.reduce((sum, d) => sum + d.atRisk, 0),
      limitingItem: sameDay.find((d) => d.limitingItem)?.limitingItem ?? null,
      endStock,
    };
  });
  return {
    horizonStart: first.horizonStart,
    horizonEnd: first.horizonEnd,
    days,
    totalScheduled,
    totalAtRisk,
    firstRiskDate,
    atRiskByItem,
    needByItem,
    atRiskNeedByItem,
    batchUse,
    expiryWaste: results.flatMap((r) => r.expiryWaste),
    nearExpiry: results.flatMap((r) => r.nearExpiry),
    confidence: computeConfidence(ds, atRiskByItem, firstRiskDate),
  };
}

function simulateOne(ds: Dataset, opts: SimulateOptions = {}): SimulationResult {
  const startDate = opts.startDate ?? ds.now.slice(0, 10);
  const horizonDays = opts.horizonDays ?? ds.settings.forecastHorizonDays;
  const horizonEnd = addDays(startDate, horizonDays - 1);
  const multiplier = opts.sessionMultiplier ?? 1;

  const branchId = opts.branchId;

  // Working inventory: physical batches, consumed FEFO. With a branch, only the
  // shelf at that branch: stock at the other site is not silently pooled in.
  const batches: WorkingBatch[] = ds.batches
    .filter((b) => !branchId || b.branchId === branchId)
    .map((b) => ({
      batchId: b.batchId, itemId: b.itemId, remaining: b.remaining, expiry: b.expiry, received: b.received,
    }));

  // A hypothetical cut: take units off the shelf first-expired-first-out.
  for (const adj of opts.stockReduction ?? []) {
    let left = adj.quantity;
    const usable = batches
      .filter((b) => b.itemId === adj.itemId && b.remaining > 0)
      .sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0));
    for (const b of usable) {
      if (left <= 0) break;
      const take = Math.min(b.remaining, left);
      b.remaining -= take;
      left -= take;
    }
  }

  // Confirmed incoming deliveries inside the window (approved orders + simulated extras).
  const deliveries: ExtraDelivery[] = ds.orders
    .filter((o) => o.status === 'approved' && (!branchId || o.branchId === branchId))
    .map((o): ExtraDelivery => ({ itemId: o.itemId, quantity: o.quantity, date: o.expectedDate, label: o.orderId }))
    .concat(opts.extraDeliveries ?? []);

  const expiryWaste: WasteLine[] = [];
  const days: DayResult[] = [];
  const atRiskByItem: Record<string, number> = {};
  const needByItem: Record<string, number> = {};
  const atRiskNeedByItem: Record<string, number> = {};
  const batchUse: Record<string, number> = {};
  let totalScheduled = 0;
  let totalAtRisk = 0;
  let firstRiskDate: string | null = null;

  for (let d = 0; d < horizonDays; d++) {
    const date = addDays(startDate, d);

    // 1. Expire anything that died before today.
    for (const b of batches) {
      if (b.remaining > 0 && b.expiry < date) {
        expiryWaste.push({ itemId: b.itemId, batchId: b.batchId, quantity: b.remaining, expiry: b.expiry });
        b.remaining = 0;
      }
    }

    // 2. Receive confirmed deliveries due today (arrive before the shift cutoff).
    for (const del of deliveries.filter((x) => x.date === date)) {
      const item = itemById(ds, del.itemId);
      batches.push({
        batchId: 'IN-' + del.itemId + '-' + date,
        itemId: del.itemId,
        remaining: del.quantity,
        expiry: addDays(date, item.shelfLifeDays),
        received: date,
      });
    }

    // 3. Sessions scheduled today, in shift order.
    const todays = ds.sessions.filter((s) => s.date === date && s.status === 'scheduled' &&
      (!branchId || s.branchId === branchId));
    let plan = todays.slice();
    if (multiplier !== 1) {
      const target = Math.round(todays.length * multiplier);
      if (target > plan.length && plan.length > 0) {
        while (plan.length < target) plan.push({ ...plan[plan.length % todays.length], sessionId: plan[plan.length % todays.length].sessionId + '-SIM' + plan.length });
      } else if (target < plan.length) {
        plan = plan.slice(0, target);
      }
    }
    plan.sort((a, b) => a.shift - b.shift);

    let atRiskToday = 0;
    let limitingItem: string | null = null;

    for (const session of plan) {
      const need = sessionNeed(ds, session);
      // What the booked patients need in this horizon, counted for every scheduled
      // session whether or not it ends up running: this is the demand side.
      for (const [itemId, units] of Object.entries(need)) {
        needByItem[itemId] = round2((needByItem[itemId] ?? 0) + units);
      }
      let blocked: string | null = null;
      for (const [itemId, units] of Object.entries(need)) {
        if (units <= 0) continue;
        const usable = batches
          .filter((b) => b.itemId === itemId && b.received <= date && b.expiry >= date)
          .reduce((sum, b) => sum + b.remaining, 0);
        if (usable < units) { blocked = itemId; break; }
      }
      if (blocked) {
        atRiskToday++;
        atRiskByItem[blocked] = (atRiskByItem[blocked] ?? 0) + 1;
        atRiskNeedByItem[blocked] = round2((atRiskNeedByItem[blocked] ?? 0) + (need[blocked] ?? 0));
        if (!limitingItem) limitingItem = blocked;
        continue; // a disrupted session consumes nothing
      }
      // Consume FEFO, item by item, in the quantities this patient's session uses.
      for (const [itemId, units] of Object.entries(need)) {
        if (units <= 0) continue;
        let left = units;
        const usable = batches
          .filter((b) => b.itemId === itemId && b.received <= date && b.expiry >= date && b.remaining > 0)
          .sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0));
        for (const b of usable) {
          if (left <= 0) break;
          const take = Math.min(b.remaining, left);
          b.remaining -= take;
          batchUse[b.batchId] = round2((batchUse[b.batchId] ?? 0) + take);
          left -= take;
        }
      }
    }

    totalScheduled += plan.length;
    totalAtRisk += atRiskToday;
    if (atRiskToday > 0 && !firstRiskDate) firstRiskDate = date;

    const endStock: Record<string, number> = {};
    for (const item of ds.items) {
      endStock[item.itemId] = Number(
        batches.filter((b) => b.itemId === item.itemId && b.expiry >= date && b.received <= date)
          .reduce((s, b) => s + b.remaining, 0).toFixed(2),
      );
    }

    days.push({ date, operating: isOperatingDay(date), scheduled: plan.length, atRisk: atRiskToday, limitingItem, endStock });
  }

  // 4. Batches that will still be on hand at expiry inside the window.
  for (const b of batches) {
    if (b.remaining > 0 && b.expiry <= horizonEnd) {
      expiryWaste.push({ itemId: b.itemId, batchId: b.batchId, quantity: b.remaining, expiry: b.expiry });
    }
  }

  // Near-expiry is read from the physical inventory as it stands today, before consumption.
  const nearExpiry = ds.batches
    .filter((b) => (!branchId || b.branchId === branchId) && b.remaining > 0 &&
      b.expiry <= addDays(startDate, ds.settings.nearExpiryDays))
    .map((b) => ({ itemId: b.itemId, batchId: b.batchId, quantity: b.remaining, expiry: b.expiry }));

  return {
    horizonStart: startDate,
    horizonEnd,
    days,
    totalScheduled,
    totalAtRisk,
    firstRiskDate,
    atRiskByItem,
    needByItem,
    atRiskNeedByItem,
    batchUse,
    expiryWaste: dedupeWaste(expiryWaste),
    nearExpiry,
    confidence: computeConfidence(ds, atRiskByItem, firstRiskDate),
  };
}

function dedupeWaste(rows: WasteLine[]): WasteLine[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const key = r.batchId + '|' + r.expiry;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function computeConfidence(ds: Dataset, atRiskByItem: Record<string, number> = {}, firstRiskDate: string | null = null): ConfidenceResult {
  const reasons: string[] = [];
  let level: 'high' | 'medium' | 'low' = 'high';

  const ageHours = hoursBetween(ds.lastInventoryUpdate, ds.now);
  if (ageHours > ds.settings.freshnessThresholdHours) {
    level = 'low';
    reasons.push('Inventory data is ' + Math.round(ageHours) + 'h old (threshold ' + ds.settings.freshnessThresholdHours + 'h).');
  }
  const missingRules = ds.items.filter((i) => i.quantityPerSession <= 0);
  if (missingRules.length > 0) {
    level = 'low';
    reasons.push('Missing consumption rule for: ' + missingRules.map((i) => i.itemId).join(', ') + '.');
  }
  const unverified = ds.suppliers.filter((s) => hoursBetween(s.lastVerified + 'T00:00:00Z', ds.now) > 24 * 30);
  if (unverified.length > 0) {
    if (level === 'high') level = 'medium';
    reasons.push('Supplier availability not verified in the last 30 days: ' + unverified.map((s) => s.supplierId).join(', ') + '.');
  }
  // No supplier for an item is not a reason to abstain any more: the agent can
  // still move stock from another branch, and if it cannot, it raises an alert.
  // It is worth knowing about, so it is stated, but it does not stop the plan.
  const atRiskItems = Object.keys(atRiskByItem);
  for (const itemId of atRiskItems) {
    const requiredBy = firstRiskDate ?? ds.now.slice(0, 10);
    if (supplierOptions(ds, itemId, 1, requiredBy).every((s) => !s.feasible)) {
      if (level === 'high') level = 'medium';
      reasons.push('No supplier can meet the required deadline for ' + itemId +
        '; a transfer or an alert is the remaining route.');
    }
  }
  if (reasons.length === 0) reasons.push('Inventory feed current, consumption rules present, suppliers verified.');
  return { level, reasons };
}

export interface SupplierOption {
  supplierId: string;
  name: string;
  unitPrice: number;
  currency: string;
  leadTimeDays: number;
  earliestDelivery: string;
  feasible: boolean;
  reliability: number;
  availableQuantity: number;
  rank: number | null;
}

/** Ranked options. Feasibility first, then availability, then price, then reliability. */
export function supplierOptions(ds: Dataset, itemId: string, quantity: number, requiredBy: string): SupplierOption[] {
  const options: SupplierOption[] = ds.supplierItems
    .filter((si: SupplierItem) => si.itemId === itemId)
    .map((si) => {
      const supplier = ds.suppliers.find((s) => s.supplierId === si.supplierId)!;
      const earliestDelivery = addDays(ds.now.slice(0, 10), supplier.leadTimeDays);
      const feasible = earliestDelivery <= requiredBy && si.availableQuantity >= quantity;
      return {
        supplierId: supplier.supplierId,
        name: supplier.name,
        unitPrice: si.unitPrice,
        currency: si.currency,
        leadTimeDays: supplier.leadTimeDays,
        earliestDelivery,
        feasible,
        reliability: supplier.reliability,
        availableQuantity: si.availableQuantity,
        rank: null,
      };
    })
    .sort((a, b) => {
      if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
      if (a.availableQuantity !== b.availableQuantity) return b.availableQuantity - a.availableQuantity;
      if (a.unitPrice !== b.unitPrice) return a.unitPrice - b.unitPrice;
      return b.reliability - a.reliability;
    });
  options.forEach((o, i) => { o.rank = i + 1; });
  return options;
}

/**
 * Engine-computed procurement requirement. The model never invents this number.
 * shortfall = sessions at risk before the next confirmed delivery x qty per session
 *          + safetyDays x sessions per operating day (buffer)
 */
export function computeRequirement(ds: Dataset, itemId: string, branchId?: string,
                                   opts: { extraDeliveries?: ExtraDelivery[] } = {}) {
  const item = itemById(ds, itemId);
  const sim = simulate(ds, { branchId, extraDeliveries: opts.extraDeliveries });
  const sessionsAtRisk = sim.atRiskByItem[itemId] ?? 0;
  // The units those sessions actually need, patient by patient, not a flat rate.
  const atRiskUnits = round2(sim.atRiskNeedByItem[itemId] ?? 0);
  const nextDelivery = ds.orders
    .filter((o) => o.status === 'approved' && (!branchId || o.branchId === branchId) &&
      o.itemId === itemId && o.expectedDate >= ds.now.slice(0, 10))
    .map((o) => o.expectedDate)
    .sort()[0] ?? null;
  const sessionsPerDay = Math.max(...sim.days.map((d) => d.scheduled), 1);
  const safety = Math.round(item.safetyDays * sessionsPerDay);
  const quantity = Math.ceil(atRiskUnits + safety);
  return {
    itemId,
    sessionsAtRisk,
    atRiskUnits,
    quantityPerSession: item.quantityPerSession,
    nextConfirmedDelivery: nextDelivery,
    safetyBuffer: safety,
    requiredQuantity: quantity,
    requiredBy: sim.firstRiskDate,
    atRiskBefore: sim.totalAtRisk,
  };
}

export interface ProposalDraft extends Proposal {
  supplier: SupplierOption;
  verification: { atRiskBefore: number; atRiskAfter: number; resolved: boolean };
}

/** Builds and verifies a proposal by re-running the projection with the proposed delivery. */
export function buildProposal(ds: Dataset, itemId: string, supplierId: string, nowIso: string,
                              branchId?: string, opts: { extraDeliveries?: ExtraDelivery[] } = {}): ProposalDraft {
  const requirement = computeRequirement(ds, itemId, branchId, opts);
  if (!requirement.requiredBy) throw new Error('No projected shortage for ' + itemId + ': nothing to propose.');
  const options = supplierOptions(ds, itemId, requirement.requiredQuantity, requirement.requiredBy);
  const chosen = options.find((o) => o.supplierId === supplierId);
  if (!chosen) throw new Error('Supplier ' + supplierId + ' does not supply ' + itemId + '.');
  if (!chosen.feasible) {
    throw new Error('Supplier ' + chosen.name + ' cannot deliver by ' + requirement.requiredBy +
      ' (earliest ' + chosen.earliestDelivery + '). Escalate instead of proposing.');
  }
  const baseline = simulate(ds, { branchId, extraDeliveries: opts.extraDeliveries });
  const after = simulate(ds, {
    branchId,
    extraDeliveries: [...(opts.extraDeliveries ?? []),
      { itemId, quantity: requirement.requiredQuantity, date: chosen.earliestDelivery, label: 'PROPOSAL' }],
  });
  const idempotencyKey = [itemId, branchId ?? 'all', supplierId, requirement.requiredQuantity, requirement.requiredBy].join('|');
  return {
    proposalId: 'PROP-' + idempotencyKey.replace(/\|/g, '-'),
    itemId,
    supplierId,
    quantity: requirement.requiredQuantity,
    requiredBy: requirement.requiredBy,
    expectedDelivery: chosen.earliestDelivery,
    reason:
      'Shortfall of ' + requirement.sessionsAtRisk + ' sessions before the next confirmed delivery' +
      (requirement.nextConfirmedDelivery ? ' (' + requirement.nextConfirmedDelivery + ')' : '') +
      ', plus a ' + requirement.safetyBuffer + '-unit safety buffer.',
    idempotencyKey,
    status: 'draft',
    atRiskBefore: baseline.totalAtRisk,
    atRiskAfter: after.totalAtRisk,
    createdAt: nowIso,
    ...(branchId ? { branchId } : {}),
    supplier: chosen,
    verification: {
      atRiskBefore: baseline.totalAtRisk,
      atRiskAfter: after.totalAtRisk,
      resolved: after.totalAtRisk === 0,
    },
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * The waste side of the picture, computed by the engine from the projection and
 * the item master. Read-only: it changes no proposal, no approval and no audit
 * event. Money here is the reference price of the stock, never a saving.
 */
export function computeWaste(ds: Dataset, branchId?: string): WasteReport {
  const sim = simulate(ds, { branchId });
  const item = (itemId: string) => itemById(ds, itemId);
  const value = (itemId: string, quantity: number) => round2(quantity * item(itemId).referenceUnitPrice);

  const toRow = (w: WasteLine): WasteRow => ({
    itemId: w.itemId,
    itemName: item(w.itemId).name,
    unit: item(w.itemId).unit,
    batchId: w.batchId,
    quantity: round2(w.quantity),
    expiry: w.expiry,
    unitPrice: item(w.itemId).referenceUnitPrice,
    value: value(w.itemId, w.quantity),
  });
  const byExpiry = (a: WasteRow, b: WasteRow) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.itemId < b.itemId ? -1 : 1);

  const expiringUnused = sim.expiryWaste.filter((w) => w.quantity > 0).map(toRow).sort(byExpiry);
  const expiringSoon = sim.nearExpiry.filter((w) => w.quantity > 0).map(toRow).sort(byExpiry);

  // What the center actually needs: the patients' prescriptions summed over the
  // sessions scheduled in the horizon. Anything on hand above that is excess. Batches
  // already counted as expiring unused are left out, so nothing is counted twice.
  const wastedBatches = new Set(sim.expiryWaste.map((w) => w.batchId));
  const excessStock: ExcessRow[] = [];
  let stockOnHandValue = 0;
  for (const it of ds.items) {
    const onHandAll = round2(ds.batches
      .filter((b) => (!branchId || b.branchId === branchId) && b.itemId === it.itemId)
      .reduce((sum, b) => sum + b.remaining, 0));
    stockOnHandValue = round2(stockOnHandValue + value(it.itemId, onHandAll));
    const onHand = round2(ds.batches
      .filter((b) => (!branchId || b.branchId === branchId) && b.itemId === it.itemId && !wastedBatches.has(b.batchId))
      .reduce((sum, b) => sum + b.remaining, 0));
    const needed = round2(sim.needByItem[it.itemId] ?? 0);
    const excess = round2(Math.max(0, onHand - needed));
    if (excess > 0) {
      excessStock.push({
        itemId: it.itemId,
        itemName: it.name,
        unit: it.unit,
        onHand,
        needed,
        excess,
        unitPrice: it.referenceUnitPrice,
        value: value(it.itemId, excess),
      });
    }
  }
  excessStock.sort((a, b) => b.value - a.value);

  const expiringUnusedValue = round2(expiringUnused.reduce((s, r) => s + r.value, 0));
  const expiringSoonValue = round2(expiringSoon.reduce((s, r) => s + r.value, 0));
  const excessValue = round2(excessStock.reduce((s, r) => s + r.value, 0));

  // Stagnant stock: on the shelf longer than the threshold and the horizon will not
  // touch it. A flag of its own, kept separate from expiry, and never added on top
  // of the excess above: these are the same units, seen from the age side.
  const today = ds.now.slice(0, 10);
  const stagnantStock: StagnantRow[] = [];
  for (const b of ds.batches) {
    if (branchId && b.branchId !== branchId) continue;
    if (b.remaining <= 0) continue;
    const used = sim.batchUse[b.batchId] ?? 0;
    const left = round2(b.remaining - used);
    if (left <= 0) continue;
    const ageDays = Math.round(
      (new Date(today + 'T00:00:00Z').getTime() - new Date(b.received + 'T00:00:00Z').getTime()) / 864e5);
    if (ageDays < ds.settings.stagnantDays) continue;
    const it = item(b.itemId);
    stagnantStock.push({
      itemId: b.itemId,
      itemName: it.name,
      unit: it.unit,
      batchId: b.batchId,
      quantity: left,
      received: b.received,
      ageDays,
      unitPrice: it.referenceUnitPrice,
      value: value(b.itemId, left),
    });
  }
  stagnantStock.sort((a, b) => (b.ageDays - a.ageDays) || (b.value - a.value));
  const stagnantValue = round2(stagnantStock.reduce((s, r) => s + r.value, 0));

  return {
    currency: ds.settings.currency,
    horizonStart: sim.horizonStart,
    horizonEnd: sim.horizonEnd,
    nearExpiryDays: ds.settings.nearExpiryDays,
    expiringUnused,
    expiringSoon,
    excessStock,
    stagnantStock,
    totals: {
      stockOnHandValue,
      expiringUnusedValue,
      expiringSoonValue,
      excessValue,
      expiringUnusedUnits: round2(expiringUnused.reduce((s, r) => s + r.quantity, 0)),
      excessUnits: round2(excessStock.reduce((s, r) => s + r.excess, 0)),
      stagnantUnits: round2(stagnantStock.reduce((s, r) => s + r.quantity, 0)),
      stagnantValue,
      sessionsScheduled: sim.totalScheduled,
    },
    definitions: {
      expiringUnused: 'Stock the projection expects to still be on hand when it expires, inside the ' +
        ds.settings.forecastHorizonDays + '-day horizon. This is the part that is lost if nothing changes.',
      expiringSoon: 'Stock on hand today that expires within ' + ds.settings.nearExpiryDays +
        ' days, whether or not the projection would consume it.',
      excess: 'The patients\' prescriptions summed over the sessions scheduled in the ' + ds.settings.forecastHorizonDays +
        '-day horizon give what the center needs. Stock above that is excess: money tied up, not lost yet.',
      stagnant: 'Stock received more than ' + ds.settings.stagnantDays +
        ' days ago that the horizon will not use. Not lost and not expiring: money sitting still. These units are inside the excess above, not added to it.',
    },
  };
}

/** A planned order the center intends to place, matched to the excess it holds. */
export function plannedOrderFor(ds: Dataset, itemId: string, branchId?: string): { orderId: string; quantity: number; expectedDate: string } | null {
  const order = ds.orders.find((o) => o.status === 'planned' && o.itemId === itemId &&
    (!branchId || o.branchId === branchId));
  return order ? { orderId: order.orderId, quantity: order.quantity, expectedDate: order.expectedDate } : null;
}

/**
 * A reduction proposal: cut the next planned order for an item the center already
 * holds too much of, or holds stock that will expire before it can be used.
 *
 * The cut is only proposed if the engine can prove it: the projection is re-run with
 * the cut units taken off the shelf, over a longer window than the forecast horizon,
 * and no additional session may fall at risk. Same pattern as the purchase proposal:
 * the number comes from the engine and a human approves it.
 */
export function buildReductionProposal(ds: Dataset, itemId: string, nowIso: string, proofDays = 30,
                                      branchId?: string): ProposalDraft {
  const item = itemById(ds, itemId);
  const waste = computeWaste(ds, branchId);
  const planned = plannedOrderFor(ds, itemId, branchId);
  if (!planned) throw new Error('No planned order for ' + itemId + ': nothing to cut.');

  const excessRow = waste.excessStock.find((r) => r.itemId === itemId);
  const expiringRow = waste.expiringUnused.filter((r) => r.itemId === itemId);
  const excessUnits = excessRow ? excessRow.excess : 0;
  const expiringUnits = round2(expiringRow.reduce((s, r) => s + r.quantity, 0));
  const exposed = round2(excessUnits + expiringUnits);
  if (exposed <= 0) throw new Error('Nothing to cut for ' + itemId + ': no excess and nothing expiring before use.');

  const cutQuantity = Math.min(planned.quantity, Math.floor(exposed));
  if (cutQuantity <= 0) throw new Error('Nothing to cut for ' + itemId + '.');

  const baseline = simulate(ds, { horizonDays: proofDays, branchId });
  const after = simulate(ds, { horizonDays: proofDays, branchId, stockReduction: [{ itemId, quantity: cutQuantity }] });
  const resolved = after.totalAtRisk <= baseline.totalAtRisk;

  const idempotencyKey = ['CUT', itemId, planned.orderId, cutQuantity].join('|');
  return {
    proposalId: 'PROP-' + idempotencyKey.replace(/\|/g, '-'),
    itemId,
    supplierId: planned.orderId,
    quantity: cutQuantity,
    requiredBy: planned.expectedDate,
    expectedDelivery: planned.expectedDate,
    reason:
      'Cut the next ' + item.name + ' order (' + planned.orderId + ', ' + planned.quantity + ' ' + item.unit +
      ') by ' + cutQuantity + ' ' + item.unit + ': ' + excessUnits + ' ' + item.unit + ' above what the ' +
      waste.totals.sessionsScheduled + ' scheduled sessions consume' +
      (expiringUnits > 0 ? ', and ' + expiringUnits + ' ' + item.unit + ' expiring before use' : '') +
      '. Re-simulation over ' + proofDays + ' days: ' + baseline.totalAtRisk + ' -> ' + after.totalAtRisk +
      ' sessions at risk.',
    idempotencyKey,
    status: 'draft',
    atRiskBefore: baseline.totalAtRisk,
    atRiskAfter: after.totalAtRisk,
    createdAt: nowIso,
    kind: 'reduction',
    ...(branchId ? { branchId } : {}),
    plannedOrderId: planned.orderId,
    proof: {
      cutQuantity,
      remainingQuantity: round2(planned.quantity - cutQuantity),
      excessUnits,
      expiringUnits,
      moneyFreed: round2(cutQuantity * item.referenceUnitPrice),
      horizonDays: proofDays,
      atRiskBefore: baseline.totalAtRisk,
      atRiskAfter: after.totalAtRisk,
      resolved,
    },
    supplier: {
      supplierId: planned.orderId,
      name: 'Planned order ' + planned.orderId,
      unitPrice: item.referenceUnitPrice,
      currency: ds.settings.currency,
      leadTimeDays: 0,
      earliestDelivery: planned.expectedDate,
      feasible: true,
      reliability: 1,
      availableQuantity: planned.quantity,
      rank: 1,
    },
    verification: {
      atRiskBefore: baseline.totalAtRisk,
      atRiskAfter: after.totalAtRisk,
      resolved,
    },
  };
}

/** Units a branch's own schedule consumes of an item between two dates, inclusive. */
export function consumptionBetween(ds: Dataset, branchId: string, itemId: string, from: string, to: string): number {
  return round2(consumptionSlots(ds, branchId, itemId, from, to).reduce((sum, s) => sum + s.units, 0));
}

/** Every date on which a branch runs sessions between two dates, with the units it uses. */
function consumptionSlots(ds: Dataset, branchId: string, itemId: string, from: string, to: string):
  { date: string; units: number }[] {
  const byDate = new Map<string, number>();
  for (const s of ds.sessions) {
    if (s.branchId !== branchId || s.status !== 'scheduled' || s.date < from || s.date > to) continue;
    const units = sessionNeed(ds, s)[itemId] ?? 0;
    byDate.set(s.date, round2((byDate.get(s.date) ?? 0) + units));
  }
  return [...byDate.entries()].map(([date, units]) => ({ date, units: round2(units) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export interface TransferDraft extends ProposalDraft {
  transferProof: TransferProof;
}

/**
 * A transfer proposal: move stock the donor branch holds above what its own
 * sessions need to the branch that is short, instead of buying it.
 *
 * The proof is arithmetic, not a promise:
 *   - the donor must hold the units above its own horizon need (its surplus),
 *   - the units must land before the sessions that need them (transferLeadDays),
 *   - each unit must be used at the recipient on a date at or before its batch
 *     expiry, drawn first-expired-first-out, so a near-expiry batch only travels
 *     if the recipient really consumes it in time,
 *   - and both branches are re-simulated: the recipient's risk must fall and the
 *     donor's must not rise.
 * If the arithmetic cannot be satisfied the proposal is refused, never softened.
 */
export function buildTransferProposal(ds: Dataset, itemId: string, fromBranchId: string, toBranchId: string,
                                     nowIso: string): TransferDraft {
  const item = itemById(ds, itemId);
  const today = ds.now.slice(0, 10);
  const arrival = addDays(today, ds.settings.transferLeadDays);

  const recipientSim = simulate(ds, { branchId: toBranchId });
  const sessionsAtRisk = recipientSim.atRiskByItem[itemId] ?? 0;
  if (sessionsAtRisk <= 0) {
    throw new Error('No projected shortage of ' + item.name + ' at ' + toBranchId + ': nothing to transfer.');
  }
  const shortfall = round2(recipientSim.atRiskNeedByItem[itemId] ?? 0);

  const donorSim = simulate(ds, { branchId: fromBranchId });
  const donorNeed = consumptionBetween(ds, fromBranchId, itemId, today, donorSim.horizonEnd);
  const donorBatches = ds.batches
    .filter((b) => b.branchId === fromBranchId && b.itemId === itemId && b.remaining > 0 &&
      b.received <= arrival && b.expiry >= arrival)
    .slice()
    .sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.batchId < b.batchId ? -1 : 1));
  const donorOnHand = round2(donorBatches.reduce((sum, b) => sum + b.remaining, 0));
  const donorSurplus = round2(Math.max(0, donorOnHand - donorNeed));
  if (donorSurplus <= 0) {
    throw new Error(fromBranchId + ' holds no ' + item.name + ' above what its own sessions need: nothing to send.');
  }

  // Draw first-expired-first-out, only where the recipient consumes the units on a
  // date at or before the batch expiry.
  const slots = consumptionSlots(ds, toBranchId, itemId, arrival, recipientSim.horizonEnd);
  const stock = new Map(donorBatches.map((b) => [b.batchId, b.remaining]));
  const drawn = new Map<string, number>();
  let toSend = round2(Math.min(shortfall, donorSurplus));
  const quantityPlanned = toSend;
  for (const slot of slots) {
    if (toSend <= 0) break;
    let slotNeed = slot.units;
    for (const batch of donorBatches) {
      if (toSend <= 0 || slotNeed <= 0) break;
      if (batch.expiry < slot.date) continue;
      const available = stock.get(batch.batchId) ?? 0;
      if (available <= 0) continue;
      const take = round2(Math.min(available, slotNeed, toSend));
      if (take <= 0) continue;
      stock.set(batch.batchId, round2(available - take));
      drawn.set(batch.batchId, round2((drawn.get(batch.batchId) ?? 0) + take));
      slotNeed = round2(slotNeed - take);
      toSend = round2(toSend - take);
    }
  }
  const quantity = round2(quantityPlanned - toSend);
  if (quantity <= 0) {
    throw new Error('No ' + item.name + ' at ' + fromBranchId + ' can be used at ' + toBranchId +
      ' before it expires: the transfer would only move an expiry date.');
  }

  const batches = donorBatches
    .filter((b) => (drawn.get(b.batchId) ?? 0) > 0)
    .map((b) => ({ batchId: b.batchId, quantity: drawn.get(b.batchId)!, expiry: b.expiry }));

  // The last date the transferred units are actually consumed at the recipient.
  let left = quantity;
  let lastUsedDate = arrival;
  for (const slot of slots) {
    if (left <= 0) break;
    const use = Math.min(slot.units, left);
    left = round2(left - use);
    lastUsedDate = slot.date;
  }

  const recipientAfter = simulate(ds, {
    branchId: toBranchId,
    extraDeliveries: [{ itemId, quantity, date: arrival, label: 'TRANSFER' }],
  });
  const donorAfter = simulate(ds, { branchId: fromBranchId, stockReduction: [{ itemId, quantity }] });
  if (donorAfter.totalAtRisk > donorSim.totalAtRisk) {
    throw new Error('Sending ' + quantity + ' ' + item.unit + ' of ' + item.name + ' would put ' +
      (donorAfter.totalAtRisk - donorSim.totalAtRisk) + ' session(s) at risk at ' + fromBranchId + ': refused.');
  }
  if (recipientAfter.atRiskByItem[itemId] !== undefined &&
      (recipientAfter.atRiskByItem[itemId] ?? 0) >= sessionsAtRisk) {
    throw new Error('The transfer does not reduce the shortage of ' + item.name + ' at ' + toBranchId + ': refused.');
  }

  const earliestExpiry = batches.reduce((min, b) => (b.expiry < min ? b.expiry : min), batches[0].expiry);
  const idempotencyKey = ['TRANSFER', itemId, fromBranchId, toBranchId, quantity].join('|');
  const fromName = ds.branches.find((b) => b.branchId === fromBranchId)?.name ?? fromBranchId;
  const toName = ds.branches.find((b) => b.branchId === toBranchId)?.name ?? toBranchId;

  return {
    proposalId: 'PROP-' + idempotencyKey.replace(/\|/g, '-'),
    itemId,
    supplierId: fromBranchId,
    quantity,
    requiredBy: recipientSim.firstRiskDate ?? today,
    expectedDelivery: arrival,
    reason:
      'Move ' + quantity + ' ' + item.unit + ' of ' + item.name + ' from ' + fromName + ' to ' + toName +
      ' instead of buying: ' + fromName + ' holds ' + donorSurplus + ' ' + item.unit + ' above what its own ' +
      donorSim.totalScheduled + ' sessions need. Arrives ' + arrival + ', used at ' + toName + ' by ' +
      lastUsedDate + ', earliest expiry among the batches sent ' + earliestExpiry + '. Re-simulation: ' +
      sessionsAtRisk + ' -> ' + (recipientAfter.atRiskByItem[itemId] ?? 0) + ' sessions at risk at ' + toName +
      ', and ' + donorSim.totalAtRisk + ' -> ' + donorAfter.totalAtRisk + ' at ' + fromName + '.',
    idempotencyKey,
    status: 'draft',
    atRiskBefore: sessionsAtRisk,
    atRiskAfter: recipientAfter.atRiskByItem[itemId] ?? 0,
    createdAt: nowIso,
    kind: 'transfer',
    fromBranchId,
    toBranchId,
    transferProof: {
      fromBranchId,
      toBranchId,
      itemId,
      donorSurplus,
      quantity,
      batches,
      arrivalDate: arrival,
      lastUsedDate,
      earliestExpiry,
      atRiskBefore: sessionsAtRisk,
      atRiskAfter: recipientAfter.atRiskByItem[itemId] ?? 0,
      donorAtRiskBefore: donorSim.totalAtRisk,
      donorAtRiskAfter: donorAfter.totalAtRisk,
      moneyNotSpent: round2(quantity * item.referenceUnitPrice),
    },
    supplier: {
      supplierId: fromBranchId,
      name: 'Transfer from ' + fromName,
      unitPrice: 0,
      currency: ds.settings.currency,
      leadTimeDays: ds.settings.transferLeadDays,
      earliestDelivery: arrival,
      feasible: true,
      reliability: 1,
      availableQuantity: quantity,
      rank: 1,
    },
    verification: {
      atRiskBefore: sessionsAtRisk,
      atRiskAfter: recipientAfter.atRiskByItem[itemId] ?? 0,
      resolved: (recipientAfter.atRiskByItem[itemId] ?? 0) === 0,
    },
  };
}
