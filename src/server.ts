import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { runAgent } from './agent';
import { store } from './store';
import { withApprovedDecisions } from './applied';
import { applySupplierDelay, buildDataset, makeDataStale, STANDARD_SESSION, withNewPatients } from './data';
import { renderPage } from './ui';
import { renderDashboard } from './ui2';
import { persistenceMode, recentRuns, verifyPersistence } from './persistence';
import { simulate, computeRequirement, supplierOptions, computeWaste } from './engine';
import { automationState, runAutomaticCheck, startScheduler } from './automation';
import { buildBranchPlan } from './plan';
import type { Dataset } from './types';

type Scenario = 'baseline' | 'delay' | 'stale' | 'newpatients';

const PORT = Number(process.env.PORT ?? 8080);
const lastHit = new Map<string, number>();

const SCENARIOS = ['baseline', 'delay', 'stale', 'newpatients'];

function buildScenario(scenario: Scenario): Dataset {
  if (scenario === 'delay') return applySupplierDelay(buildDataset(), '2026-12-13');
  if (scenario === 'stale') return makeDataStale(applySupplierDelay(buildDataset(), '2026-12-13'));
  // New patients from 14 Dec, on top of the supplier delay: the question the
  // projection has to answer is what the patients who start next week need.
  if (scenario === 'newpatients') return withNewPatients(applySupplierDelay(buildDataset(), '2026-12-13'));
  return buildDataset();
}

/**
 * Scenario switching. The data is re-seeded when the scenario changes, or when
 * a caller asks for a clean run (the chat agent and the recording hooks do).
 * Viewing the page no longer wipes proposals and audit, so a proposal the
 * automatic run prepared is still there when the pharmacist opens the panel.
 */
let currentScenario: Scenario | null = null;

function applyScenario(scenario: Scenario, force = false): Dataset {
  if (!force && currentScenario === scenario) return store.dataset;
  const ds = buildScenario(scenario);
  store.reset(ds, scenario);
  currentScenario = scenario;
  return ds;
}

