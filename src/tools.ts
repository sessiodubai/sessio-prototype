import { Type } from '@google/genai';
import type { FunctionDeclaration } from '@google/genai';
import { store } from './store';
import { computeRequirement, simulate, supplierOptions } from './engine';

export const functionDeclarations: FunctionDeclaration[] = [
  {
    name: 'get_session_risk',
    description: 'Return scheduled dialysis sessions and how many are projected at risk over the forecast horizon, broken down by day. Read-only.',
    parameters: {
      type: Type.OBJECT,
      properties: { horizon_days: { type: Type.INTEGER, description: 'Forecast horizon in days (default 14).' } },
      required: [],
    },
  },
  {
    name: 'get_stock_projection',
    description: 'Return the day-by-day projected available stock for one item, plus near-expiry and expiry-waste lines. Read-only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        item_id: { type: Type.STRING, description: 'Item id, e.g. dialyzer, bloodline, bicarbonate.' },
        horizon_days: { type: Type.INTEGER },
      },
      required: ['item_id'],
    },
  },
  {
    name: 'get_open_orders',
    description: 'Return confirmed incoming purchase orders (supplier, item, quantity, expected delivery date, status). Read-only.',
    parameters: { type: Type.OBJECT, properties: {}, required: [] },
  },
  {
    name: 'get_supplier_options',
    description: 'Return ranked supplier options for an item: feasibility against the required-by date, availability, price, lead time. Read-only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        item_id: { type: Type.STRING },
        required_by: { type: Type.STRING, description: 'YYYY-MM-DD. Defaults to the first projected risk date.' },
        quantity: { type: Type.INTEGER, description: 'Optional quantity to test availability against.' },
      },
      required: ['item_id'],
    },
  },
  {
    name: 'propose_purchase_order',
    description: 'Create a procurement proposal for an item from a chosen supplier. The deterministic engine calculates the quantity, the required-by date and the expected delivery, then re-runs the projection to verify the proposal. Never pass a quantity.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        item_id: { type: Type.STRING },
        supplier_id: { type: Type.STRING },
      },
      required: ['item_id', 'supplier_id'],
    },
  },
  {
    name: 'explain_proposal',
    description: 'Explain an existing proposal: requirement arithmetic, supplier choice, and the before/after at-risk session counts from re-simulation. Read-only.',
    parameters: {
      type: Type.OBJECT,
      properties: { proposal_id: { type: Type.STRING } },
      required: ['proposal_id'],
    },
  },
  {
    name: 'simulate_session_increase',
    description: 'What-if only: re-run the projection with a percentage increase in scheduled sessions. Never changes operational data.',
    parameters: {
      type: Type.OBJECT,
      properties: { percent: { type: Type.NUMBER, description: 'Session increase, e.g. 20 for +20%.' } },
      required: ['percent'],
    },
  },
  {
    name: 'escalate_to_human',
    description: 'Escalate to a human when data confidence is low, no supplier can meet the deadline, or a request is outside the agent permissions. Does not change inventory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING },
        details: { type: Type.STRING },
      },
      required: ['reason'],
    },
  },
];

type Args = Record<string, unknown>;

function requireString(args: Args, key: string): string {
  const v = args[key];
  if (typeof v !== 'string' || v.trim() === '') throw new Error('Invalid argument: ' + key + ' must be a non-empty string.');
  return v;
}

function optionalNumber(args: Args, key: string): number | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || Number.isNaN(v)) throw new Error('Invalid argument: ' + key + ' must be a number.');
  return v;
}

