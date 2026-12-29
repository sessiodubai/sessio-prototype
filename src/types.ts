export type Role = 'pharmacist' | 'supervisor' | 'procurement_officer' | 'inventory_clerk' | 'admin';

export interface Item {
  itemId: string;
  name: string;
  unit: string;
  quantityPerSession: number;
  safetyDays: number;
  shelfLifeDays: number;
  minimumStock: number;
  reorderPoint: number;
  /**
   * Synthetic reference price, in the dataset currency. Used only to express
   * stock in money in the waste view. It is not a purchase price and not a cost.
   */
  referenceUnitPrice: number;
}

/** One physical site of the center. Each holds its own stock and runs its own sessions. */
export interface Branch {
  branchId: string;
  name: string;
  city: string;
  /** The pharmacist who receives stock at this branch. */
  pharmacistName?: string;
  pharmacistEmail?: string;
}

export interface Batch {
  batchId: string;
  /** The branch that physically holds this batch. */
  branchId: string;
  itemId: string;
  quantity: number;
  remaining: number;
  expiry: string; // YYYY-MM-DD
  received: string; // YYYY-MM-DD
}

export interface DialysisSession {
  sessionId: string;
  /** The branch this session runs at. */
  branchId: string;
  patientCode: string;
  date: string;
  shift: number;
  status: 'scheduled' | 'cancelled' | 'completed';
}

/** One line of a patient's prescription: what one session uses of one item. */
export interface PrescriptionLine {
  itemId: string;
  quantityPerSession: number;
}

/**
 * A patient on the center's schedule, with the prescription the nephrologist set.
 * The need for the horizon is the sum over the scheduled sessions of each
 * patient's own items, not a flat number per session.
 */
export interface Patient {
  patientCode: string;
  /** The dialyzer the prescription names (surface area differs by patient). */
  dialyzerType: string;
  /** The dialysate the prescription names. */
  solution: string;
  /** What one session of this patient's uses, item by item. */
  prescription: PrescriptionLine[];
  /** Sessions a week the schedule books for this patient. */
  sessionsPerWeek: number;
  /** The first date this patient is on the schedule. */
  firstSessionDate: string;
  /** True for a patient added to the roster after the usual list. */
  newPatient?: boolean;
}

export interface Supplier {
  supplierId: string;
  name: string;
  leadTimeDays: number;
  reliability: number;
  active: boolean;
  lastVerified: string;
}

export interface SupplierItem {
  supplierId: string;
  itemId: string;
  availableQuantity: number;
  unitPrice: number;
  currency: string;
  lastUpdated: string;
}

export interface PurchaseOrder {
  orderId: string;
  /** The branch the order is delivered to. */
  branchId: string;
  supplierId: string;
  itemId: string;
  quantity: number;
  expectedDate: string;
  status: 'planned' | 'approved' | 'pending_approval' | 'received' | 'cancelled';
}

/** Who prepared a proposal: the chat agent, or the autonomous scheduled run. */
export type ProposalOrigin = 'agent' | 'automation';

export type ProposalKind = 'purchase' | 'reduction' | 'transfer';

/**
 * What a transfer proposal proves before a human sees it: the units exist at the
 * donor above what its own sessions need, they arrive before the sessions that
 * need them, they are used before they expire, and neither branch ends up worse.
 */
export interface TransferProof {
  fromBranchId: string;
  toBranchId: string;
  itemId: string;
  /** Units the donor holds above what its own horizon needs. */
  donorSurplus: number;
  /** Units actually sent: the smaller of the recipient's shortfall and the surplus. */
  quantity: number;
  /** Which donor batches the units come from, first-expired-first-out, with their expiries. */
  batches: { batchId: string; quantity: number; expiry: string }[];
  /** Date the units land at the recipient branch. */
  arrivalDate: string;
  /** The last date the transferred units are actually used at the recipient. */
  lastUsedDate: string;
  /** The earliest expiry among the batches sent: the arithmetic that makes it safe. */
  earliestExpiry: string;
  /** Recipient at-risk sessions before and after the transfer. */
  atRiskBefore: number;
  atRiskAfter: number;
  /** Donor at-risk sessions before and after the transfer: the donor must not lose coverage. */
  donorAtRiskBefore: number;
  donorAtRiskAfter: number;
  /** Money not spent, at the item's reference price. */
  moneyNotSpent: number;
}

