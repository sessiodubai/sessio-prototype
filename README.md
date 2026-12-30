# Sessio

Procurement agent for a single dialysis center, built for the Create AI Agents
Championship (Best Business AI Agent). The agent's deterministic calculation owns every
number; a bounded Gemini model calls it as a tool and explains the result.
A human approves every purchase order.

## Run it

Requires Node.js 20 or newer.

```bash
npm install
npm run serve          # http://localhost:8080/dashboard
```

Two pages:

- `/dashboard` - the operations dashboard: risk, the automatic check, the pending
  proposal, the email to the pharmacist, the audit trail.
- `/` - the interactive agent page. It needs `GEMINI_API_KEY`; without a key the
  page loads and the agent call returns an error.

Other commands:

```bash
npm test               # 52 automated tests, no network and no API key
npm run typecheck      # tsc --noEmit
npm run demo           # scenario walkthrough printed to the terminal
npm run agent -- "How many sessions are at risk in the next 14 days?"
npm run export:tools   # regenerate system-instruction.md and tools.json
```

## The automatic run and its interval

The check runs on a timer inside the app process, not from a cron job and not
from a click.

| Variable | Meaning |
| --- | --- |
| `SESSIO_AUTOMATION_AT` | Daily local time, default `07:00`. |
| `SESSIO_AUTOMATION_INTERVAL_MINUTES` | Repeat every N minutes. Used for demos, for example `2`. |
| `SESSIO_AUTOMATION=off` | Disable the timer. |
| `SESSIO_SCENARIO` | Scenario the server boots into: `delay` (default), `baseline`, `stale`. |
| `PORT` | HTTP port, default `8080`. |

The dashboard also has a "Run the automatic check now" button. It calls the same
code path with a different trigger label, so the demo can be shown without
waiting.

The scheduled run never calls the model. `src/automation.ts` imports no Gemini
client and no agent code; it reads the session schedule and the stock, computes
risk with the agent's deterministic calculation, and prepares a proposal. It cannot approve
anything: the approval path lives in the UI and in the store, and the automation
module does not import it. Tests assert both of these.

## Data

All data is synthetic and held in memory (`src/data.ts`). Nothing is read from or
written to an external system, and the record resets when the process restarts.
The demo window is 7-20 December 2026, one 14-patient center, 84 scheduled
sessions, 6 supply items. Prices are in EGP.

## Email

When the automatic run prepares a purchase order it also writes the message the
pharmacist receives. Without SMTP settings that message stays in the in-app
outbox and the dashboard says so. It is sent for real only when `SESSIO_SMTP_HOST`
(and friends) are configured, and the record then shows the actual result.

| Variable | Meaning |
| --- | --- |
| `SESSIO_SMTP_HOST`, `SESSIO_SMTP_PORT`, `SESSIO_SMTP_SECURE` | SMTP server. |
| `SESSIO_SMTP_USER`, `SESSIO_SMTP_PASS`, `SESSIO_SMTP_FROM` | Credentials and sender. |
| `SESSIO_PHARMACIST_EMAIL`, `SESSIO_PHARMACIST_NAME` | Who receives the proposal email. |
| `SESSIO_BASE_URL` | Base URL used in the approval link inside the email. |

## The waste side: excess stock and expiry

The same projection that finds at-risk sessions also prices what never reaches a
patient. Two figures, both computed by the agent's calculation from the scheduled sessions:

- **Expiring before use**: batches the projection expects to still be on hand when
  they expire, inside the horizon, valued at the reference price in the item master.
- **Excess stock**: on hand minus (sessions scheduled in the horizon x consumption
  per session). Anything above that is money tied up, not money lost.

Both appear on the dashboard in the *Waste and frozen money* card, next to the
at-risk number. Every item above its need can be cut from the next planned order
(`PO-2001`..`PO-2005` in the synthetic data): the agent builds a **reduction
proposal**, re-runs the projection with the cut units taken off the shelf over a
longer window, and refuses to propose a cut that would put a single session at
risk. The reduction goes through the same pharmacist approval gate as a purchase,
and is written to the same audit trail. The automatic run prepares both: the
purchase for the shortage and the cut for the waste.

```
npm run demo           # prints the risk, the waste figures and the audit trail
```

## The human gate

The agent and the automatic run prepare proposals. They cannot approve them. A
pharmacist approves in the dashboard; an inventory clerk is
refused by a server-side role check and the attempt is written to the audit
trail. Supplier notification after approval is simulated: nothing is ordered.

## Layout

```
src/engine.ts          deterministic projection, supplier ranking, proposal, re-simulation
src/automation.ts      the scheduled run: no model, no approval
src/mailer.ts          the pharmacist email and its delivery state
src/store.ts           proposals, audit trail, outbox, the human approval path
src/tools.ts           the eight tools the agent may call
src/ui2.ts             the operations dashboard
src/ui.ts              the interactive agent page
src/server.ts          HTTP server and JSON API
tests/                 engine, automation and mailer tests
```

This is a prototype, not a medical device. It makes no clinical claim.