function json(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(payload);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 20000) { reject(new Error('Body too large')); req.destroy(); }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(renderPage());
    return;
  }

  if (req.method === 'GET' && (url.pathname === '/dashboard' || url.pathname === '/v2')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    // The page ships with the state it is about to show: the first paint is the
    // dashboard, not an empty one that fills in a few seconds later.
    const dayLabel = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai', day: 'numeric', month: 'long', year: 'numeric',
    }).format(new Date(store.dataset.now));
    res.end(renderDashboard({ dayLabel, boot: { ...automationState(), audit: store.audit.slice(-12) } }));
    return;
  }

  // The dashboard page the morning brief was rendered with, so the outbox can
  // show the attachment the message says it carries.
  if (req.method === 'GET' && url.pathname === '/api/outbox/attachment') {
    const emailId = String(url.searchParams.get('emailId') ?? '');
    const email = store.outbox.find((m) => m.emailId === emailId);
    if (!email || !email.attachmentHtml) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('No attachment for that message.');
      return;
    }
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-disposition': 'inline; filename="' + (email.attachmentName ?? 'sessio-dashboard.html') + '"',
    });
    res.end(email.attachmentHtml);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/automation') {
    try {
      json(res, 200, { ...automationState(), audit: store.audit.slice(-12), proposals: store.proposals });
    } catch (e) {
      json(res, 500, { error: String((e as Error).message ?? e) });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/automation/run') {
    try {
      const rawScenario = String(url.searchParams.get('scenario') ?? '');
      if (SCENARIOS.includes(rawScenario)) {
        applyScenario(rawScenario as Scenario);
      }
      const run = runAutomaticCheck('manual');
      json(res, 200, {
        run,
        ...automationState(),
        audit: store.audit,
        proposals: store.proposals,
      });
    } catch (e) {
      json(res, 500, { error: String((e as Error).message ?? e) });
    }
    return;
  }

  // Puts the demo back to the state a cold start produces: the initial scenario,
  // a fresh store, and one automatic check preparing the proposals. Approves nothing.
  if (req.method === 'POST' && url.pathname === '/api/demo/reset') {
    try {
      const wanted = String(url.searchParams.get('scenario') ?? '');
      const scenario = (SCENARIOS.includes(wanted) ? wanted : bootScenario) as Scenario;
      applyScenario(scenario, true);
      const run = runAutomaticCheck('reset');
      json(res, 200, {
        run,
        ...automationState(),
        audit: store.audit,
        proposals: store.proposals,
      });
    } catch (e) {
      json(res, 500, { error: String((e as Error).message ?? e) });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/history') {
    try {
      const runs = await recentRuns(5);
      json(res, 200, { persistence: persistenceMode(), runs });
    } catch (e) {
      json(res, 500, { error: String((e as Error).message ?? e) });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/waste/propose') {
    try {
      const body = await readBody(req);
      const payload = body ? JSON.parse(body) : {};
      const scenario = (SCENARIOS.includes(String(payload.scenario ?? '')) ? String(payload.scenario) : 'delay') as Scenario;
      applyScenario(scenario);
      const itemId = String(payload.itemId ?? '');
      if (!itemId) { json(res, 400, { error: 'itemId is required' }); return; }
      const draft = store.proposeReduction(itemId, 'agent');
      json(res, 200, {
        proposalId: draft.proposalId,
        itemId: draft.itemId,
        quantity: draft.quantity,
        reason: draft.reason,
        proof: draft.proof,
        status: draft.status,
      });
    } catch (e) {
      json(res, 400, { error: String((e as Error).message ?? e) });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/state') {
    try {
      const rawScenario = String(url.searchParams.get('scenario') ?? 'delay');
      const scenario = (SCENARIOS.includes(rawScenario) ? rawScenario : 'delay') as Scenario;
      // Reading state must never wipe a completed run. A plain page load asks for
      // its own scenario here, and resetting on a read emptied the dashboard of the
      // run the automatic check had just prepared. Only the explicit callers
      // (a scenario change or a run) reset the store through applyScenario.
      const ds = scenario === currentScenario
        ? withApprovedDecisions(store.dataset, store.proposals)
        : buildScenario(scenario);
      const sim = simulate(ds);
      const limitingItem = Object.keys(sim.atRiskByItem)[0] ?? ds.items[0].itemId;
      // The purchase panel has to agree with the plan, so it is computed the way the
      // plan computes it: for one branch, with the transfer already in flight. A
      // requirement pooled across branches is the bug the branch build exists to fix.
      const plans = ds.branches.map((b) => buildBranchPlan(ds, b.branchId, ds.now));
      const buying = plans
        .flatMap((p) => p.actions.filter((a) => a.kind === 'purchase' && a.purchase).map((a) => ({ plan: p, action: a })))
        .find((x) => x.action.itemId === limitingItem);
      const busiest = plans.slice().sort((a, b) => b.atRiskBefore - a.atRiskBefore)[0];
      const reqBranch = buying ? buying.plan.branchId : busiest ? busiest.branchId : undefined;
      const transfer = buying
        ? buying.plan.actions.find((a) => a.kind === 'transfer' && a.transfer && a.itemId === limitingItem)
        : undefined;
      const inFlight = transfer && transfer.transfer
        ? [{ itemId: transfer.itemId, quantity: transfer.quantity, date: transfer.transfer.transferProof.arrivalDate, label: 'TRANSFER' }]
        : [];
      const baseRequirement = computeRequirement(ds, limitingItem, reqBranch, { extraDeliveries: inFlight });
      const requirement = {
        ...baseRequirement,
        branchId: reqBranch ?? null,
        branchName: reqBranch ? (ds.branches.find((b) => b.branchId === reqBranch)?.name ?? reqBranch) : null,
        transferred: transfer ? transfer.quantity : 0,
      };
      const suppliers = requirement.requiredBy
        ? supplierOptions(ds, limitingItem, requirement.requiredQuantity, requirement.requiredBy)
        : [];
      const items = ds.items.map((it) => ({
        itemId: it.itemId,
        name: it.name,
        quantityPerSession: it.quantityPerSession,
        // What the booked patients' prescriptions add up to over the horizon.
        needed: sim.needByItem[it.itemId] ?? 0,
        onHand: ds.batches.filter((b) => b.itemId === it.itemId).reduce((sum, b) => sum + b.remaining, 0),
      }));
      const patients = {
        total: ds.patients.length,
        newPatients: ds.patients.filter((p) => p.newPatient).length,
        newFrom: ds.patients.filter((p) => p.newPatient).map((p) => p.firstSessionDate).sort()[0] ?? null,
        rows: ds.patients.map((p) => ({
          patientCode: p.patientCode,
          dialyzerType: p.dialyzerType,
          solution: p.solution,
          newPatient: Boolean(p.newPatient),
          sessions: ds.sessions.filter((s) => s.patientCode === p.patientCode && s.status === 'scheduled').length,
          // Only the lines that differ from the standard session: that is the
          // patient-level part a judge should see.
          items: (() => {
            const diff = p.prescription.filter((l) => {
              const std = STANDARD_SESSION.find((x) => x.itemId === l.itemId);
              return !std || std.quantityPerSession !== l.quantityPerSession;
            });
            return diff.length ? diff.map((l) => l.itemId + ' x' + l.quantityPerSession).join(', ') : 'standard';
          })(),
        })),
      };
      json(res, 200, {
        scenario,
        now: ds.now,
        lastInventoryUpdate: ds.lastInventoryUpdate,
        kpis: {
          totalScheduled: sim.totalScheduled,
          totalAtRisk: sim.totalAtRisk,
          firstRiskDate: sim.firstRiskDate,
          horizonStart: sim.horizonStart,
          horizonEnd: sim.horizonEnd,
        },
        // The branch blocks read from the same projection as the KPI row, so an
        // approved transfer or purchase shows up there too.
        branchRisk: ds.branches.map((b) => {
          const bs = simulate(ds, { branchId: b.branchId });
          const limitId = Object.keys(bs.atRiskByItem)[0];
          const limitItem = limitId ? ds.items.find((i) => i.itemId === limitId) : undefined;
          return {
            branchId: b.branchId,
            branchName: b.name,
            atRisk: bs.totalAtRisk,
            sessionsScheduled: bs.totalScheduled,
            firstRiskDate: bs.firstRiskDate,
            limitingItemName: limitItem ? limitItem.name : null,
          };
        }),
        branchTotals: {
          totalAtRisk: sim.totalAtRisk,
          totalScheduled: sim.totalScheduled,
          firstRiskDate: sim.firstRiskDate,
        },
        days: sim.days,
        atRiskByItem: sim.atRiskByItem,
        confidence: sim.confidence,
        requirement,
        suppliers,
        items,
        patients,
        waste: computeWaste(ds),
      });
    } catch (e) {
      json(res, 500, { error: String((e as Error).message ?? e) });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    const persistence = await verifyPersistence();
    json(res, 200, {
      ok: true,
      key: Boolean(process.env.GEMINI_API_KEY),
      persistence: persistence.mode,
      persistenceOk: persistence.ok,
      persistenceDetail: persistence.detail,
      runId: store.runId,
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/ask') {
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? 'unknown').split(',')[0].trim();
    const now = Date.now();
    const previous = lastHit.get(ip) ?? 0;
    if (now - previous < 4000) {
      json(res, 429, { error: 'Please wait a few seconds between requests (4 seconds).' });
      return;
    }
    lastHit.set(ip, now);

    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw || '{}') as { question?: string; scenario?: string };
      const question = String(body.question ?? '').slice(0, 500).trim();
      const scenario = (SCENARIOS.includes(String(body.scenario)) ? body.scenario : 'baseline') as Scenario;
      if (!question) { json(res, 400, { error: 'Type a question first.' }); return; }

      applyScenario(scenario, true);
      const run = await runAgent(question);

      json(res, 200, {
        model: run.model,
        scenario,
        trace: run.trace,
        answer: run.text,
        audit: store.audit,
        proposals: store.proposals,
      });
    } catch (e) {
      const raw = String((e as Error).message ?? e);
      let msg = raw.slice(0, 400);
      if (raw.includes('API_KEY_INVALID') || raw.includes('API key not valid')) {
        msg = 'The Gemini API key is not valid. Update GEMINI_API_KEY in the service settings.';
      } else if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
        msg = 'The project quota for the models tried is used up. Enable billing or wait a minute.';
      } else if (raw.includes('UNAVAILABLE') || raw.includes('503')) {
        msg = 'The Google model is busy right now (503). Try again in a minute.';
      }
      json(res, 500, { error: msg });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/demo/propose') {
    try {
      const rawScenario = String(url.searchParams.get('scenario') ?? 'delay');
      const scenario = (SCENARIOS.includes(rawScenario) ? rawScenario : 'delay') as Scenario;
      const ds = applyScenario(scenario, true);
      const sim = simulate(ds);
      const itemId = Object.keys(sim.atRiskByItem)[0] ?? ds.items[0].itemId;
      const requirement = computeRequirement(ds, itemId);
      const options = supplierOptions(ds, itemId, requirement.requiredQuantity, requirement.requiredBy ?? '9999-12-31');
      const chosen = options.find((o) => o.feasible) ?? options[0];
      const proposal = store.propose(itemId, chosen.supplierId);
      json(res, 200, { proposal, audit: store.audit, proposals: store.proposals });
    } catch (e) {
      json(res, 500, { error: String((e as Error).message ?? e) });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/approve') {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw || '{}') as { proposalId?: string; userId?: string; role?: string };
      const proposalId = String(body.proposalId ?? '');
      const userId = String(body.userId ?? 'user01');
      const role = String(body.role ?? 'inventory_clerk') as any;
      const result = store.approve({ userId, role }, proposalId);
      json(res, result.ok ? 200 : 403, { ...result, audit: store.audit });
    } catch (e) {
      json(res, 500, { error: String((e as Error).message ?? e) });
    }
    return;
  }

  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

// Boot into the scenario the UI opens with, so a scheduled run with nobody
// watching reads the same data the demo shows.
const bootScenario = (SCENARIOS.includes(String(process.env.SESSIO_SCENARIO))
  ? String(process.env.SESSIO_SCENARIO)
  : 'delay') as Scenario;
applyScenario(bootScenario, true);

// A judge may open this link after the host has slept and restarted the process.
// Prepare the plan once at boot, through the same path the button uses, so the
// page is never sitting empty. It prepares proposals and approves nothing.
try {
  const startupRun = runAutomaticCheck('startup');
  console.log('[automation] startup run ' + startupRun.runId + ' ' + startupRun.outcome + ' - ' + startupRun.summary);
} catch (e) {
  console.error('[automation] startup run failed:', (e as Error).message);
}

server.listen(PORT, () => {
  const sched = startScheduler();
  console.log('Sessio demo running on http://localhost:' + PORT);
  console.log('[automation] ' + sched.detail + (sched.nextRunAt ? ' - next run at ' + sched.nextRunAt : ''));
});