/** What a reduction proposal proves before a human sees it. */
export interface ReductionProof {
  /** Units the order is cut by. */
  cutQuantity: number;
  /** The order after the cut. */
  remainingQuantity: number;
  /** Stock on hand above what the scheduled sessions consume, before the cut. */
  excessUnits: number;
  /** Stock that expires before it can be used, before the cut. */
  expiringUnits: number;
  /** Money the cut keeps in the bank, at reference prices. */
  moneyFreed: number;
  /** The longer window the cut was checked against. */
  horizonDays: number;
  atRiskBefore: number;
  atRiskAfter: number;
  resolved: boolean;
}

export interface Proposal {
  proposalId: string;
  itemId: string;
  supplierId: string;
  quantity: number;
  requiredBy: string;
  expectedDelivery: string;
  reason: string;
  idempotencyKey: string;
  status: 'draft' | 'pending_approval' | 'approved' | 'rejected';
  atRiskBefore: number;
  atRiskAfter: number;
  createdAt: string;
  /** 'automation' when the scheduled run prepared it with no human prompt. */
  preparedBy?: ProposalOrigin;
  /** 'purchase' (default) buys stock for a shortage; 'reduction' cuts a planned order. */
  kind?: ProposalKind;
  /** Reduction proposals: the planned order they act on, and the proof behind them. */
  plannedOrderId?: string;
  proof?: ReductionProof;
  /** The branch a purchase or a cut belongs to. */
  branchId?: string;
  /** Transfer proposals: where the stock comes from, where it goes, and the proof. */
  fromBranchId?: string;
  toBranchId?: string;
  transferProof?: TransferProof;
}

export interface AuditEvent {
  eventId: string;
  actorId: string;
  actorRole: Role | 'agent';
  action: string;
  targetId: string;
  previousStatus: string | null;
  newStatus: string | null;
  rationale: string;
  timestamp: string;
  /** True when the event was written by the autonomous scheduled run. */
  automatic?: boolean;
  /** What started the run: 'schedule', 'manual' (button), 'startup' or 'reset'. */
  trigger?: string;
}

/** How an email left the app: a real SMTP server, or the in-app outbox. */
export type EmailDelivery = 'smtp' | 'outbox';

/**
 * 'outbox' is the honest state of the demo build: the message is written and
 * shown, nothing left the machine. 'sending'/'sent'/'failed' only happen when an
 * SMTP server is configured.
 */
export type EmailStatus = 'outbox' | 'sending' | 'sent' | 'failed';

/** One message to the pharmacist, kept in the store so the UI and audit can show it. */
export interface EmailMessage {
  emailId: string;
  to: string;
  toName: string;
  from: string;
  subject: string;
  body: string;
  /** The first proposal this message is about, or null when it is about something else. */
  proposalId: string | null;
  /** Every proposal the message covers: the purchase and/or the order cut. */
  proposalIds?: string[];
  /** One brief per day per set of proposals: a repeated run on the same day is silent. */
  briefKey?: string;
  /**
   * 'brief' is the morning brief to the responsible pharmacist. 'branch' is the
   * note the run sends the receiving branch's pharmacist after a transfer is
   * approved, asking them to confirm they need the stock.
   */
  kind?: 'brief' | 'branch';
  /** The dashboard page the run rendered for this message, attached to it. */
  attachmentName?: string | null;
  attachmentHtml?: string | null;
  runId: string;
  trigger: string;
  /** The dataset's synthetic clock, like the rest of the demo record. */
  createdAt: string;
  delivery: EmailDelivery;
  status: EmailStatus;
  /** Why the message is in this state, in plain words. */
  detail: string;
  /** Real clock, set only when an SMTP server accepted the message. */
  sentAt: string | null;
}

