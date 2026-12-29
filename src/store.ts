import { AuditEvent, Dataset, EmailMessage, Proposal, ProposalOrigin, Role, SimulationResult } from './types';
import { buildProposal, buildReductionProposal, buildTransferProposal, ProposalDraft, simulate } from './engine';
import { buildDataset } from './data';
import { openRun, persistAudit, persistEmail, persistProposal } from './persistence';

const APPROVER_ROLES: Role[] = ['pharmacist', 'supervisor'];

/** Actor id used for everything the autonomous scheduled run writes. */
export const AUTOMATION_ACTOR = 'scheduler';

class Store {
  dataset: Dataset = buildDataset();
  proposals: Proposal[] = [];
  audit: AuditEvent[] = [];
  escalations: { reason: string; details: string; at: string }[] = [];
  supplierNotifications: { proposalId: string; channel: string; at: string }[] = [];
  /** Messages to the pharmacist, newest last. Kept here so the UI and audit can show them. */
  outbox: EmailMessage[] = [];
  /**
   * Set by the mailer. Called once, right after a transfer is approved, so the
   * receiving branch's pharmacist is emailed only on the far side of the gate.
   */
  onTransferApproved: ((proposal: Proposal, approvedBy: string) => void) | null = null;
  private seq = 0;
  runId = 'run-' + Date.now().toString(36);

  reset(ds?: Dataset, scenario = 'baseline') {
    this.dataset = ds ?? buildDataset();
    this.proposals = [];
    this.audit = [];
    this.escalations = [];
    this.supplierNotifications = [];
    this.outbox = [];
    this.seq = 0;
    this.runId = 'run-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36);
    openRun(this.runId, scenario);
  }

  now(): string { return this.dataset.now; }

  simulate(): SimulationResult { return simulate(this.dataset); }

  log(actorId: string, actorRole: Role | 'agent', action: string, targetId: string,
      previousStatus: string | null, newStatus: string | null, rationale: string,
      meta?: { automatic?: boolean; trigger?: string }) {
    this.seq++;
    const event: AuditEvent = {
      eventId: 'AUD-' + String(this.seq).padStart(4, '0'),
      actorId, actorRole, action, targetId, previousStatus, newStatus, rationale,
      timestamp: this.now(),
      ...(meta?.automatic ? { automatic: true, trigger: meta.trigger } : {}),
    };
    this.audit.push(event);
    persistAudit(this.runId, event);
  }

  /**
   * Persists a draft the engine built. One place for the duplicate check, the
   * proposal record and the audit line, so a purchase, a cut and a transfer all
   * follow the same rule: it waits for a human, and the run approves nothing.
   */
  persistDraft(draft: ProposalDraft, origin: ProposalOrigin = 'agent'): ProposalDraft {
    const existing = this.proposals.find((p) => p.idempotencyKey === draft.idempotencyKey && p.status !== 'rejected');
    if (existing) {
      this.log('agent', 'agent', 'proposal_duplicate_suppressed', existing.proposalId, existing.status, existing.status,
        'An open proposal with the same requirement already exists; no new proposal created.');
      return { ...(existing as ProposalDraft), supplier: draft.supplier, verification: draft.verification };
    }
    const proposal: Proposal = {
      proposalId: draft.proposalId, itemId: draft.itemId, supplierId: draft.supplierId, quantity: draft.quantity,
      requiredBy: draft.requiredBy, expectedDelivery: draft.expectedDelivery, reason: draft.reason,
      idempotencyKey: draft.idempotencyKey, status: 'pending_approval', atRiskBefore: draft.atRiskBefore,
      atRiskAfter: draft.atRiskAfter, createdAt: draft.createdAt, preparedBy: origin,
      ...(draft.kind ? { kind: draft.kind } : {}),
      ...(draft.branchId ? { branchId: draft.branchId } : {}),
      ...(draft.plannedOrderId ? { plannedOrderId: draft.plannedOrderId } : {}),
      ...(draft.proof ? { proof: draft.proof } : {}),
      ...(draft.fromBranchId ? { fromBranchId: draft.fromBranchId } : {}),
      ...(draft.toBranchId ? { toBranchId: draft.toBranchId } : {}),
      ...(draft.transferProof ? { transferProof: draft.transferProof } : {}),
    };
    this.proposals.push(proposal);
    persistProposal(this.runId, proposal);
    const action = proposal.kind === 'reduction' ? 'reduction_proposed'
      : proposal.kind === 'transfer' ? 'transfer_proposed'
      : 'proposal_created';
    this.log(origin === 'automation' ? AUTOMATION_ACTOR : 'agent', 'agent', action,
      proposal.proposalId, null, 'pending_approval',
      (origin === 'automation' ? 'Prepared by the automatic scheduled run. ' : '') + draft.reason,
      origin === 'automation' ? { automatic: true, trigger: 'schedule' } : undefined);
    return { ...proposal, supplier: draft.supplier, verification: draft.verification };
  }

