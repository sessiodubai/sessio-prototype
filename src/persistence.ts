import { getDb, persistenceMode } from './firebase';
import type { AuditEvent, EmailMessage, Proposal } from './types';

export { persistenceMode };

const AUDIT = 'sessio_audit';
const PROPOSALS = 'sessio_proposals';
const RUNS = 'sessio_runs';
const EMAILS = 'sessio_emails';

/**
 * Fire-and-forget write-through. The in-memory store stays the working set;
 * Firestore is the durable copy a restart (or a judge) can read back.
 */
export function persistAudit(runId: string, event: AuditEvent): void {
  const db = getDb();
  if (!db) return;
  db.collection(AUDIT)
    .doc(runId + '_' + event.eventId)
    .set({ ...event, runId, createdAt: new Date().toISOString() })
    .catch((e) => console.error('[firestore] audit write failed:', (e as Error).message));
}

export function persistProposal(runId: string, proposal: Proposal): void {
  const db = getDb();
  if (!db) return;
  db.collection(PROPOSALS)
    .doc(runId + '_' + proposal.proposalId)
    .set({ ...proposal, runId, updatedAt: new Date().toISOString() })
    .catch((e) => console.error('[firestore] proposal write failed:', (e as Error).message));
}

/** Written when the message is queued, and again when delivery resolves. */
export function persistEmail(runId: string, email: EmailMessage): void {
  const db = getDb();
  if (!db) return;
  db.collection(EMAILS)
    .doc(runId + '_' + email.emailId)
    .set({ ...email, runId, updatedAt: new Date().toISOString() })
    .catch((e) => console.error('[firestore] email write failed:', (e as Error).message));
}

export function openRun(runId: string, scenario: string): void {
  const db = getDb();
  if (!db) return;
  db.collection(RUNS)
    .doc(runId)
    .set({ runId, scenario, startedAt: new Date().toISOString() })
    .catch((e) => console.error('[firestore] run write failed:', (e as Error).message));
}

export interface StoredRun {
  runId: string;
  scenario: string;
  startedAt: string;
  audit: AuditEvent[];
  proposals: Proposal[];
}

/** Most recent runs, newest first, each with its audit trail. */
export async function recentRuns(limit = 5): Promise<StoredRun[]> {
  const db = getDb();
  if (!db) return [];
  const runs = await db.collection(RUNS).orderBy('startedAt', 'desc').limit(limit).get();
  const out: StoredRun[] = [];
  for (const doc of runs.docs) {
    const data = doc.data() as { scenario?: string; startedAt?: string };
    const runId = doc.id;
    const [auditSnap, propSnap] = await Promise.all([
      db.collection(AUDIT).where('runId', '==', runId).get(),
      db.collection(PROPOSALS).where('runId', '==', runId).get(),
    ]);
    const audit = auditSnap.docs
      .map((d) => d.data() as AuditEvent)
      .sort((a, b) => a.eventId.localeCompare(b.eventId));
    const proposals = propSnap.docs.map((d) => d.data() as Proposal);
    out.push({ runId, scenario: data.scenario ?? 'unknown', startedAt: data.startedAt ?? '', audit, proposals });
  }
  return out;
}

/** The last run before a restart, so the UI can show history immediately. */
export async function latestRun(): Promise<StoredRun | null> {
  const runs = await recentRuns(1);
  return runs.length ? runs[0] : null;
}

/**
 * Real connectivity check: a read against Firestore forces credential validation.
 * Reports memory mode with the reason when Firestore is not actually usable.
 */
export async function verifyPersistence(): Promise<{ ok: boolean; mode: 'firestore' | 'memory'; detail: string }> {
  const db = getDb();
  if (!db) {
    return {
      ok: false,
      mode: 'memory',
      detail: process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_SERVICE_ACCOUNT_JSON
        ? 'Firestore client could not be created (check the key file).'
        : 'No Firebase key configured, running in memory.',
    };
  }
  try {
    await db.collection(RUNS).limit(1).get();
    return { ok: true, mode: 'firestore', detail: 'Connected to Firestore.' };
  } catch (e) {
    return { ok: false, mode: 'memory', detail: String((e as Error).message ?? e).slice(0, 300) };
  }
}