export interface Settings {
  forecastHorizonDays: number;
  safetyDays: number;
  freshnessThresholdHours: number;
  nearExpiryDays: number;
  approvalLimit: number;
  currency: string;
  /** Days a stock transfer takes between branches. */
  transferLeadDays: number;
  /** Days on the shelf after which stock that the horizon does not use is called stagnant. */
  stagnantDays: number;
}

export interface Dataset {
  branches: Branch[];
  items: Item[];
  patients: Patient[];
  batches: Batch[];
  sessions: DialysisSession[];
  suppliers: Supplier[];
  supplierItems: SupplierItem[];
  orders: PurchaseOrder[];
  settings: Settings;
  lastInventoryUpdate: string;
  now: string;
}

export interface DayResult {
  date: string;
  operating: boolean;
  scheduled: number;
  atRisk: number;
  limitingItem: string | null;
  endStock: Record<string, number>;
}

export interface WasteLine {
  itemId: string;
  batchId: string;
  quantity: number;
  expiry: string;
}

/** One batch valued in money, for the waste view. */
export interface WasteRow {
  itemId: string;
  itemName: string;
  unit: string;
  batchId: string;
  quantity: number;
  expiry: string;
  unitPrice: number;
  value: number;
}

/** Stock on hand above what the scheduled sessions consume. */
export interface ExcessRow {
  itemId: string;
  itemName: string;
  unit: string;
  onHand: number;
  /** Sessions scheduled in the horizon x consumption per session. */
  needed: number;
  excess: number;
  unitPrice: number;
  value: number;
}

/**
 * The second half of the frame: money that never buys a session. Every figure
 * is computed by the engine from the projection and the item master.
 */
export interface WasteReport {
  currency: string;
  horizonStart: string;
  horizonEnd: string;
  nearExpiryDays: number;
  /** Batches the projection expects to still be on hand when they expire, inside the horizon. */
  expiringUnused: WasteRow[];
  /** Batches on hand today that expire inside the near-expiry window. */
  expiringSoon: WasteRow[];
  /** Stock above what the scheduled sessions consume. Tied up, not lost. */
  excessStock: ExcessRow[];
  /**
   * Stock received more than settings.stagnantDays ago that the horizon will not
   * use. A separate flag from expiry: nothing is lost here, it is money sitting
   * still. These units are already inside the excess above, never added on top.
   */
  stagnantStock: StagnantRow[];
  totals: {
    /** Value of every batch on hand today, at the reference prices. */
    stockOnHandValue: number;
    expiringUnusedValue: number;
    expiringSoonValue: number;
    excessValue: number;
    expiringUnusedUnits: number;
    excessUnits: number;
    stagnantUnits: number;
    stagnantValue: number;
    /** Sessions scheduled in the horizon, the base of the need calculation. */
    sessionsScheduled: number;
  };
  /** Plain words for what each figure means, so none of them reads as a saving. */
  definitions: { expiringUnused: string; expiringSoon: string; excess: string; stagnant: string };
}

export interface ConfidenceResult {
  level: 'high' | 'medium' | 'low';
  reasons: string[];
}

export interface SimulationResult {
  horizonStart: string;
  horizonEnd: string;
  days: DayResult[];
  totalScheduled: number;
  totalAtRisk: number;
  firstRiskDate: string | null;
  atRiskByItem: Record<string, number>;
  /** Units of each item the scheduled sessions need in the horizon, from the prescriptions. */
  needByItem: Record<string, number>;
  /** Units of each item the at-risk sessions came up short by. */
  atRiskNeedByItem: Record<string, number>;
  /** Units of each batch the horizon consumes, first-expired-first-out. */
  batchUse: Record<string, number>;
  expiryWaste: WasteLine[];
  nearExpiry: WasteLine[];
  confidence: ConfidenceResult;
}

/** Stock that has sat longer than the stagnant threshold and the horizon will not use. */
export interface StagnantRow {
  itemId: string;
  itemName: string;
  unit: string;
  batchId: string;
  /** Units left after the horizon has taken what it uses. */
  quantity: number;
  received: string;
  ageDays: number;
  unitPrice: number;
  value: number;
}
