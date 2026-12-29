export function renderPage(): string {
  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Sessio - procurement agent</title>
<style>
  :root { --navy:#0b1f3a; --teal:#0f8b8d; --ink:#12202e; --muted:#5b7085; --line:#dde6ee; --bg:#f6f9fc; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: "Segoe UI", Tahoma, system-ui, sans-serif; background: var(--bg); color: var(--ink); }
  header { background: var(--navy); color:#fff; padding: 18px 22px; display:flex; align-items:center; gap:12px; }
  header h1 { font-size: 18px; margin:0; font-weight:600; letter-spacing:.2px; }
  header span { font-size: 13px; opacity:.75; }
  main { max-width: 980px; margin: 22px auto; padding: 0 16px 60px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:12px; padding:18px; margin-bottom:16px; }
  label { font-size:13px; color:var(--muted); display:block; margin-bottom:6px; }
  select, textarea, button { font-family:inherit; font-size:15px; }
  select, textarea { width:100%; padding:10px 12px; border:1px solid var(--line); border-radius:8px; background:#fff; color:var(--ink); }
  @media(max-width:560px){ select, textarea, button { font-size:13px; } select { padding:10px 8px; } }
  textarea { min-height:74px; resize:vertical; }
  button { margin-top:12px; background:var(--teal); color:#fff; border:0; padding:11px 20px; border-radius:8px; cursor:pointer; font-weight:600; }
  button:disabled { opacity:.6; cursor:default; }
  .row { display:flex; gap:14px; flex-wrap:wrap; }
  .row > div { flex:1 1 220px; }
  .meta { font-size:13px; color:var(--muted); margin-bottom:10px; }
  .step { border-left:3px solid var(--teal); background:#f2f8f8; padding:10px 12px; border-radius:6px; margin-bottom:8px; font-size:14px; }
  .step code { background:#fff; padding:1px 5px; border-radius:4px; border:1px solid var(--line); }
  .answer { white-space:pre-wrap; line-height:1.75; font-size:15px; text-align:start; }
  .answer h4 { margin:14px 0 6px; font-size:15px; color:var(--navy); }
  .answer strong { color:var(--navy); }
  .answer code { background:#f2f6fa; padding:1px 5px; border-radius:4px; border:1px solid var(--line); font-size:13px; }
  .answer hr { border:0; border-top:1px solid var(--line); margin:14px 0; }
  .pill { display:inline-block; font-size:12px; padding:3px 9px; border-radius:999px; background:#e8f4f4; color:#0b6b6d; margin-right:6px; }
  .err { color:#a3222b; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); }
  .note { font-size:12px; color:var(--muted); margin-top:10px; }
</style>
</head>
<body>
<header>
  <h1>Sessio</h1>
  <span>predictive procurement for dialysis centers - synthetic demo</span>
</header>
<main>
  <div class="note" style="margin:0 0 12px">Demo on synthetic data. Email and supplier notifications are simulated.</div>
  <div class="card">
    <div class="row">
      <div>
        <label for="scenario">Scenario</label>
        <select id="scenario">
          <option value="delay">Supplier delay, 5 days (demo scenario)</option>
          <option value="baseline">Baseline (no risk)</option>
          <option value="stale">Stale inventory data (abstain)</option>
        </select>
      </div>
    </div>
    <div style="margin-top:14px">
      <label for="question">Question</label>
      <textarea id="question">Which dialysis sessions are at risk in the next 14 days, and what is the safest procurement action?</textarea>
    </div>
    <button id="run">Run agent</button>
    <div class="note">All data is synthetic. The agent does not approve any purchase - approval is human, inside the app.</div>
  </div>

  <div class="card" id="result" style="display:none">
    <div class="meta" id="meta"></div>
    <div id="steps"></div>
    <h3 style="font-size:15px;margin:16px 0 8px">Answer</h3>
    <div class="answer" id="answer" dir="auto"></div>
    <h3 style="font-size:15px;margin:18px 0 8px">Audit trail</h3>
    <div id="audit"></div>
    <div id="approval" style="display:none;margin-top:18px;border-top:1px solid var(--line);padding-top:14px">
      <h3 style="font-size:15px;margin:0 0 8px">Human approval gate</h3>
      <div class="row">
        <div>
          <label for="role">Role</label>
          <select id="role">
            <option value="inventory_clerk">Inventory clerk (not authorized)</option>
            <option value="pharmacist">Pharmacist (authorized)</option>
          </select>
        </div>
      </div>
      <button id="approve">Approve proposal</button>
      <div class="note" id="approvalResult"></div>
    </div>
  </div>
</main>
<script>
function escapeHtml(t) {
  return String(t).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;');
}
function renderAnswer(text) {
  var NL = String.fromCharCode(10);
  var lines = String(text).split(NL);
  var out = [];
  for (var i = 0; i < lines.length; i++) {
    var line = escapeHtml(lines[i]);
    var trimmed = line.trim();
    if (trimmed === '---') { out.push('<hr/>'); continue; }
    if (trimmed.indexOf('### ') === 0) { out.push('<h4>' + trimmed.slice(4) + '</h4>'); continue; }
    var parts = line.split('**');
    var rebuilt = '';
    for (var j = 0; j < parts.length; j++) {
      rebuilt += (j % 2 === 1) ? '<strong>' + parts[j] + '</strong>' : parts[j];
    }
    out.push(rebuilt);
  }
  return out.join(NL);
}
const runBtn = document.getElementById('run');
runBtn.addEventListener('click', async () => {
  const question = document.getElementById('question').value;
  const scenario = document.getElementById('scenario').value;
  runBtn.disabled = true; runBtn.textContent = 'Running...';
  document.getElementById('result').style.display = 'none';
  try {
    const res = await fetch('/api/ask', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ question, scenario }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Unknown error');
    document.getElementById('meta').innerHTML =
      '<span class="pill">' + data.model + '</span><span class="pill">' + data.scenario + '</span>';
    const steps = data.trace.filter(t => t.type !== 'model_text').map(t => {
      if (t.type === 'tool_call') return '<div class="step">Called <code>' + t.name + '</code> with <code>' + JSON.stringify(t.args) + '</code></div>';
      if (t.type === 'tool_result') {
        const r = JSON.stringify(t.result);
        return '<div class="step">Result <code>' + t.name + '</code>: ' + (r.length > 420 ? r.slice(0,420) + '...' : r) + '</div>';
      }
      return '<div class="step">' + (t.text || '') + '</div>';
    }).join('');
    document.getElementById('steps').innerHTML = steps;
    document.getElementById('answer').innerHTML = renderAnswer(data.answer);
    const audit = (data.audit || []).map(a =>
      '<tr><td>' + a.eventId + '</td><td>' + a.actorRole + '</td><td>' + a.action + '</td><td>' + (a.previousStatus || '-') + ' -> ' + (a.newStatus || '-') + '</td></tr>'
    ).join('');
    document.getElementById('audit').innerHTML = audit ? '<table><thead><tr><th>#</th><th>Actor</th><th>Action</th><th>Status</th></tr></thead><tbody>' + audit + '</tbody></table>' : '<div class="note">No actions recorded in this run.</div>';
    const pending = (data.proposals || []).find(p => p.status === 'pending_approval');
    const approvalBox = document.getElementById('approval');
    document.getElementById('approvalResult').textContent = '';
    if (pending) {
      approvalBox.style.display = 'block';
      approvalBox.dataset.proposal = pending.proposalId;
    } else {
      approvalBox.style.display = 'none';
    }
    document.getElementById('result').style.display = 'block';
  } catch (e) {
    document.getElementById('result').style.display = 'block';
    document.getElementById('meta').innerHTML = '';
    document.getElementById('steps').innerHTML = '<div class="err">' + e.message + '</div>';
    document.getElementById('answer').textContent = '';
    document.getElementById('audit').innerHTML = '';
  } finally {
    runBtn.disabled = false; runBtn.textContent = 'Run agent';
  }
});

const approveBtn = document.getElementById('approve');
approveBtn.addEventListener('click', async () => {
  const box = document.getElementById('approval');
  const proposalId = box.dataset.proposal;
  const role = document.getElementById('role').value;
  approveBtn.disabled = true;
  try {
    const res = await fetch('/api/approve', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ proposalId, role, userId: role === 'pharmacist' ? 'pharm01' : 'clerk01' }) });
    const data = await res.json();
    document.getElementById('approvalResult').textContent = data.message || data.error || '';
    const audit = (data.audit || []).map(a =>
      '<tr><td>' + a.eventId + '</td><td>' + a.actorRole + '</td><td>' + a.action + '</td><td>' + (a.previousStatus || '-') + ' -> ' + (a.newStatus || '-') + '</td></tr>'
    ).join('');
    if (audit) document.getElementById('audit').innerHTML = '<table><thead><tr><th>#</th><th>Actor</th><th>Action</th><th>Status</th></tr></thead><tbody>' + audit + '</tbody></table>';
  } catch (e) {
    document.getElementById('approvalResult').textContent = e.message;
  } finally {
    approveBtn.disabled = false;
  }
});
</script>
</body>
</html>`;
}