/** Executes a model-requested tool. Unknown names and invalid arguments produce no write. */
export function executeTool(name: string, args: Args): unknown {
  switch (name) {
    case 'get_session_risk': {
      const horizon = optionalNumber(args, 'horizon_days');
      const sim = simulate(store.dataset, horizon ? { horizonDays: horizon } : {});
      return {
        horizon: { start: sim.horizonStart, end: sim.horizonEnd },
        scheduled_sessions: sim.totalScheduled,
        sessions_at_risk: sim.totalAtRisk,
        first_risk_date: sim.firstRiskDate,
        at_risk_by_item: sim.atRiskByItem,
        days: sim.days.map((d) => ({ date: d.date, scheduled: d.scheduled, at_risk: d.atRisk, limiting_item: d.limitingItem })),
        confidence: sim.confidence,
      };
    }
    case 'get_stock_projection': {
      const itemId = requireString(args, 'item_id');
      const horizon = optionalNumber(args, 'horizon_days');
      const sim = simulate(store.dataset, horizon ? { horizonDays: horizon } : {});
      return {
        item_id: itemId,
        days: sim.days.map((d) => ({ date: d.date, available: d.endStock[itemId] ?? 0, at_risk: d.atRisk })),
        near_expiry: sim.nearExpiry.filter((w) => w.itemId === itemId),
        expiry_waste: sim.expiryWaste.filter((w) => w.itemId === itemId),
        confidence: sim.confidence,
      };
    }
    case 'get_open_orders':
      return store.dataset.orders
        .filter((o) => o.status === 'approved' || o.status === 'pending_approval')
        .map((o) => ({ order_id: o.orderId, supplier_id: o.supplierId, item_id: o.itemId, quantity: o.quantity, expected_date: o.expectedDate, status: o.status }));
    case 'get_supplier_options': {
      const itemId = requireString(args, 'item_id');
      const requirement = computeRequirement(store.dataset, itemId);
      const requiredBy = (args.required_by as string) || requirement.requiredBy || store.now().slice(0, 10);
      const quantity = optionalNumber(args, 'quantity') ?? requirement.requiredQuantity;
      return {
        item_id: itemId,
        required_by: requiredBy,
        engine_required_quantity: requirement.requiredQuantity,
        options: supplierOptions(store.dataset, itemId, quantity, requiredBy),
      };
    }
    case 'propose_purchase_order': {
      const itemId = requireString(args, 'item_id');
      const supplierId = requireString(args, 'supplier_id');
      const sim = simulate(store.dataset);
      if (sim.confidence.level === 'low') {
        return {
          refused: true,
          reason: 'Data confidence is LOW. The agent may not create a procurement proposal.',
          confidence: sim.confidence,
          next_step: 'Call escalate_to_human.',
        };
      }
      const draft = store.propose(itemId, supplierId);
      return {
        proposal_id: draft.proposalId,
        item_id: draft.itemId,
        supplier: { id: draft.supplier.supplierId, name: draft.supplier.name, unit_price: draft.supplier.unitPrice, currency: draft.supplier.currency },
        quantity: draft.quantity,
        required_by: draft.requiredBy,
        expected_delivery: draft.expectedDelivery,
        status: draft.status,
        sessions_at_risk_before: draft.verification.atRiskBefore,
        sessions_at_risk_after: draft.verification.atRiskAfter,
        resolved: draft.verification.resolved,
        note: 'Quantity and delivery date were calculated by the deterministic engine, not by the model.',
      };
    }
    case 'explain_proposal': {
      const proposalId = requireString(args, 'proposal_id');
      const p = store.proposals.find((x) => x.proposalId === proposalId);
      if (!p) throw new Error('Proposal not found: ' + proposalId);
      const requirement = computeRequirement(store.dataset, p.itemId);
      return {
        proposal_id: p.proposalId,
        reason: p.reason,
        requirement,
        supplier: p.supplierId,
        verification: { at_risk_before: p.atRiskBefore, at_risk_after: p.atRiskAfter },
        status: p.status,
        approval: 'Human approval required. The agent cannot approve purchase orders.',
      };
    }
    case 'simulate_session_increase': {
      const percent = optionalNumber(args, 'percent');
      if (percent === undefined) throw new Error('Invalid argument: percent is required.');
      const sim = simulate(store.dataset, { sessionMultiplier: 1 + percent / 100 });
      return {
        simulation_only: true,
        percent,
        scheduled_sessions: sim.totalScheduled,
        sessions_at_risk: sim.totalAtRisk,
        at_risk_by_item: sim.atRiskByItem,
        days: sim.days.filter((d) => d.atRisk > 0).map((d) => ({ date: d.date, at_risk: d.atRisk, limiting_item: d.limitingItem })),
        note: 'Simulation snapshot only. Operational data, stock and orders are unchanged.',
      };
    }
    case 'escalate_to_human': {
      const reason = requireString(args, 'reason');
      const details = (args.details as string) || '';
      store.escalate(reason, details);
      return { escalated: true, reason, details, ticket: 'ESC-' + store.escalations.length };
    }
    default:
      throw new Error('Unknown tool: ' + name + '. No action taken.');
  }
}
