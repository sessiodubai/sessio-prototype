export function renderDashboard(): string {
  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Sessio - dialysis center operations dashboard</title>
<style>
  :root{
    --navy:#0a1f38; --navy2:#123152; --teal:#0f8b8d; --teal-soft:#e6f4f4;
    --ink:#12202e; --muted:#63788c; --line:#e2e9f0; --bg:#f4f7fa;
    --red:#c0392b; --red-soft:#fdecea; --amber:#b7791f; --amber-soft:#fdf6e7;
    --green:#1f7a4d; --green-soft:#e8f5ee;
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font-family:"Segoe UI",Tahoma,system-ui,sans-serif}
  header{background:linear-gradient(90deg,var(--navy),var(--navy2));color:#fff;padding:16px 26px;display:flex;align-items:center;gap:16px;flex-wrap:wrap}
  .brand{display:flex;align-items:center;gap:10px}
  .mark{width:34px;height:34px;border-radius:9px;background:var(--teal);display:grid;place-items:center;font-weight:700;font-size:17px}
  header h1{font-size:17px;margin:0;font-weight:600}
  header .sub{font-size:12.5px;opacity:.72;margin-top:2px}
  .spacer{flex:1}
  header select{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:8px;padding:8px 12px;font-size:13.5px;font-family:inherit}
  header select option{color:#12202e}
  main{max-width:1180px;margin:0 auto;padding:22px 18px 70px}
  .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin-bottom:18px}
  .kpi{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px}
  .kpi .lbl{font-size:12.5px;color:var(--muted);margin-bottom:8px}
  .kpi .val{font-size:30px;font-weight:700;line-height:1;letter-spacing:-.5px}
  .kpi .hint{font-size:12px;color:var(--muted);margin-top:7px}
  .kpi.bad .val{color:var(--red)} .kpi.good .val{color:var(--green)} .kpi.warn .val{color:var(--amber)}
  tr.newp td{background:#fff8e8}
  .card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px;margin-bottom:16px}
  .card h2{font-size:14px;margin:0 0 14px;font-weight:600;display:flex;align-items:center;gap:8px}
  .card h2 .tag{font-size:11px;font-weight:500;color:var(--muted);background:var(--bg);border:1px solid var(--line);border-radius:999px;padding:2px 9px}
  .strip{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px}
  .day{flex:1 0 62px;border:1px solid var(--line);border-radius:10px;padding:8px 6px;text-align:center;background:#fbfdff}
  .day .d{font-size:11px;color:var(--muted)}
  .day .n{font-size:19px;font-weight:700;margin:3px 0}
  .day .s{font-size:10.5px;color:var(--muted)}
  .day.risk{background:var(--red-soft);border-color:#f2c4bf}
  .day.risk .n{color:var(--red)} .day.risk .s{color:var(--red)}
  .day.off{opacity:.45}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  @media(max-width:860px){.cols{grid-template-columns:1fr}}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line)}
  th{font-size:11.5px;color:var(--muted);font-weight:600}
  td.num{font-variant-numeric:tabular-nums}
  .run{background:var(--teal);color:#fff;border:0;border-radius:9px;padding:10px 18px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit}
  .run:disabled{opacity:.55;cursor:default}
  .ghost{background:#fff;border:1px solid var(--line);border-radius:9px;padding:9px 16px;font-size:13.5px;cursor:pointer;font-family:inherit;color:var(--ink)}
  .step{border-left:3px solid var(--teal);background:#f4fafa;border-radius:8px;padding:9px 11px;margin-bottom:7px;font-size:12.5px;line-height:1.6}
  .step b{color:var(--navy)}
  .step code{background:#fff;border:1px solid var(--line);border-radius:4px;padding:0 4px;font-size:11.5px}
  .answer{white-space:pre-wrap;line-height:1.85;font-size:14px;margin-top:6px}
  .answer h4{margin:12px 0 4px;font-size:13.5px;color:var(--navy)}
  .answer strong{color:var(--navy)}
  .answer hr{border:0;border-top:1px solid var(--line);margin:12px 0}
  .pill{display:inline-block;font-size:11.5px;padding:3px 10px;border-radius:999px;background:var(--teal-soft);color:#0b6b6d;margin-right:6px}
  .prop{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:14px}
  .prop .f{background:var(--bg);border-radius:10px;padding:10px 12px}
  .prop .f .k{font-size:11px;color:var(--muted);margin-bottom:4px}
  .prop .f .v{font-size:15px;font-weight:600}
  .bar{display:flex;align-items:center;gap:10px;margin:10px 0 16px;font-size:12.5px}
  .bar .track{flex:1;height:10px;border-radius:999px;background:var(--red-soft);overflow:hidden}
  .bar .fill{height:100%;background:var(--red)}
  .bar .after{font-weight:700;color:var(--green)}
  .gate{border-top:1px dashed var(--line);padding-top:14px;margin-top:6px}
  .gate .row{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap}
  .gate label{font-size:12px;color:var(--muted);display:block;margin-bottom:5px}
  .gate select{border:1px solid var(--line);border-radius:8px;padding:9px 12px;font-size:13.5px;font-family:inherit;background:#fff;color:var(--ink)}
  .msg{font-size:12.5px;margin-top:10px;padding:9px 12px;border-radius:8px;display:none}
  .msg.err{display:block;background:var(--red-soft);color:var(--red)}
  .msg.ok{display:block;background:var(--green-soft);color:var(--green)}
  .err{color:var(--red);font-size:13px}
  .note{font-size:11.5px;color:var(--muted);margin-top:10px;line-height:1.7}
  .today-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px;margin-bottom:14px}
  .today-grid .f{background:var(--bg);border-radius:10px;padding:10px 12px}
  .today-grid .k{font-size:11px;color:var(--muted);margin-bottom:4px}
  .today-grid .v{font-size:15px;font-weight:600;line-height:1.4}
  .today-grid .v.bad{color:var(--red)} .today-grid .v.good{color:var(--green)} .today-grid .v.warn{color:var(--amber)}
  .auto-line{font-size:13px;line-height:1.8;background:var(--teal-soft);color:#0b6b6d;border-radius:9px;padding:10px 12px;margin-bottom:12px}
  .auto-line.warn{background:var(--amber-soft);color:#7a5312}
  .auto-line.bad{background:var(--red-soft);color:#8e2a20}
  .auto-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  .auto-actions select{border:1px solid var(--line);border-radius:8px;padding:8px 12px;font-size:13.5px;font-family:inherit;background:#fff;color:var(--ink)}
  .auto-hint{font-size:11.5px;color:var(--muted);line-height:1.7;max-width:520px}
  .badge{display:inline-block;font-size:10.5px;padding:2px 8px;border-radius:999px;background:var(--teal-soft);color:#0b6b6d;font-weight:600}
  .badge.auto{background:#eaf3fb;color:#1d5c8f}
  .badge.ok{background:var(--green-soft);color:var(--green)}
  .badge.warn{background:var(--amber-soft);color:#7a5312}
  .badge.bad{background:var(--red-soft);color:var(--red)}
  .mail{border:1px solid var(--line);border-radius:12px;overflow:hidden}
  .mail-head{background:var(--bg);border-bottom:1px solid var(--line);padding:10px 12px;font-size:12.5px;line-height:1.9}
  .mail-head .row{display:flex;gap:8px;align-items:baseline}
  .mail-head .k{color:var(--muted);min-width:70px;flex:0 0 auto}
  .mail-body{margin:0;padding:14px 16px;white-space:pre-wrap;font-size:12.8px;line-height:1.95;font-family:inherit;background:#fff;color:var(--ink)}
  .mini{font-size:11.5px;padding:5px 12px;border-radius:7px;white-space:nowrap}
  .small{font-size:11.5px}
  .hidden{display:none}
</style>
</head>
<body>
<header>
  <div class="brand">
    <div class="mark">S</div>
    <div>
      <h1>Sessio</h1>
      <div class="sub">Dialysis center operations dashboard - synthetic data</div>
      <div class="sub">Demo on synthetic data. Email and supplier notifications are simulated.</div>
    </div>
  </div>
  <div class="spacer"></div>
  <select id="scenario">
    <option value="delay">Supplier delay (5 days)</option>
    <option value="newpatients">New patients from 14 Dec</option>
    <option value="baseline">Baseline (no risk)</option>
    <option value="stale">Stale inventory data</option>
  </select>
  <button class="run" id="run">Run agent</button>
</header>
<main>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Scheduled sessions (14 days)</div><div class="val" id="k1">-</div><div class="hint" id="k1h"></div></div>
    <div class="kpi bad"><div class="lbl">Sessions at risk</div><div class="val" id="k2">-</div><div class="hint" id="k2h"></div></div>
    <div class="kpi warn"><div class="lbl">First risk date</div><div class="val" id="k3" style="font-size:22px">-</div><div class="hint" id="k3h"></div></div>
    <div class="kpi"><div class="lbl">Data confidence</div><div class="val" id="k4" style="font-size:22px">-</div><div class="hint" id="k4h"></div></div>
  </div>

  <div class="card" id="todayCard">
    <h2>Today - automatic check <span class="tag" id="autoSchedule">...</span></h2>
    <div class="today-grid">
      <div class="f"><div class="k">Last run</div><div class="v" id="autoWhen">Not run yet</div></div>
      <div class="f"><div class="k">How it ran</div><div class="v" id="autoTrigger">-</div></div>
      <div class="f"><div class="k">Sessions at risk</div><div class="v" id="autoRisk">-</div></div>
      <div class="f"><div class="k">Outcome</div><div class="v" id="autoOutcome">-</div></div>
    </div>
    <div class="auto-line" id="autoSummary" dir="ltr">Not run yet.</div>
    <div class="auto-actions">
      <button class="run" id="autoRunBtn">Run the automatic check now</button>
      <span class="auto-hint">No question to the agent: the engine reads the session schedule and the stock and computes on its own. What comes out is a proposal, and nothing is approved without a pharmacist or a supervisor.</span>
    </div>
    <h2 style="margin-top:18px">The center, branch by branch</h2>
    <table id="branches">
      <thead><tr><th>Branch</th><th>Sessions</th><th>At risk</th><th>First risk</th><th>Limiting item</th></tr></thead>
      <tbody></tbody>
    </table>
    <div class="note">Each branch is projected on its own shelf. Stock at one branch is not silently used for sessions at another, which is how a shortage at the smaller branch shows up at all.</div>
    <h2 style="margin-top:18px">What the agent proposes <span class="tag" id="planCount">0</span></h2>
    <table id="plan">
      <thead><tr><th>Action</th><th>Branch</th><th>Decision</th><th>Money</th><th>Proposal</th></tr></thead>
      <tbody></tbody>
    </table>
    <div class="note">The order is the point: stock another branch holds above its own need first, then a purchase for what is left, then a cut for stock nobody needs, and an alert when nothing can be done. The run approves none of it.</div>
    <h2 style="margin-top:18px">Proposals waiting for approval <span class="tag" id="pendingCount">0</span></h2>
    <table id="pending">
      <thead><tr><th>Proposal</th><th>Item</th><th>Quantity</th><th>Supplier</th><th>Delivery</th><th>Prepared by</th><th>Status</th><th>Approval</th></tr></thead>
      <tbody></tbody>
    </table>
    <div class="auto-actions" style="margin-top:12px">
      <label for="autoRole" style="margin:0">Who approves?</label>
      <select id="autoRole">
        <option value="pharmacist">Pharmacist (authorized)</option>
        <option value="inventory_clerk">Inventory clerk (not authorized)</option>
      </select>
    </div>
    <div class="msg" id="autoMsg"></div>
    <h2 style="margin-top:18px">Email to the pharmacist <span class="tag" id="mailTag">-</span></h2>
    <div class="mail" id="mailBox">
      <div class="mail-head" id="mailHead"></div>
      <pre class="mail-body" id="mailBody" dir="auto"></pre>
    </div>
    <div class="note" id="mailNote">No email yet. The email goes out automatically when the automatic check prepares a purchase order.</div>
    <div id="branchMailWrap" class="hidden">
      <h2 style="margin-top:18px">Second email, after the approval <span class="tag" id="branchMailTag">-</span></h2>
      <div class="mail" id="branchMailBox">
        <div class="mail-head" id="branchMailRows"></div>
        <pre class="mail-body" id="branchMailBody" dir="auto"></pre>
      </div>
      <div class="note" id="branchMailNote"></div>
    </div>
    <h2 style="margin-top:18px">Recent audit events <span class="tag">automatic is tagged</span></h2>
    <table id="autoAudit">
      <thead><tr><th>#</th><th>Actor</th><th>Action</th><th>Status</th><th></th></tr></thead>
      <tbody></tbody>
    </table>
    <div class="note">The automatic check runs inside the app itself. The run button does exactly what the scheduled check does, so you can watch it in a demo without waiting.</div>
  </div>

  <div class="card">
    <h2>Session timeline <span class="tag" id="horizon"></span></h2>
    <div class="strip" id="strip"></div>
    <div class="note">Each box is one day. The large number is the sessions scheduled that day; red means sessions at risk.</div>
  </div>

  <div class="card" id="patientsCard">
    <h2>Patients and what each session uses <span class="tag" id="patientTag">-</span></h2>
    <div class="note" id="patientNote">The need is the sum over the scheduled sessions of each patient's own prescription, not a flat number per session. A standard session uses 1 dialyzer, 1 bloodline, 1 bicarbonate cartridge, 2 fistula needles, 4 pairs of gloves and 0.05 L of disinfectant; the last column shows only the patients whose prescription differs.</div>
    <table id="patients"><thead><tr><th>Patient</th><th>Dialyzer</th><th>Dialysate</th><th>Sessions</th><th>Per session</th></tr></thead><tbody></tbody></table>
  </div>

  <div class="cols">
    <div class="card">
      <h2>Current stock <span class="tag">from physical batches</span></h2>
      <table id="stock"><thead><tr><th>Item</th><th>On hand</th><th>Needed (14 days)</th></tr></thead><tbody></tbody></table>
    </div>
    <div class="card">
      <h2>To purchase <span class="tag">computed by the engine</span></h2>
      <table id="req"><tbody></tbody></table>
      <div class="note" id="reqnote"></div>
      <h2 style="font-size:12.5px;color:#63788c;font-weight:600;margin:14px 0 8px">Suppliers for this item</h2>
      <table id="sup"><thead><tr><th>Supplier</th><th>Unit price</th><th>Earliest delivery</th><th>Can meet the date</th></tr></thead><tbody></tbody></table>
      <div class="note" id="supnote">The engine ranks by whether the supplier can deliver before the first session at risk, then by price. A cheaper quote that arrives late is not an option.</div>
    </div>
  </div>

  <div class="card" id="wasteCard">
    <h2>Waste and frozen money <span class="tag">second leak - engine-computed</span></h2>
    <div class="today-grid">
      <div class="f"><div class="k">Stock on hand</div><div class="v" id="w1">-</div><div class="k" id="w1h"></div></div>
      <div class="f"><div class="k">Expiring before use</div><div class="v bad" id="w2">-</div><div class="k" id="w2h"></div></div>
      <div class="f"><div class="k">Excess stock</div><div class="v warn" id="w3">-</div><div class="k" id="w3h"></div></div>
      <div class="f"><div class="k">Sitting still</div><div class="v warn" id="w4">-</div><div class="k" id="w4h"></div></div>
    </div>
    <div class="cols">
      <div>
        <h2 style="font-size:12.5px;color:#63788c;font-weight:600;margin:4px 0 8px">Expires before it is used</h2>
        <table id="wasteExp"><thead><tr><th>Item</th><th>Batch</th><th>Qty</th><th>Expires</th><th>Value</th></tr></thead><tbody></tbody></table>
      </div>
      <div>
        <h2 style="font-size:12.5px;color:#63788c;font-weight:600;margin:4px 0 8px">Excess: above what the sessions need</h2>
        <table id="wasteExcess"><thead><tr><th>Item</th><th>On hand</th><th>Needed</th><th>Excess</th><th>Value</th><th></th></tr></thead><tbody></tbody></table>
      </div>
    </div>
    <h2 style="font-size:12.5px;color:#63788c;font-weight:600;margin:14px 0 8px">Sitting still: old stock the next 14 days will not use</h2>
    <table id="wasteStag"><thead><tr><th>Item</th><th>Batch</th><th>Qty</th><th>Received</th><th>Days on shelf</th><th>Value</th></tr></thead><tbody></tbody></table>
    <div class="note" id="wasteNote">The engine values every batch at the reference prices in the item master. This is the price of the stock, not a saving and not a loss booked anywhere.</div>
  </div>

  <div class="card">
    <h2>Agent <span class="tag" id="agenttag">Not run yet</span></h2>
    <div id="steps"></div>
    <div id="answerWrap" class="hidden">
      <h2 style="margin-top:14px">Answer</h2>
      <div class="answer" id="answer" dir="auto"></div>
    </div>
    <div id="agentErr" class="err"></div>
  </div>

  <div class="card hidden" id="propCard">
    <h2>Proposal and approval <span class="tag">human decision required</span></h2>
    <div class="prop" id="propFields"></div>
    <div class="bar">
      <span>Risk before: <b id="before">-</b></span>
      <div class="track"><div class="fill" id="fill" style="width:100%"></div></div>
      <span>After: <b class="after" id="after">-</b></span>
    </div>
    <div class="gate" id="gate">
      <div class="row">
        <div>
          <label for="role">Who approves?</label>
          <select id="role">
            <option value="inventory_clerk">Inventory clerk (not authorized)</option>
            <option value="pharmacist">Pharmacist (authorized)</option>
          </select>
        </div>
        <button class="run" id="approve">Approve proposal</button>
        <button class="ghost" id="reject">Reject</button>
      </div>
      <div class="msg" id="gateMsg"></div>
    </div>
    <h2 style="margin-top:18px">Audit trail</h2>
    <table id="audit"><thead><tr><th>#</th><th>Actor</th><th>Action</th><th>Status</th></tr></thead><tbody></tbody></table>
  </div>
</main>
<script>
var state = null;
var pendingProposal = null;
var params = new URLSearchParams(location.search);

function el(id){ return document.getElementById(id); }
function esc(t){ return String(t).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;'); }
function money(n, cur){
  var v = Math.round(Number(n) || 0);
  var str = String(v);
  var out = '';
  for(var i=0;i<str.length;i++){
    var left = str.length - i;
    out += str.charAt(i);
    if(left > 1 && (left - 1) % 3 === 0 && str.charAt(i) !== '-') out += ',';
  }
  return out + ' ' + (cur || 'EGP');
}
function fmtDate(d){
  var p = String(d).split('-');
  var dt = new Date(p[0] + '-' + p[1] + '-' + p[2] + 'T00:00:00');
  var wd = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dt.getDay()];
  return wd + ' ' + Number(p[2]);
}
function fmtDateLong(d){
  var p = String(d).split('-');
  var m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(p[1]) - 1];
  return Number(p[2]) + ' ' + m + ' ' + p[0];
}
function scrollIfAsked(){
  var target = params.get('scroll');
  if(!target){ return; }
  var node = document.getElementById(target);
  if(node){ node.scrollIntoView({ block: 'start' }); }
}

function renderAudit(list){
  var rows = (list || []).map(function(a){
    return '<tr><td>' + a.eventId + '</td><td>' + a.actorRole + '</td><td>' + a.action + '</td><td>' + (a.previousStatus || '-') + ' → ' + (a.newStatus || '-') + '</td></tr>';
  }).join('');
  el('audit').querySelector('tbody').innerHTML = rows;
}

function showProposal(pending){
  pendingProposal = pending;
  el('propCard').classList.remove('hidden');
  el('propFields').innerHTML =
    '<div class="f"><div class="k">Item</div><div class="v">' + esc(pending.itemId) + '</div></div>' +
    '<div class="f"><div class="k">Quantity</div><div class="v">' + pending.quantity + ' units</div></div>' +
    '<div class="f"><div class="k">Supplier</div><div class="v">' + esc(pending.supplierId) + '</div></div>' +
    '<div class="f"><div class="k">Expected delivery</div><div class="v">' + pending.expectedDelivery + '</div></div>' +
    '<div class="f"><div class="k">Required by</div><div class="v">' + pending.requiredBy + '</div></div>';
  el('before').textContent = pending.atRiskBefore;
  el('after').textContent = pending.atRiskAfter;
  var pct = pending.atRiskBefore > 0 ? Math.round((pending.atRiskAfter / pending.atRiskBefore) * 100) : 0;
  el('fill').style.width = pct + '%';
}

function loadState(){
  var sc = el('scenario').value;
  return fetch('/api/state?scenario=' + sc).then(function(r){ return r.json(); }).then(function(d){
    if(d.error){ el('agentErr').textContent = d.error; return; }
    state = d;
    el('k1').textContent = d.kpis.totalScheduled;
    el('k1h').textContent = d.kpis.horizonStart + ' to ' + d.kpis.horizonEnd;
    el('k2').textContent = d.kpis.totalAtRisk;
    el('k2h').textContent = d.kpis.totalAtRisk > 0 ? 'needs a decision now' : 'no risk expected';
    el('k3').textContent = d.kpis.firstRiskDate ? fmtDate(d.kpis.firstRiskDate) : 'none';
    el('k3h').textContent = d.kpis.firstRiskDate ? 'stock covers the days before this' : 'stock covers the horizon';
    el('k4').textContent = d.confidence.level === 'high' ? 'High' : (d.confidence.level === 'medium' ? 'Medium' : 'Low');
    el('k4h').textContent = d.confidence.reasons && d.confidence.reasons.length ? d.confidence.reasons[0] : '';
    el('horizon').textContent = d.kpis.horizonStart + ' → ' + d.kpis.horizonEnd;

    var strip = '';
    for(var i=0;i<d.days.length;i++){
      var day = d.days[i];
      var cls = 'day';
      if(!day.operating) cls += ' off';
      if(day.atRisk > 0) cls += ' risk';
      strip += '<div class="' + cls + '">'
        + '<div class="d">' + fmtDate(day.date) + '</div>'
        + '<div class="n">' + day.scheduled + '</div>'
        + '<div class="s">' + (day.atRisk > 0 ? ('risk ' + day.atRisk) : (day.operating ? 'safe' : 'closed')) + '</div>'
        + '</div>';
    }
    el('strip').innerHTML = strip;

    var srows = '';
    for(var j=0;j<d.items.length;j++){
      var it = d.items[j];
      srows += '<tr><td>' + esc(it.name) + '</td><td class="num">' + it.onHand + '</td><td class="num">' + (it.needed !== undefined ? it.needed : '-') + '</td></tr>';
    }
    el('stock').querySelector('tbody').innerHTML = srows;

    var p = d.patients;
    if(p){
      el('patientTag').textContent = p.total + (p.total === 1 ? ' patient' : ' patients')
        + (p.newPatients ? ' - ' + p.newPatients + ' new from ' + fmtDate(p.newFrom) : '');
      var prs = '';
      for(var q=0;q<p.rows.length;q++){
        var pt = p.rows[q];
        prs += '<tr' + (pt.newPatient ? ' class="newp"' : '') + '>'
          + '<td>' + esc(pt.patientCode) + (pt.newPatient ? ' <span class="tag">new</span>' : '') + '</td>'
          + '<td>' + esc(pt.dialyzerType) + '</td>'
          + '<td>' + esc(pt.solution) + '</td>'
          + '<td class="num">' + pt.sessions + '</td>'
          + '<td class="small">' + esc(pt.items) + '</td></tr>';
      }
      el('patients').querySelector('tbody').innerHTML = prs;
    }

    var w = d.waste;
    if(w){
      el('w1').textContent = money(w.totals.stockOnHandValue, w.currency);
      el('w1h').textContent = 'every batch on hand, at reference prices';
      el('w2').textContent = money(w.totals.expiringUnusedValue, w.currency);
      el('w2h').textContent = w.expiringUnused.length
        ? (w.totals.expiringUnusedUnits + ' units, first expiry ' + fmtDateLong(w.expiringUnused[0].expiry))
        : 'nothing expires inside the horizon';
      el('w3').textContent = money(w.totals.excessValue, w.currency);
      el('w3h').textContent = 'across ' + w.excessStock.length + (w.excessStock.length === 1 ? ' item' : ' items') + ', above the ' + w.totals.sessionsScheduled + ' scheduled sessions';

      var er = '';
      for(var a=0;a<w.expiringUnused.length;a++){
        var r = w.expiringUnused[a];
        er += '<tr><td>' + esc(r.itemName) + '</td><td>' + esc(r.batchId) + '</td><td class="num">' + r.quantity + ' ' + esc(r.unit) + '</td><td>' + fmtDateLong(r.expiry) + '</td><td class="num">' + money(r.value, w.currency) + '</td></tr>';
      }
      el('wasteExp').querySelector('tbody').innerHTML = er || '<tr><td colspan="5" class="small">Nothing expires inside the horizon.</td></tr>';

      var xr = '';
      for(var b2=0;b2<w.excessStock.length;b2++){
        var x = w.excessStock[b2];
        xr += '<tr><td>' + esc(x.itemName) + '</td><td class="num">' + x.onHand + '</td><td class="num">' + x.needed + '</td><td class="num">' + x.excess + '</td><td class="num">' + money(x.value, w.currency) + '</td>'
          + '<td><button class="ghost mini" data-cut="' + esc(x.itemId) + '">Cut order</button></td></tr>';
      }
      el('wasteExcess').querySelector('tbody').innerHTML = xr || '<tr><td colspan="6" class="small">No item holds stock above what the sessions need.</td></tr>';

      el('w4').textContent = money(w.totals.stagnantValue, w.currency);
      el('w4h').textContent = w.stagnantStock.length
        ? (w.totals.stagnantUnits + ' units in ' + w.stagnantStock.length + ' batches, oldest ' + w.stagnantStock[0].ageDays + ' days')
        : 'nothing sitting longer than the threshold';
      var sr = '';
      for(var c2=0;c2<w.stagnantStock.length;c2++){
        var g = w.stagnantStock[c2];
        sr += '<tr><td>' + esc(g.itemName) + '</td><td>' + esc(g.batchId) + '</td><td class="num">' + g.quantity + ' ' + esc(g.unit) + '</td><td>' + fmtDateLong(g.received) + '</td><td class="num">' + g.ageDays + '</td><td class="num">' + money(g.value, w.currency) + '</td></tr>';
      }
      el('wasteStag').querySelector('tbody').innerHTML = sr || '<tr><td colspan="6" class="small">Nothing has sat longer than the threshold.</td></tr>';

      el('wasteNote').textContent = w.definitions.expiringUnused + ' ' + w.definitions.excess + ' ' + w.definitions.stagnant + ' Values use the synthetic reference prices in the item master: the price of the stock, not a saving and not a booked loss.';
    }

    var r = d.requirement;
    var best = d.suppliers && d.suppliers.length ? d.suppliers[0] : null;
    var rrows = (r.branchName ? '<tr><th>Branch</th><td>' + esc(r.branchName) + '</td></tr>' : '')
      + '<tr><th>Required quantity</th><td class="num"><b>' + r.requiredQuantity + '</b> units</td></tr>'
      + '<tr><th>Why it is needed</th><td>' + r.sessionsAtRisk + ' sessions at risk'
        + (r.transferred ? ' after the transfer' : '') + ' + ' + r.safetyBuffer + ' safety stock</td></tr>'
      + '<tr><th>Required by</th><td>' + (r.requiredBy ? fmtDate(r.requiredBy) : '-') + '</td></tr>'
      + '<tr><th>Best supplier</th><td>' + (best ? esc(best.name) + (best.feasible ? ' (can deliver in time)' : ' (cannot deliver in time)') : '-') + '</td></tr>';
    el('req').querySelector('tbody').innerHTML = rrows;
    el('reqnote').textContent = 'This number is computed by the engine, not by the model. The agent calls it as a tool.';

    var sup = d.suppliers || [];
    var sups = '';
    for(var s2=0;s2<sup.length;s2++){
      var o = sup[s2];
      sups += '<tr><td>' + esc(o.name) + '</td><td class="num">' + money(o.unitPrice, 'AED') + '</td><td>' + fmtDate(o.earliestDelivery) + '</td><td>'
        + (o.feasible ? '<b style="color:#1f7a4d">yes</b>' : '<b style="color:#b3261e">no - refused</b>') + '</td></tr>';
    }
    el('sup').querySelector('tbody').innerHTML = sups || '<tr><td colspan="4" class="small">No supplier for this item: a transfer or an alert is the remaining route.</td></tr>';
    applyOnly();
    scrollIfAsked();
  }).catch(function(e){ el('agentErr').textContent = 'Could not read the data: ' + e.message; });
}

function renderAnswer(text){
  var lines = String(text).split(String.fromCharCode(10));
  var out = [];
  for(var i=0;i<lines.length;i++){
    var line = esc(lines[i]);
    var t = line.trim();
    if(t === '---'){ out.push('<hr/>'); continue; }
    if(t.indexOf('### ') === 0){ out.push('<h4>' + t.slice(4) + '</h4>'); continue; }
    if(t.indexOf('* ') === 0){ out.push('• ' + t.slice(2)); continue; }
    var parts = line.split('**');
    var rebuilt = '';
    for(var j=0;j<parts.length;j++){ rebuilt += (j % 2 === 1) ? '<strong>' + parts[j] + '</strong>' : parts[j]; }
    out.push(rebuilt);
  }
  return out.join(String.fromCharCode(10));
}

function triggerLabel(t){
  if(t === 'schedule'){ return 'automatic (schedule)'; }
  if(t === 'manual'){ return 'automatic (run button)'; }
  return t || '-';
}
function outcomeLabel(run){
  if(!run){ return '-'; }
  if(run.outcome === 'proposal_prepared'){ return 'prepared a proposal'; }
  if(run.outcome === 'no_risk'){ return 'no risk'; }
  if(run.outcome === 'escalated'){ return 'escalated to a person'; }
  return 'error';
}
function fmtReal(iso){
  if(!iso){ return '-'; }
  var d = new Date(iso);
  var p = function(n){ return (n < 10 ? '0' : '') + n; };
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' - ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function mailStatus(e){
  if(e.status === 'sent'){ return { label:'Sent', cls:'ok' }; }
  if(e.status === 'sending'){ return { label:'Sending...', cls:'warn' }; }
  if(e.status === 'failed'){ return { label:'Send failed', cls:'bad' }; }
  return { label:'Outbox (demo mode)', cls:'warn' };
}
function isBranchMail(e){ return e && e.kind === 'branch'; }
function lastOf(list, wantBranch){
  var found = null;
  for(var i=0;i<list.length;i++){
    var isB = isBranchMail(list[i]);
    if(wantBranch ? isB : !isB){ found = list[i]; }
  }
  return found;
}

function renderBranchMail(list){
  var wrap = el('branchMailWrap');
  var e = lastOf(list, true);
  if(!e){ wrap.classList.add('hidden'); return; }
  wrap.classList.remove('hidden');
  var s = mailStatus(e);
  el('branchMailTag').textContent = e.to;
  el('branchMailRows').innerHTML =
    '<div class="row"><span class="k">To</span><span>' + esc(e.toName) + ' &lt;' + esc(e.to) + '&gt;</span></div>' +
    '<div class="row"><span class="k">Subject</span><span>' + esc(e.subject) + '</span></div>' +
    '<div class="row"><span class="k">Status</span><span class="badge ' + s.cls + '">' + s.label + '</span></div>' +
    '<div class="row"><span class="k">Covers</span><span dir="ltr">' + esc((e.proposalIds && e.proposalIds.length ? e.proposalIds : [e.proposalId || '-']).join(', ')) + '</span></div>';
  el('branchMailBody').textContent = e.body;
  el('branchMailNote').textContent = e.detail;
}

function renderMail(d){
  var list = d.outbox || [];
  var e = lastOf(list, false);
  var box = el('mailBox');
  renderBranchMail(list);
  if(!e){
    box.classList.add('hidden');
    el('mailTag').textContent = '-';
    var why = 'No email yet. The morning brief goes out automatically when the check prepares something for the pharmacist to approve.';
    if(d.lastRun && d.lastRun.outcome === 'escalated'){ why = 'The check escalated to a person instead of preparing a purchase order, so no email went to the pharmacist.'; }
    else if(d.lastRun && d.lastRun.outcome === 'no_risk'){ why = 'No sessions at risk and nothing to cut, so there was nothing to put in the brief.'; }
    el('mailNote').textContent = why;
    return;
  }
  box.classList.remove('hidden');
  var s = mailStatus(e);
  el('mailTag').textContent = e.to;
  el('mailHead').innerHTML =
    '<div class="row"><span class="k">To</span><span>' + esc(e.toName) + ' &lt;' + esc(e.to) + '&gt;</span></div>' +
    '<div class="row"><span class="k">Subject</span><span>' + esc(e.subject) + '</span></div>' +
    '<div class="row"><span class="k">Status</span><span class="badge ' + s.cls + '">' + s.label + '</span></div>' +
    '<div class="row"><span class="k">Covers</span><span dir="ltr">' +
      esc((e.proposalIds && e.proposalIds.length ? e.proposalIds : [e.proposalId || '-']).join(', ')) + '</span></div>' +
    (e.attachmentName ? '<div class="row"><span class="k">Attached</span><span dir="ltr">' + esc(e.attachmentName) + '</span></div>' : '');
  el('mailBody').textContent = e.body;
  el('mailNote').textContent = e.detail;
}

function renderAutomation(d){
  var sched = d.schedule || {};
  el('autoSchedule').textContent = sched.mode === 'off' ? 'Stopped' : (sched.detail || '-');
  var run = d.lastRun;
  // The demo runs on a simulated clock: show the dataset's stamp, not the wall clock,
  // so the dashboard and the email the run writes cannot disagree.
  el('autoWhen').textContent = run ? fmtReal(run.syntheticNow) + ' · simulated' : 'Not run yet';
  el('autoTrigger').textContent = run ? triggerLabel(run.trigger) : '-';
  var risk = el('autoRisk');
  if(run){
    risk.textContent = run.found.totalAtRisk + ' of ' + run.found.totalScheduled + (run.found.firstRiskDate ? ' · first risk ' + fmtDate(run.found.firstRiskDate) : '');
    risk.className = 'v ' + (run.found.totalAtRisk > 0 ? 'bad' : 'good');
  }
  var out = el('autoOutcome');
  out.textContent = outcomeLabel(run);
  out.className = 'v ' + (run ? (run.outcome === 'proposal_prepared' ? 'good' : run.outcome === 'escalated' ? 'warn' : '') : '');
  var line = el('autoSummary');
  line.textContent = run ? run.summary : 'Not run yet. Press the button to try it now, or wait for the scheduled time.';
  line.className = 'auto-line' + (run && run.outcome === 'escalated' ? ' warn' : (run && run.outcome === 'error' ? ' bad' : ''));

  renderMail(d);

  var branches = (run && run.found && run.found.branches) || [];
  var brows = '';
  for(var k=0;k<branches.length;k++){
    var br = branches[k];
    brows += '<tr>'
      + '<td>' + esc(br.branchName) + '</td>'
      + '<td class="num">' + br.sessionsScheduled + '</td>'
      + '<td class="num ' + (br.atRisk > 0 ? 'bad' : 'good') + '">' + br.atRisk + '</td>'
      + '<td class="small">' + (br.firstRiskDate ? br.firstRiskDate : '-') + '</td>'
      + '<td class="small">' + (br.limitingItemName ? esc(br.limitingItemName) : '-') + '</td>'
      + '</tr>';
  }
  if(branches.length){
    brows += '<tr><td><strong>All branches</strong></td><td class="num"><strong>' + run.found.totalScheduled + '</strong></td>'
      + '<td class="num ' + (run.found.totalAtRisk > 0 ? 'bad' : 'good') + '"><strong>' + run.found.totalAtRisk + '</strong></td>'
      + '<td class="small">' + (run.found.firstRiskDate || '-') + '</td><td class="small">-</td></tr>';
  }
  el('branches').querySelector('tbody').innerHTML = brows || '<tr><td colspan="5" class="note">Not run yet.</td></tr>';

  var acts = (run && run.actions) || [];
  el('planCount').textContent = acts.length;
  var prows = '';
  for(var m=0;m<acts.length;m++){
    var a = acts[m];
    var tag = a.kind === 'transfer' ? '<span class="badge ok">transfer</span>'
      : a.kind === 'purchase' ? '<span class="badge">purchase</span>'
      : a.kind === 'cut' ? '<span class="badge warn">cut</span>'
      : '<span class="badge bad">alert</span>';
    prows += '<tr>'
      + '<td>' + tag + '</td>'
      + '<td class="small">' + esc(a.branchName) + '</td>'
      + '<td class="small">' + esc(a.headline) + '</td>'
      + '<td class="num">' + (a.money ? a.money.toLocaleString('en-US') + ' ' + esc(a.currency) + (a.kind === 'transfer' ? ' not spent' : '') : '-') + '</td>'
      + '<td class="small" dir="ltr">' + (a.proposalId ? esc(a.proposalId) : 'alert') + '</td>'
      + '</tr>';
  }
  el('plan').querySelector('tbody').innerHTML = prows || '<tr><td colspan="5" class="note">Nothing to propose.</td></tr>';

  var pend = d.pendingProposals || [];
  el('pendingCount').textContent = pend.length;
  var rows = '';
  for(var i=0;i<pend.length;i++){
    var p = pend[i];
    rows += '<tr>'
      + '<td class="small">' + esc(p.proposalId)
        + (p.kind === 'reduction' ? ' <span class="badge warn">cut</span>' : '')
        + (p.kind === 'transfer' ? ' <span class="badge ok">transfer</span>' : '') + '</td>'
      + '<td>' + esc(p.itemId) + '</td>'
      + '<td class="num">' + p.quantity + '</td>'
      + '<td>' + esc(p.supplierName) + '</td>'
      + '<td>' + p.expectedDelivery + '</td>'
      + '<td>' + (p.preparedBy === 'automation' ? '<span class="badge auto">Automatic</span>' : '<span class="badge">Agent</span>') + '</td>'
      + '<td class="small">' + esc(p.status) + '</td>'
      + '<td><button class="run mini" data-pid="' + esc(p.proposalId) + '">Approve</button></td>'
      + '</tr>';
  }
  el('pending').querySelector('tbody').innerHTML = rows || '<tr><td colspan="8" class="note">No proposals waiting for approval.</td></tr>';
  var btns = el('pending').querySelectorAll('button[data-pid]');
  for(var b=0;b<btns.length;b++){
    btns[b].addEventListener('click', function(){ approveFromPanel(this.getAttribute('data-pid')); });
  }

  var audit = d.audit || [];
  var arows = '';
  for(var j=audit.length-1;j>=0;j--){
    var a = audit[j];
    arows += '<tr>'
      + '<td class="small">' + esc(a.eventId) + '</td>'
      + '<td class="small">' + esc(a.actorId) + '</td>'
      + '<td class="small">' + esc(a.action) + '</td>'
      + '<td class="small" dir="ltr">' + esc((a.previousStatus || '-') + ' → ' + (a.newStatus || '-')) + '</td>'
      + '<td>' + (a.automatic ? '<span class="badge auto">Automatic</span>' : '') + '</td>'
      + '</tr>';
  }
  el('autoAudit').querySelector('tbody').innerHTML = arows || '<tr><td colspan="5" class="note">No events yet.</td></tr>';
  scheduleMailPoll(d);
}

// A configured SMTP server answers after the run returns, so a message that is
// still 'sending' is refreshed instead of being shown as stuck.
var mailPollTimer = null;
function scheduleMailPoll(d){
  var list = d.outbox || [];
  var sending = false;
  for(var i=0;i<list.length;i++){ if(list[i].status === 'sending'){ sending = true; } }
  if(mailPollTimer){ clearTimeout(mailPollTimer); mailPollTimer = null; }
  if(sending){ mailPollTimer = setTimeout(function(){ mailPollTimer = null; loadAutomation(); }, 1500); }
}

function loadAutomation(){
  return fetch('/api/automation')
    .then(function(r){ return r.json(); })
    .then(renderAutomation)
    .catch(function(e){ el('autoSummary').textContent = 'Could not read the automatic check state: ' + e.message; });
}

function approveFromPanel(proposalId){
  var role = el('autoRole').value;
  var msg = el('autoMsg');
  return fetch('/api/approve', {
    method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({ proposalId: proposalId, role: role, userId: role === 'pharmacist' ? 'pharm01' : 'clerk01' })
  }).then(function(r){ return r.json().then(function(d){ return { ok:r.ok, d:d }; }); })
    .then(function(res){
      var d = res.d;
      if(res.ok){ msg.className = 'msg ok'; msg.textContent = d.message || 'Approved.'; }
      else { msg.className = 'msg err'; msg.textContent = d.message || d.error || 'Rejected.'; }
      return loadAutomation();
    });
}

el('autoRunBtn').addEventListener('click', function(){
  var btn = el('autoRunBtn');
  var msg = el('autoMsg');
  btn.disabled = true; btn.textContent = 'Running...';
  msg.className = 'msg'; msg.textContent = '';
  fetch('/api/automation/run?scenario=' + el('scenario').value, { method:'POST' })
    .then(function(r){ return r.json().then(function(d){ return { ok:r.ok, d:d }; }); })
    .then(function(res){
      if(!res.ok){ throw new Error(res.d.error || 'Unknown error'); }
      renderAutomation(res.d);
    })
    .catch(function(e){ msg.className = 'msg err'; msg.textContent = e.message; })
    .then(function(){ btn.disabled = false; btn.textContent = 'Run the automatic check now'; });
});

el('scenario').addEventListener('change', function(){
  el('steps').innerHTML = '';
  el('answerWrap').classList.add('hidden');
  el('propCard').classList.add('hidden');
  el('agenttag').textContent = 'Not run yet';
  el('agentErr').textContent = '';
  loadState();
});

el('run').addEventListener('click', function(){
  var btn = el('run');
  btn.disabled = true; btn.textContent = 'Running...';
  el('agentErr').textContent = '';
  el('steps').innerHTML = '<div class="step">The agent is reading the sessions and the stock and calling the engine tools...</div>';
  fetch('/api/ask', {
    method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({ scenario: el('scenario').value, question: 'Which dialysis sessions are at risk in the next 14 days, and what is the safest procurement action?' })
  }).then(function(r){ return r.json().then(function(d){ return { ok:r.ok, d:d }; }); }).then(function(res){
    var d = res.d;
    if(!res.ok){ throw new Error(d.error || 'Unknown error'); }
    el('agenttag').textContent = d.model;
    var html = '';
    var trace = d.trace || [];
    for(var i=0;i<trace.length;i++){
      var t = trace[i];
      if(t.type === 'tool_call'){
        html += '<div class="step">Called <code>' + t.name + '</code> ' + esc(JSON.stringify(t.args)) + '</div>';
      } else if(t.type === 'tool_result'){
        var r = JSON.stringify(t.result);
        html += '<div class="step">Result <code>' + t.name + '</code>: ' + esc(r.length > 300 ? r.slice(0,300) + '...' : r) + '</div>';
      } else if(t.type === 'model_text'){
        continue;
      } else {
        html += '<div class="step">' + esc(t.text || '') + '</div>';
      }
    }
    el('steps').innerHTML = html;
    el('answer').innerHTML = renderAnswer(d.answer);
    el('answerWrap').classList.remove('hidden');
    renderAudit(d.audit);
    var pending = (d.proposals || []).filter(function(p){ return p.status === 'pending_approval'; })[0];
    if(pending){ showProposal(pending); } else { pendingProposal = null; el('propCard').classList.add('hidden'); }
    applyOnly();
    scrollIfAsked();
  }).catch(function(e){
    el('agentErr').textContent = e.message;
  }).then(function(){
    btn.disabled = false; btn.textContent = 'Run agent';
  });
});

function prepareCut(itemId){
  var btn = document.querySelector('[data-cut="' + itemId + '"]');
  if(btn){ btn.disabled = true; btn.textContent = 'Preparing...'; }
  fetch('/api/waste/propose', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ itemId: itemId, scenario: el('scenario').value })
  }).then(function(r){ return r.json(); }).then(function(d){
    if(d.error){
      el('wasteNote').textContent = 'Could not prepare the cut: ' + d.error;
      if(btn){ btn.disabled = false; btn.textContent = 'Cut order'; }
      return;
    }
    el('wasteNote').textContent = 'Proposal ' + d.proposalId + ' prepared: cut ' + d.quantity + ' units. It waits for the pharmacist in the approval panel above, exactly like a purchase proposal.';
    loadAutomation();
    loadState();
  }).catch(function(e){
    el('wasteNote').textContent = 'Could not prepare the cut: ' + e.message;
    if(btn){ btn.disabled = false; btn.textContent = 'Cut order'; }
  });
}

function sendDecision(role){
  if(!pendingProposal){ return Promise.resolve(); }
  var body = { proposalId: pendingProposal.proposalId, role: role, userId: role === 'pharmacist' ? 'pharm01' : 'clerk01' };
  return fetch('/api/approve', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body) })
    .then(function(r){ return r.json().then(function(d){ return { ok:r.ok, d:d }; }); })
    .then(function(res){
      var d = res.d;
      var msg = el('gateMsg');
      if(res.ok){ msg.className = 'msg ok'; msg.textContent = d.message || 'Approved.'; }
      else { msg.className = 'msg err'; msg.textContent = d.message || d.error || 'Rejected.'; }
      renderAudit(d.audit);
      applyOnly();
      scrollIfAsked();
    });
}

document.addEventListener('click', function(ev){
  var t = ev.target;
  if(t && t.getAttribute && t.getAttribute('data-cut')){
    prepareCut(t.getAttribute('data-cut'));
  }
});
el('approve').addEventListener('click', function(){ sendDecision(el('role').value); });
el('reject').addEventListener('click', function(){ sendDecision('inventory_clerk'); });

// Recording hooks: drive the same endpoints the agent tools use, so a demo
// recording can be captured headlessly. Not used by the normal UI flow.
function demoPropose(){
  return fetch('/api/demo/propose?scenario=' + el('scenario').value, { method:'POST' })
    .then(function(r){ return r.json(); })
    .then(function(d){
      if(d.proposal){ showProposal(d.proposal); }
      if(d.audit){ renderAudit(d.audit); }
      applyOnly();
      scrollIfAsked();
    });
}

var only = params.get('only');
function applyOnly(){
  if(!only){ return; }
  var main = document.querySelector('main');
  var kpis = document.querySelector('.kpis');
  var cols = main.querySelector(':scope > .cols');
  var cards = main.querySelectorAll(':scope > .card');
  var prop = document.getElementById('propCard');
  var patientsCard = document.getElementById('patientsCard');
  var autoCard = document.getElementById('todayCard');
  var wasteCard = document.getElementById('wasteCard');
  function hideAll(){
    kpis.style.display = 'none';
    if(cols){ cols.style.display = 'none'; }
    for(var i=0;i<cards.length;i++){ cards[i].style.display = 'none'; }
    prop.style.display = 'none';
  }
  if(only === 'risk'){
    hideAll();
    kpis.style.display = '';
    autoCard.style.display = '';
    cards[1].style.display = '';
    wasteCard.style.display = '';
  }
  else if(only === 'patients'){ hideAll(); patientsCard.style.display = ''; }
  else if(only === 'waste'){ hideAll(); wasteCard.style.display = ''; }
  else if(only === 'auto'){ hideAll(); autoCard.style.display = ''; }
  else if(only === 'req'){ hideAll(); kpis.style.display = ''; cols.style.display = ''; }
  else if(only === 'prop'){ hideAll(); kpis.style.display = ''; prop.style.display = ''; }
}

var wantedScenario = params.get('scenario');
if(wantedScenario === 'baseline' || wantedScenario === 'delay' || wantedScenario === 'stale' || wantedScenario === 'newpatients'){
  el('scenario').value = wantedScenario;
}

var step = params.get('step');
loadAutomation();
// The dashboard refreshes itself, so a run the scheduler makes at 07:00 shows up
// without anyone touching the page.
setInterval(function(){ if(!document.hidden){ loadAutomation(); } }, 4000);
loadState().then(function(){
  if(step === 'propose'){ return demoPropose(); }
  if(step === 'deny'){ return demoPropose().then(function(){ return sendDecision('inventory_clerk'); }); }
  if(step === 'approve'){ return demoPropose().then(function(){ return sendDecision('pharmacist'); }); }
});
</script>
</body>
</html>`;
}
