/**
 * The dashboard as it stood when the run happened, rendered by the run itself.
 *
 * This is not a screenshot: the build has no browser inside it, so the run cannot
 * photograph the page. What it can do is render the same numbers, tables and plan
 * from the same data, into a standalone HTML file that is generated at run time
 * and attached to the morning brief. Nothing in this file is typed by hand.
 */
export interface SnapshotBranch {
  branchName: string;
  sessionsScheduled: number;
  atRisk: number;
  firstRiskDate: string | null;
  limitingItem: string | null;
}

export interface SnapshotAction {
  kind: 'transfer' | 'purchase' | 'cut' | 'alert';
  branchName: string;
  headline: string;
  lines: string[];
  proposalId: string | null;
}

export interface SnapshotWaste {
  currency: string;
  expiringUnusedValue: number;
  expiringUnusedUnits: number;
  excessValue: number;
  excessCount: number;
  expiringTop: { itemName: string; quantity: number; batchId: string; expiry: string } | null;
  excessTop: { itemName: string; excess: number; value: number } | null;
}

export interface SnapshotInput {
  runId: string;
  now: string;
  ranAt: string;
  branches: SnapshotBranch[];
  totalSessions: number;
  totalAtRisk: number;
  waste: SnapshotWaste | null;
  actions: SnapshotAction[];
  approvalUrl: string;
  currency: string;
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function money(value: number): string {
  return value.toLocaleString('en-US');
}

const KIND_LABEL: Record<SnapshotAction['kind'], string> = {
  transfer: 'Transfer',
  purchase: 'Purchase',
  cut: 'Order cut',
  alert: 'Alert',
};

export function buildSnapshot(input: SnapshotInput): { name: string; html: string } {
  const day = input.now.slice(0, 10);
  const name = 'sessio-dashboard-' + day + '.html';
  const rows = input.branches.map((b) => `
      <tr>
        <td>${esc(b.branchName)}</td>
        <td class="num">${b.sessionsScheduled}</td>
        <td class="num ${b.atRisk > 0 ? 'bad' : 'good'}">${b.atRisk}</td>
        <td>${b.firstRiskDate ? esc(b.firstRiskDate) : '-'}</td>
        <td>${b.limitingItem ? esc(b.limitingItem) : '-'}</td>
      </tr>`).join('');

  const actions = input.actions.map((a) => `
      <tr>
        <td><span class="tag ${a.kind}">${KIND_LABEL[a.kind]}</span></td>
        <td>${esc(a.branchName)}</td>
        <td>${esc(a.headline)}${a.lines.length ? '<br><span class="why">' + a.lines.map(esc).join('<br>') + '</span>' : ''}</td>
        <td class="mono">${a.proposalId ? esc(a.proposalId) : 'alert'}</td>
      </tr>`).join('');

  const waste = input.waste ? `
    <section>
      <h2>Waste and frozen money</h2>
      <div class="figures">
        <div><span class="label">Expiring before use</span><span class="value">${money(input.waste.expiringUnusedValue)} ${esc(input.waste.currency)}</span></div>
        <div><span class="label">Above what the schedule uses</span><span class="value">${money(input.waste.excessValue)} ${esc(input.waste.currency)}</span></div>
        <div><span class="label">Items with excess</span><span class="value">${input.waste.excessCount}</span></div>
      </div>
      <p class="note">Both figures are the price of the stock, not a saving and not a booked loss.</p>
      <ul class="plain">
        ${input.waste.expiringTop ? `<li>Expiring: ${input.waste.expiringTop.quantity} ${esc(input.waste.expiringTop.itemName)}, batch ${esc(input.waste.expiringTop.batchId)}, expires ${esc(input.waste.expiringTop.expiry)}.</li>` : ''}
        ${input.waste.excessTop ? `<li>Largest excess line: ${input.waste.excessTop.excess} ${esc(input.waste.excessTop.itemName)} (${money(input.waste.excessTop.value)} ${esc(input.waste.currency)}).</li>` : ''}
      </ul>
    </section>` : '';

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Sessio dashboard - ${esc(day)}</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; padding: 28px 32px 40px; font: 14px/1.5 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
         color: #12212e; background: #f6f8fa; }
  h1 { font-size: 20px; margin: 0 0 2px; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: .06em; color: #5b6b7a; margin: 26px 0 10px; }
  .sub { color: #5b6b7a; margin: 0 0 6px; }
  .card { background: #fff; border: 1px solid #dfe6ec; border-radius: 10px; padding: 16px 18px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #eef2f5; vertical-align: top; }
  th { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: #5b6b7a; }
  td.num { font-variant-numeric: tabular-nums; }
  .bad { color: #b42318; font-weight: 600; }
  .good { color: #067647; font-weight: 600; }
  .figures { display: flex; gap: 26px; flex-wrap: wrap; }
  .figures .label { display: block; font-size: 12px; color: #5b6b7a; }
  .figures .value { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; border: 1px solid #c9d5df; }
  .tag.transfer { background: #e7f5ee; border-color: #a6d9bf; }
  .tag.purchase { background: #eef2ff; border-color: #c3ccf7; }
  .tag.cut { background: #fff4e5; border-color: #f0cfa0; }
  .tag.alert { background: #fdecea; border-color: #f3b7b1; }
  .why { color: #5b6b7a; font-size: 13px; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .note { color: #5b6b7a; margin: 10px 0 0; }
  ul.plain { margin: 8px 0 0; padding-left: 18px; color: #33475b; }
  footer { margin-top: 28px; color: #5b6b7a; font-size: 12px; }
  a { color: #0b5cad; }
</style></head>
<body>
  <h1>Sessio - center dashboard</h1>
  <p class="sub">Rendered by the automatic run at ${esc(input.now)} (run ${esc(input.runId)}). Synthetic demo data.</p>

  <h2>The center, branch by branch</h2>
  <div class="card">
    <table>
      <thead><tr><th>Branch</th><th>Sessions</th><th>At risk</th><th>First risk</th><th>Limiting item</th></tr></thead>
      <tbody>${rows}
      <tr><td><strong>All branches</strong></td><td class="num"><strong>${input.totalSessions}</strong></td><td class="num ${input.totalAtRisk > 0 ? 'bad' : 'good'}"><strong>${input.totalAtRisk}</strong></td><td>-</td><td>-</td></tr></tbody>
    </table>
    <p class="note">Each branch is projected on its own shelf: stock at one site is not silently used for sessions at another.</p>
  </div>

  ${waste}

  <h2>What the agent proposes</h2>
  <div class="card">
    <table>
      <thead><tr><th>Action</th><th>Branch</th><th>Decision and proof</th><th>Proposal</th></tr></thead>
      <tbody>${actions || '<tr><td colspan="4">Nothing to propose.</td></tr>'}</tbody>
    </table>
    <p class="note">Every line above waits for a pharmacist. The run cannot approve anything, and replying to the email is not an approval.</p>
    <p class="note">Approve in the dashboard: <a href="${esc(input.approvalUrl)}">${esc(input.approvalUrl)}</a></p>
  </div>

  <footer>Sessio automatic run ${esc(input.runId)} - generated ${esc(input.ranAt)}.</footer>
</body></html>`;
  return { name, html };
}