  propose(itemId: string, supplierId: string, origin: ProposalOrigin = 'agent', branchId?: string): ProposalDraft {
    return this.persistDraft(buildProposal(this.dataset, itemId, supplierId, this.now(), branchId), origin);
  }

  /**
   * A reduction proposal: cut the next planned order for an item the center already
   * holds too much of. Same gate, same audit, same rule that only a human approves.
   */
  proposeReduction(itemId: string, origin: ProposalOrigin = 'agent', branchId?: string): ProposalDraft {
    return this.persistDraft(buildReductionProposal(this.dataset, itemId, this.now(), 30, branchId), origin);
  }

  /**
   * A transfer proposal: move stock from a branch that holds it above its own need
   * to the branch that is short. Same gate as the other two: a human approves it,
   * and approving it records a simulated transfer, nothing leaves the building.
   */
  proposeTransfer(itemId: string, fromBranchId: string, toBranchId: string,
                  origin: ProposalOrigin = 'agent'): ProposalDraft {
    return this.persistDraft(
      buildTransferProposal(this.dataset, itemId, fromBranchId, toBranchId, this.now()), origin);
  }

  /** Records a message to the pharmacist and writes it through to the durable copy. */
  queueEmail(email: EmailMessage): void {
    this.outbox.push(email);
    persistEmail(this.runId, email);
  }

  /** Human-only action. Never exposed to the model as a tool. */
  approve(actor: { userId: string; role: Role }, proposalId: string): { ok: boolean; message: string } {
    const proposal = this.proposals.find((p) => p.proposalId === proposalId);
    if (!proposal) return { ok: false, message: 'Proposal not found.' };
    if (!APPROVER_ROLES.includes(actor.role)) {
      this.log(actor.userId, actor.role, 'approval_denied', proposalId, proposal.status, proposal.status,
        'Role ' + actor.role + ' is not authorised to approve purchase orders.');
      return { ok: false, message: 'Denied: role ' + actor.role + ' cannot approve purchase orders. Attempt logged.' };
    }
    if (proposal.status !== 'pending_approval') {
      return { ok: false, message: 'Proposal is ' + proposal.status + ', not pending approval.' };
    }
    proposal.status = 'approved';
    persistProposal(this.runId, proposal);
    const isCut = proposal.kind === 'reduction';
    const isTransfer = proposal.kind === 'transfer';
    this.log(actor.userId, actor.role, 'proposal_approved', proposalId, 'pending_approval', 'approved',
      'Approved by ' + actor.userId + ' (' + actor.role + ').' +
      (isCut ? ' Order cut approved: the planned order is reduced, nothing is ordered.'
        : isTransfer ? ' Transfer approved: ' + proposal.quantity + ' unit(s) of ' + proposal.itemId +
          ' move from ' + proposal.fromBranchId + ' to ' + proposal.toBranchId + ' in the record.' : ''));
    // The approval is on the record before anything goes to the other branch.
    if (isTransfer && this.onTransferApproved) {
      this.onTransferApproved(proposal, actor.userId + ' (' + actor.role + ')');
    }
    this.supplierNotifications.push({ proposalId, channel: 'simulated_email', at: this.now() });
    this.log('system', 'agent', 'supplier_notification_simulated', proposalId, null, 'sent_simulated',
      isCut
        ? 'Simulated order change only: the planned order was reduced in the record. No external transmission.'
        : isTransfer
          ? 'Simulated transfer only: stock moved between branches in the record. No external transmission.'
          : 'Simulated supplier notification only. No external transmission.');
    return {
      ok: true,
      message: 'Approved by ' + actor.userId + '.' +
        (isCut ? ' Order cut recorded. Order change simulated.'
          : isTransfer ? ' Transfer recorded between branches. Movement simulated.'
          : ' Supplier notification simulated.'),
    };
  }

  reject(actor: { userId: string; role: Role }, proposalId: string, reason: string) {
    const proposal = this.proposals.find((p) => p.proposalId === proposalId);
    if (!proposal) return { ok: false, message: 'Proposal not found.' };
    proposal.status = 'rejected';
    persistProposal(this.runId, proposal);
    this.log(actor.userId, actor.role, 'proposal_rejected', proposalId, 'pending_approval', 'rejected', reason);
    return { ok: true, message: 'Rejected.' };
  }

  escalate(reason: string, details: string, meta?: { automatic?: boolean; trigger?: string }) {
    this.escalations.push({ reason, details, at: this.now() });
    this.log(meta?.automatic ? AUTOMATION_ACTOR : 'agent', 'agent', 'escalated_to_human',
      'ESC-' + this.escalations.length, null, 'open',
      details ? reason + ' ' + details : reason, meta);
  }
}

export const store = new Store();
