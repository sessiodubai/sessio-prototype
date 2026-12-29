import { Dataset, Proposal } from './types';

/**
 * The dataset as it stands once the pharmacist has approved something.
 *
 * Approving is the only thing that moves stock, and it moves exactly what the
 * approved decision says: a transfer takes units off the donor branch's shelf
 * and lands them at the receiving branch on the arrival date, a purchase adds a
 * confirmed delivery, and a cut takes units off the planned order. With nothing
 * approved the dataset comes back untouched, so a fresh load is unchanged.
 */
export function withApprovedDecisions(ds: Dataset, proposals: Proposal[]): Dataset {
  const approved = proposals.filter((p) => p.status === 'approved');
  if (approved.length === 0) return ds;

  const next: Dataset = {
    ...ds,
    batches: ds.batches.map((b) => ({ ...b })),
    orders: ds.orders.map((o) => ({ ...o })),
  };

  for (const p of approved) {
    if (p.kind === 'transfer') applyTransfer(next, p);
    else if (p.kind === 'reduction') applyCut(next, p);
    else applyPurchase(next, p);
  }
  return next;
}

/** Move the units out of the donor's shelf, first-expired-first-out, and land them at the receiver. */
function applyTransfer(ds: Dataset, p: Proposal): void {
  const from = p.fromBranchId;
  const to = p.toBranchId;
  if (!from || !to) return;

  const donor = ds.batches
    .filter((b) => b.branchId === from && b.itemId === p.itemId && b.remaining > 0)
    .sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0));

  let left = p.quantity;
  let moved = 0;
  let earliest = '';
  for (const b of donor) {
    if (left <= 0) break;
    const take = Math.min(b.remaining, left);
    b.remaining -= take;
    left -= take;
    moved += take;
    if (!earliest || b.expiry < earliest) earliest = b.expiry;
  }
  if (moved <= 0) return;

  ds.batches.push({
    batchId: 'TR-' + p.proposalId,
    branchId: to,
    itemId: p.itemId,
    quantity: moved,
    remaining: moved,
    expiry: p.transferProof?.earliestExpiry || earliest || p.expectedDelivery,
    received: p.expectedDelivery,
  });
}

/** A purchase becomes a confirmed delivery the projection can count on. */
function applyPurchase(ds: Dataset, p: Proposal): void {
  if (!p.branchId) return;
  ds.orders.push({
    orderId: 'PO-' + p.proposalId,
    branchId: p.branchId,
    supplierId: p.supplierId,
    itemId: p.itemId,
    quantity: p.quantity,
    expectedDate: p.expectedDelivery,
    status: 'approved',
  });
}

/** A cut takes the units off the planned order, and cancels it when nothing is left. */
function applyCut(ds: Dataset, p: Proposal): void {
  const orderId = p.plannedOrderId || p.supplierId;
  const order = ds.orders.find((o) => o.orderId === orderId);
  if (!order) return;
  order.quantity = Math.max(0, order.quantity - p.quantity);
  if (order.quantity === 0) order.status = 'cancelled';
}
