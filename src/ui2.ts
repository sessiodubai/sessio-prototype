import { PEOPLE } from './people.js';

export function renderDashboard(opts?: { dayLabel?: string; boot?: unknown }): string {
  const people = JSON.stringify(PEOPLE).replace(/</g, '\\u003c');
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
  .badge.sys{background:#eef1f5;color:#4a5c6e}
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
  .tw{overflow-x:auto;-webkit-overflow-scrolling:touch}
  .tw table{min-width:520px}
  details.card > summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;flex-wrap:wrap}
  details.card > summary::-webkit-details-marker{display:none}
  details.card > summary::before{content:'▸';color:var(--muted);font-size:12px}
  details.card[open] > summary::before{content:'▾'}
  details.card[open] > summary{margin-bottom:16px}
  details.q{display:inline-flex;margin-left:2px}
  details.q > summary{list-style:none;display:inline-grid;place-items:center;width:17px;height:17px;border-radius:50%;border:1px solid var(--line);background:#fff;color:var(--muted);font-size:11px;font-weight:600;cursor:pointer}
  details.q > summary::-webkit-details-marker{display:none}
  details.q[open] > summary{background:var(--teal-soft);border-color:var(--teal);color:#0b6b6d}
  details.q p{margin:8px 0 0;font-size:12px;font-weight:400;color:var(--muted);line-height:1.7;max-width:620px}
  .kpi-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
  .kpi-head .ico{width:17px;height:17px;color:var(--muted);flex:0 0 auto;display:inline-flex}
  .kpi-head .ico svg{width:17px;height:17px}
  .kpi-head .lbl{margin:0}
  .kpi-body{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .kpi-body .val{font-size:34px}
  .kpi.bad .kpi-head .ico{color:var(--red)}
  .kpi.warn .kpi-head .ico{color:var(--amber)}
  .ring{width:52px;height:52px;flex:0 0 auto;display:inline-flex}
  .ring svg{width:52px;height:52px}
  .strip-wrap{margin:0 0 16px}
  .strip-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;font-size:11.5px;color:var(--muted)}
  .strip-head .lbl{display:inline-flex;align-items:center;gap:8px}
  .strip-key{display:inline-flex;align-items:center;gap:6px}
  .strip-key .key{width:9px;height:9px;border-radius:3px;display:inline-block;margin-left:8px}
  .strip-key .key.risk{background:var(--red-soft);border:1px solid #f2c4bf}
  .strip-key .key.safe{background:#fbfdff;border:1px solid var(--line)}
  .strip{gap:4px}
  .day{flex:1 0 44px;padding:7px 4px;border-radius:9px}
  .day .d{font-size:10px}
  .day .n{font-size:15px;margin:2px 0}
  .day .s{font-size:9.5px}
  .day .s-m{display:none}
  .branches{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:16px}
  .br-card{border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:#fbfdff}
  .br-card.all{background:var(--bg);border-style:dashed}
  .br-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
  .br-name{font-size:13.5px;font-weight:600}
  .br-pill{font-size:11px;padding:2px 9px;border-radius:999px;background:var(--bg);color:var(--muted)}
  .br-pill.bad{background:var(--red-soft);color:var(--red)}
  .br-pill.good{background:var(--green-soft);color:var(--green)}
  .br-nums{display:flex;gap:16px;font-size:12px;color:var(--muted);margin-bottom:9px}
  .br-nums b{font-size:15px;color:var(--ink);font-weight:700}
  .br-bar{height:7px;border-radius:999px;background:var(--line);overflow:hidden;margin-bottom:9px}
  .br-bar i{display:block;height:100%;background:var(--red);border-radius:999px}
  .br-card.good .br-bar i{background:var(--green)}
  .br-item{font-size:11.5px;color:var(--muted)}
  .props{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
  .p-card{border:1px solid var(--line);border-radius:12px;padding:13px 15px;background:#fff}
  .p-card.pending{border-left:3px solid var(--teal)}
  .p-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
  .p-badge{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;padding:3px 9px 3px 7px;border-radius:999px;background:var(--bg);color:var(--muted);text-transform:capitalize}
  .p-badge svg{width:13px;height:13px}
  .p-badge.transfer{background:var(--green-soft);color:var(--green)}
  .p-badge.purchase{background:var(--teal-soft);color:#0b6b6d}
  .p-badge.cut{background:var(--amber-soft);color:#7a5312}
  .p-badge.alert{background:var(--red-soft);color:var(--red)}
  .p-branch{font-size:11.5px;color:var(--muted)}
  .p-money{margin-left:auto;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}
  .p-line{font-size:13px;line-height:1.6;margin-bottom:8px}
  .p-id{font-size:10.5px;color:var(--muted);word-break:break-all}
  .p-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}
  .p-actions select{border:1px solid var(--line);border-radius:8px;padding:7px 10px;font-size:12.5px;font-family:inherit;background:#fff;color:var(--ink);flex:1 1 150px;min-width:0}
  .empty{font-size:12px;color:var(--muted);padding:6px 0}
  @media(max-width:560px){
    main{padding:16px 12px 60px}
    .kpis{grid-template-columns:1fr 1fr;gap:10px}
    .kpi{padding:13px 14px}
    .kpi .val{font-size:25px}
    .kpi .hint{font-size:11px}
    .today-grid{grid-template-columns:1fr 1fr;gap:10px}
    .kpi-body{gap:6px}
    .kpi-body .val{font-size:22px;white-space:nowrap}
    .ring,.ring svg{width:36px;height:36px}
    .strip{display:grid;grid-template-columns:repeat(7,1fr);overflow:visible;gap:4px}
    .day{flex:none;padding:6px 2px}
    .day .d{font-size:9px}
    .day .n{font-size:13px;margin:1px 0}
    .day .s{display:block;font-size:8px;line-height:1.25}
    .strip-head{flex-wrap:wrap;row-gap:6px;font-size:10.5px}
    .strip-head .lbl{flex-wrap:wrap;gap:6px}
    .day .s-d{display:none}
    .day .s-m{display:inline}
    .props{grid-template-columns:1fr}
    .card{padding:15px}
    header{padding:13px 14px;gap:10px}
    #pending th:nth-child(4),#pending td:nth-child(4),#pending th:nth-child(5),#pending td:nth-child(5),#pending th:nth-child(6),#pending td:nth-child(6){display:none}
    #plan th:nth-child(2),#plan td:nth-child(2),#plan th:nth-child(4),#plan td:nth-child(4){display:none}
    /* the two-column blocks size to their table unless told otherwise, which is
       what pushed the page wider than the screen inside Details */
    .cols > *{min-width:0}
    .tw{min-width:0}
    /* one left edge for everything in the header */
    .spacer{display:none}
    /* thumb-sized controls */
    header button,header select,.p-actions select,.p-actions button,#autoRunBtn{min-height:44px}
    details.q > summary{width:44px;height:44px}
  }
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
  <button class="ghost mini" id="resetBtn" title="Put the demo back to four proposals waiting">Reset demo</button>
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
    <div class="kpi">
      <div class="kpi-head"><span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3 10h18M8 3v4M16 3v4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></span><span class="lbl">Scheduled sessions</span></div>
      <div class="kpi-body"><div class="val" id="k1">-</div><span class="ring" id="r1"></span></div>
      <div class="hint" id="k1h"></div>
    </div>
    <div class="kpi bad">
      <div class="kpi-head"><span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 22 20H2L12 3.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 9.5v5M12 17.2v.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></span><span class="lbl">Sessions at risk</span></div>
      <div class="kpi-body"><div class="val" id="k2">-</div><span class="ring" id="r2"></span></div>
      <div class="hint" id="k2h"></div>
    </div>
    <div class="kpi warn">
      <div class="kpi-head"><span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></span><span class="lbl">First risk date</span></div>
      <div class="kpi-body"><div class="val" id="k3">-</div><span class="ring" id="r3"></span></div>
      <div class="hint" id="k3h"></div>
    </div>
    <div class="kpi">
      <div class="kpi-head"><span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 19.5 6v6.2c0 4.3-3.1 7.3-7.5 8.6-4.4-1.3-7.5-4.3-7.5-8.6V6L12 3.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m8.8 12.1 2.2 2.2 4.2-4.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="lbl">Data confidence</span></div>
      <div class="kpi-body"><div class="val" id="k4">-</div><span class="ring" id="r4"></span></div>
      <div class="hint" id="k4h"></div>
    </div>
  </div>

  <div class="card" id="todayCard">
    <h2>${opts && opts.dayLabel ? opts.dayLabel : 'Scenario day'} - automatic check <span class="tag" id="autoSchedule">...</span></h2>
    <div class="strip-wrap">
      <div class="strip-head"><span class="lbl">14 days ahead <span class="tag" id="horizon"></span></span><span class="strip-key"><i class="key risk"></i>risk<i class="key safe"></i>safe</span></div>
      <div class="strip" id="strip"></div>
    </div>
    <div class="today-grid">
      <div class="f"><div class="k">Last run</div><div class="v" id="autoWhen">...</div></div>
      <div class="f"><div class="k">How it ran</div><div class="v" id="autoTrigger">-</div></div>
      <div class="f"><div class="k">Sessions at risk</div><div class="v" id="autoRisk">-</div></div>
      <div class="f"><div class="k">Outcome</div><div class="v" id="autoOutcome">-</div></div>
    </div>
    <div class="auto-line" id="autoSummary" dir="ltr">Reading the automatic check...</div>
    <div class="auto-actions">
      <button class="run" id="autoRunBtn">Run the automatic check now</button>
      <span class="auto-hint">The agent computes on its own; nothing is approved without a pharmacist.</span>
    </div>
  </div>

  <div class="card" id="planCard">
    <h2>What the agent proposes <span class="tag" id="planCount">0</span><details class="q"><summary>?</summary><p>Stock another branch holds above its own need first, then a purchase for what is left, then a cut for stock nobody needs, and an alert when nothing can be done. The run approves none of it.</p></details></h2>
    <div class="branches" id="branches"></div>
    <div class="props" id="plan"></div>
  </div>

  <div class="card" id="approveCard">
    <h2>Proposals waiting for approval <span class="tag" id="pendingCount">0</span></h2>
    <div class="props" id="pending"></div>
    <div class="msg" id="autoMsg"></div>
  </div>

  <details class="card" id="moreCard">
    <summary><span class="dt">Details</span><span class="tag">patients, stock, waste, emails, audit</span></summary>

    <div id="patientsCard">
      <h2>Patients and what each session uses <span class="tag" id="patientTag">-</span><details class="q"><summary>?</summary><p>The need is the sum over the scheduled sessions of each patient's own prescription, not a flat number per session. A standard session uses 1 dialyzer, 1 bloodline, 1 bicarbonate cartridge, 2 fistula needles, 4 pairs of gloves and 0.05 L of disinfectant; the last column shows only the patients whose prescription differs.</p></details></h2>
      <div class="tw"><table id="patients"><thead><tr><th>Patient</th><th>Dialyzer</th><th>Dialysate</th><th>Sessions</th><th>Per session</th></tr></thead><tbody></tbody></table></div>
    </div>

    <div class="cols" style="margin-top:18px">
      <div>
        <h2>Current stock <span class="tag">from physical batches</span></h2>
        <div class="tw"><table id="stock"><thead><tr><th>Item</th><th>On hand</th><th>Needed (14 days)</th></tr></thead><tbody></tbody></table></div>
      </div>
      <div>
        <h2>To purchase <span class="tag">computed by the agent</span></h2>
        <div class="tw"><table id="req"><tbody></tbody></table></div>
        <div class="note" id="reqnote"></div>
        <h2 style="font-size:12.5px;color:#63788c;font-weight:600;margin:14px 0 8px">Suppliers for this item</h2>
        <div class="tw"><table id="sup"><thead><tr><th>Supplier</th><th>Unit price</th><th>Earliest delivery</th><th>Can meet the date</th></tr></thead><tbody></tbody></table></div>
        <div class="note" id="supnote">Feasibility first, then price: a cheaper quote that arrives late is not an option.</div>
      </div>
    </div>

    <div id="wasteCard" style="margin-top:18px">
      <h2>Waste and frozen money <span class="tag">second leak - agent-computed</span></h2>
      <div class="today-grid">
        <div class="f"><div class="k">Stock on hand</div><div class="v" id="w1">-</div><div class="k" id="w1h"></div></div>
        <div class="f"><div class="k">Expiring before use</div><div class="v bad" id="w2">-</div><div class="k" id="w2h"></div></div>
        <div class="f"><div class="k">Excess stock</div><div class="v warn" id="w3">-</div><div class="k" id="w3h"></div></div>
        <div class="f"><div class="k">Sitting still</div><div class="v warn" id="w4">-</div><div class="k" id="w4h"></div></div>
      </div>
      <div class="cols">
        <div>
          <h2 style="font-size:12.5px;color:#63788c;font-weight:600;margin:4px 0 8px">Expires before it is used</h2>
          <div class="tw"><table id="wasteExp"><thead><tr><th>Item</th><th>Batch</th><th>Qty</th><th>Expires</th><th>Value</th></tr></thead><tbody></tbody></table></div>
        </div>
        <div>
          <h2 style="font-size:12.5px;color:#63788c;font-weight:600;margin:4px 0 8px">Excess: above what the sessions need</h2>
          <div class="tw"><table id="wasteExcess"><thead><tr><th>Item</th><th>On hand</th><th>Needed</th><th>Excess</th><th>Value</th><th></th></tr></thead><tbody></tbody></table></div>
        </div>
      </div>
      <h2 style="font-size:12.5px;color:#63788c;font-weight:600;margin:14px 0 8px">Sitting still: old stock the next 14 days will not use</h2>
      <div class="tw"><table id="wasteStag"><thead><tr><th>Item</th><th>Batch</th><th>Qty</th><th>Received</th><th>Days on shelf</th><th>Value</th></tr></thead><tbody></tbody></table></div>
      <div class="note" id="wasteNote">The agent values every batch at the reference prices in the item master. This is the price of the stock, not a saving and not a loss booked anywhere.</div>
    </div>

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
    <div class="tw"><table id="autoAudit">
      <thead><tr><th>#</th><th>When</th><th>Who</th><th>Role</th><th>Action</th><th>What changed</th><th>Tag</th></tr></thead>
      <tbody></tbody>
    </table></div>
    <div class="note">The run button does exactly what the scheduled check does.</div>

    <div id="agentCard" style="margin-top:18px">
      <h2>Agent <span class="tag" id="agenttag">Ready</span></h2>
      <div id="steps"></div>
      <div id="answerWrap" class="hidden">
        <h2 style="margin-top:14px">Answer</h2>
        <div class="answer" id="answer" dir="auto"></div>
      </div>
      <div id="agentErr" class="err"></div>
    </div>

    <div class="hidden" id="propCard" style="margin-top:18px">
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
      <div class="tw"><table id="audit"><thead><tr><th>#</th><th>When</th><th>Who</th><th>Role</th><th>Action</th><th>What changed</th><th>Tag</th></tr></thead><tbody></tbody></table></div>
    </div>
  </details>
</main>
<script>window.__SESSIO_BOOT__ = ${JSON.stringify(opts && opts.boot ? opts.boot : null).replace(/</g, '\\u003c')};window.__SESSIO_PEOPLE__ = ${people};</script>
<script>
var state = null;
var roleChoice = {};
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
var RING_C = 2 * Math.PI * 18;
function ring(id, pct, colour){
  var node = document.getElementById(id);
  if(!node){ return; }
  var p = Math.max(0, Math.min(1, Number(pct) || 0));
  var off = RING_C * (1 - p);
  node.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true">'
    + '<circle cx="22" cy="22" r="18" fill="none" stroke="#e6ecf2" stroke-width="5"></circle>'
    + '<circle cx="22" cy="22" r="18" fill="none" stroke="' + colour + '" stroke-width="5" stroke-linecap="round"'
    + ' stroke-dasharray="' + RING_C.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"'
    + ' transform="rotate(-90 22 22)"></circle>'
    + '</svg>';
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

// One row builder for both audit tables, so the evidence a judge reads is the
// same wherever they look: when, who, which role, what changed, and whether a
// person or the automatic run wrote it.
var AUDIT_ACTIONS = {
  automation_run_started: 'Automatic run started',
  automation_risk_assessed: 'Risk assessed',
  transfer_proposed: 'Transfer proposed',
  proposal_created: 'Purchase proposed',
  reduction_proposed: 'Order cut proposed',
  automation_plan_prepared: 'Plan prepared',
  pharmacist_email_prepared: 'Morning brief written',
  branch_email_prepared: 'Branch email written',
  approval_denied: 'Approval refused',
  proposal_approved: 'Proposal approved',
  supplier_notification_simulated: 'Supplier notice simulated',
  escalation: 'Escalated to a person'
};
function auditAction(a){
  return AUDIT_ACTIONS[a.action] || String(a.action || '').replace(/_/g, ' ');
}
function auditWho(a){
  if(a.automatic){ return 'scheduler'; }
  var id = a.actorId || 'unknown';
  var person = (window.__SESSIO_PEOPLE__ || {})[id];
  return person && person.name ? person.name + ' (' + id + ')' : id;
}
// Automatic is the scheduled run; a named account is a person; anything else
// (the simulated supplier notice) is the system, not somebody's decision.
function auditTag(a){
  if(a.automatic){ return '<span class="badge auto">Automatic</span>'; }
  var person = (window.__SESSIO_PEOPLE__ || {})[a.actorId || ''];
  if(person){ return '<span class="badge">Person</span>'; }
  return '<span class="badge sys">System</span>';
}
function auditRowHtml(a){
  return '<tr>'
    + '<td class="small" dir="ltr">' + esc(a.eventId) + '</td>'
    + '<td class="small" dir="ltr">' + esc(fmtReal(a.timestamp)) + '</td>'
    + '<td class="small" dir="ltr"><b>' + esc(auditWho(a)) + '</b></td>'
    + '<td class="small">' + esc(a.actorRole || '-') + '</td>'
    + '<td class="small" title="' + esc(a.rationale || '') + '">' + esc(auditAction(a)) + '</td>'
    + '<td class="small" dir="ltr">' + esc((a.previousStatus || '-') + ' \u2192 ' + (a.newStatus || '-')) + '</td>'
    + '<td>' + auditTag(a) + '</td>'
    + '</tr>';
}
function renderAudit(list){
  var rows = (list || []).map(auditRowHtml).join('');
  el('audit').querySelector('tbody').innerHTML = rows || '<tr><td colspan="7" class="note">No events yet.</td></tr>';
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
    // Approved decisions move the projection, so the cards have to stop shouting
    // red and amber when the risk is actually gone.
    var k2card = el('k2').closest ? el('k2').closest('.kpi') : null;
    if(k2card){ k2card.className = 'kpi ' + (d.kpis.totalAtRisk > 0 ? 'bad' : 'good'); }
    var k3card = el('k3').closest ? el('k3').closest('.kpi') : null;
    if(k3card){ k3card.className = 'kpi ' + (d.kpis.firstRiskDate ? 'warn' : 'good'); }
    liveKpis = { totalAtRisk: d.kpis.totalAtRisk, totalScheduled: d.kpis.totalScheduled, firstRiskDate: d.kpis.firstRiskDate };
    var rt = el('autoRisk');
    if(rt){
      rt.textContent = liveKpis.totalAtRisk + ' of ' + liveKpis.totalScheduled + ' · ' +
        (liveKpis.firstRiskDate ? 'first risk ' + fmtDate(liveKpis.firstRiskDate) : 'no first risk');
      rt.className = 'v ' + (liveKpis.totalAtRisk > 0 ? 'bad' : 'good');
    }
    if(d.branchRisk){
      liveBranchRisk = { branches: d.branchRisk, totalAtRisk: d.kpis.totalAtRisk,
                         totalScheduled: d.kpis.totalScheduled, firstRiskDate: d.kpis.firstRiskDate };
      var bb = branchBlocksHtml(liveBranchRisk);
      if(bb){ el('branches').innerHTML = bb; }
    }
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
        + '<div class="s">'
        + '<span class="s-d">' + (day.atRisk > 0 ? ('risk ' + day.atRisk) : (day.operating ? 'safe' : 'closed')) + '</span>'
        + '<span class="s-m">' + (day.atRisk > 0 ? (day.atRisk + ' at risk') : (day.operating ? 'safe' : 'closed')) + '</span>'
        + '</div>'
        + '</div>';
    }
    el('strip').innerHTML = strip;

    // Each KPI ring encodes something this same payload already says, so the
    // glance is real: operating days, the at-risk share of scheduled sessions,
    // how much of the horizon is clear before the first risk, and the level.
    var opDays = 0;
    var firstRisk = -1;
    for(var d0=0;d0<d.days.length;d0++){
      if(d.days[d0].operating){ opDays++; }
      if(firstRisk < 0 && d.days[d0].atRisk > 0){ firstRisk = d0; }
    }
    var totalDays = d.days.length || 1;
    var pctRisk = d.kpis.totalScheduled > 0 ? (d.kpis.totalAtRisk / d.kpis.totalScheduled) : 0;
    var pctClear = firstRisk < 0 ? 1 : (firstRisk / totalDays);
    var pctConf = d.confidence.level === 'high' ? 1 : (d.confidence.level === 'medium' ? 0.62 : 0.3);
    ring('r1', opDays / totalDays, '#0f8b8d');
    ring('r2', pctRisk, '#c0392b');
    ring('r3', pctClear, d.kpis.firstRiskDate ? '#b7791f' : '#1f7a4d');
    ring('r4', pctConf, d.confidence.level === 'high' ? '#1f7a4d' : (d.confidence.level === 'medium' ? '#b7791f' : '#c0392b'));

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
    el('reqnote').textContent = "This number comes from the agent's calculation, not from the model.";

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
  if(t === 'schedule'){ return 'scheduled run of the daily check'; }
  if(t === 'manual'){ return 'manual run of the daily check'; }
  if(t === 'startup'){ return 'automatic run at startup'; }
  if(t === 'reset'){ return 'automatic run at 07:00'; }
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
  // The scenario clock is Dubai time, so show it that way rather than in whatever
  // zone the visitor's laptop happens to be set to.
  var d = new Date(iso);
  var f = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Dubai', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
  var arr = f.formatToParts(d), o = {};
  for(var i=0;i<arr.length;i++){ o[arr[i].type] = arr[i].value; }
  return o.day + '/' + o.month + ' - ' + o.hour + ':' + o.minute;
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

// The brief carries a URL and a link to the attached page; both have to be
// clickable, and nothing else in the message may become markup.
function linkifyMail(text){
  return esc(text).replace(/(https?:\\/\\/[^\\s<]+)/g, function(u){
    return '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>';
  });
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
    (e.attachmentName ? '<div class="row"><span class="k">Attached</span><span dir="ltr">' +
      (e.attachmentHtml
        ? '<a href="/api/outbox/attachment?emailId=' + encodeURIComponent(e.emailId) + '" target="_blank" rel="noopener">' + esc(e.attachmentName) + '</a>'
        : esc(e.attachmentName)) +
      '</span></div>' : '');
  el('mailBody').innerHTML = linkifyMail(e.body);
  el('mailNote').textContent = e.detail;
}

/** The branch blocks, built from whatever projection the caller hands in. */
function branchBlocksHtml(found){
  if(!found){ return ''; }
  var branches = found.branches || [];
  var blocks = '';
  for(var k=0;k<branches.length;k++){
    var br = branches[k];
    var tone = br.atRisk > 0 ? 'bad' : 'good';
    var share = br.sessionsScheduled > 0 ? Math.round((br.atRisk / br.sessionsScheduled) * 100) : 0;
    blocks += '<div class="br-card ' + tone + '">'
      + '<div class="br-top"><span class="br-name">' + esc(br.branchName) + '</span>'
      + '<span class="br-pill ' + tone + '">' + br.atRisk + ' at risk</span></div>'
      + '<div class="br-nums"><span><b>' + br.sessionsScheduled + '</b> sessions</span>'
      + '<span><b>' + (br.firstRiskDate ? fmtDate(br.firstRiskDate) : '-') + '</b> first risk</span></div>'
      + '<div class="br-bar"><i style="width:' + share + '%"></i></div>'
      + '<div class="br-item">' + (br.limitingItemName ? esc(br.limitingItemName) + ' is the limit' : 'nothing limiting') + '</div>'
      + '</div>';
  }
  if(branches.length){
    var allShare = found.totalScheduled > 0 ? Math.round((found.totalAtRisk / found.totalScheduled) * 100) : 0;
    blocks += '<div class="br-card all">'
      + '<div class="br-top"><span class="br-name">All branches</span>'
      + '<span class="br-pill ' + (found.totalAtRisk > 0 ? 'bad' : 'good') + '">' + found.totalAtRisk + ' at risk</span></div>'
      + '<div class="br-nums"><span><b>' + found.totalScheduled + '</b> sessions</span>'
      + '<span><b>' + (found.firstRiskDate ? fmtDate(found.firstRiskDate) : '-') + '</b> first risk</span></div>'
      + '<div class="br-bar"><i style="width:' + allShare + '%"></i></div>'
      + '<div class="br-item">' + (found.totalAtRisk > 0 ? 'a decision is waiting below' : 'no risk in the horizon') + '</div>'
      + '</div>';
  }
  return blocks;
}

// The four KPI tiles come from the same numbers the run already computed, so the
// first paint is the dashboard and not four dashes waiting for /api/state.
function paintBootKpis(boot){
  var run = boot && boot.lastRun;
  if(!run || !run.found){ return; }
  var f = run.found;
  if(el('k1')){ el('k1').textContent = f.totalScheduled; }
  if(el('k1h') && run.read && run.read.horizon){ el('k1h').textContent = run.read.horizon.start + ' to ' + run.read.horizon.end; }
  if(el('k2')){ el('k2').textContent = f.totalAtRisk; }
  if(el('k2h')){ el('k2h').textContent = f.totalAtRisk > 0 ? 'needs a decision now' : 'no risk expected'; }
  if(el('k3')){ el('k3').textContent = f.firstRiskDate ? fmtDate(f.firstRiskDate) : 'none'; }
  if(el('k3h')){ el('k3h').textContent = f.firstRiskDate ? 'stock covers the days before this' : 'stock covers the horizon'; }
  if(f.confidence){
    if(el('k4')){ el('k4').textContent = f.confidence.level === 'high' ? 'High' : (f.confidence.level === 'medium' ? 'Medium' : 'Low'); }
    if(el('k4h') && f.confidence.reasons && f.confidence.reasons.length){ el('k4h').textContent = f.confidence.reasons[0]; }
  }
  if(el('horizon') && run.read && run.read.horizon){ el('horizon').textContent = run.read.horizon.start + ' \u2192 ' + run.read.horizon.end; }
}

var liveBranchRisk = null;
var liveKpis = null;

function renderAutomation(d){
  var sched = d.schedule || {};
  el('autoSchedule').textContent = sched.mode === 'off' ? 'Stopped' : (sched.detail || '-');
  var run = d.lastRun;
  // The demo runs on a simulated clock: show the dataset's stamp, not the wall clock,
  // so the dashboard and the email the run writes cannot disagree.
  el('autoWhen').textContent = run ? fmtReal(run.syntheticNow) + ' · simulated' : 'Not run yet';
  el('autoTrigger').textContent = run ? triggerLabel(run.trigger) : '-';
  var risk = el('autoRisk');
  var riskNow = liveKpis || (run ? run.found : null);
  if(riskNow){
    risk.textContent = riskNow.totalAtRisk + ' of ' + riskNow.totalScheduled + ' · ' +
      (riskNow.firstRiskDate ? 'first risk ' + fmtDate(riskNow.firstRiskDate) : 'no first risk');
    risk.className = 'v ' + (riskNow.totalAtRisk > 0 ? 'bad' : 'good');
  }
  var out = el('autoOutcome');
  out.textContent = outcomeLabel(run);
  out.className = 'v ' + (run ? (run.outcome === 'proposal_prepared' ? 'good' : run.outcome === 'escalated' ? 'warn' : '') : '');
  var line = el('autoSummary');
  var shortLine = 'Not run yet. Press the button to try it now, or wait for the scheduled time.';
  if(run){
    if(run.outcome === 'proposal_prepared'){
      var count = (run.actions || []).length;
      var waiting = Array.isArray(d.pendingProposals) ? d.pendingProposals.length : count;
      if(waiting >= count){ shortLine = count + (count === 1 ? ' action' : ' actions') + ' prepared. Waiting for approval.'; }
      else if(waiting > 0){ shortLine = count + (count === 1 ? ' action' : ' actions') + ' prepared. ' + waiting + ' still waiting for approval.'; }
      else { shortLine = count + (count === 1 ? ' action' : ' actions') + ' prepared. All approved.'; }
    } else if(run.outcome === 'no_risk'){
      shortLine = 'No sessions at risk. Nothing to approve.';
    } else if(run.outcome === 'escalated'){
      shortLine = 'Escalated to a person. The reason is in the audit trail.';
    } else {
      shortLine = run.summary;
    }
  }
  line.textContent = shortLine;
  line.className = 'auto-line' + (run && run.outcome === 'escalated' ? ' warn' : (run && run.outcome === 'error' ? ' bad' : ''));

  renderMail(d);

  // The blocks follow the live projection when the page has one, so an approved
  // decision is visible here as well as in the KPI row.
  var found = liveBranchRisk || (run && run.found) || null;
  el('branches').innerHTML = branchBlocksHtml(found) || '<div class="empty">Not run yet.</div>';

  var acts = (run && run.actions) || [];
  el('planCount').textContent = acts.length;
  var cards = '';
  for(var m=0;m<acts.length;m++){
    var a = acts[m];
    var kind = a.kind === 'transfer' ? 'transfer' : (a.kind === 'purchase' ? 'purchase' : (a.kind === 'cut' ? 'cut' : 'alert'));
    cards += '<div class="p-card ' + kind + '">'
      + '<div class="p-top"><span class="p-badge ' + kind + '">' + kindIcon(kind) + kind + '</span>'
      + '<span class="p-branch">' + esc(a.branchName) + '</span>'
      + '<span class="p-money">' + (a.money ? a.money.toLocaleString('en-US') + ' ' + esc(a.currency) + ((a.kind === 'transfer' || a.kind === 'cut') ? ' not spent' : '') : 'no money') + '</span></div>'
      + '<div class="p-line">' + esc(a.headline) + '</div>'
      + '<div class="p-id" dir="ltr">' + (a.proposalId ? esc(a.proposalId) : 'alert - no proposal') + '</div>'
      + '</div>';
  }
  el('plan').innerHTML = cards || '<div class="empty">Nothing to propose.</div>';

  var pend = d.pendingProposals || [];
  el('pendingCount').textContent = pend.length;
  var pcards = '';
  for(var i=0;i<pend.length;i++){
    var p = pend[i];
    var kind2 = p.kind === 'reduction' ? 'cut' : (p.kind === 'transfer' ? 'transfer' : 'purchase');
    pcards += '<div class="p-card pending ' + kind2 + '">'
      + '<div class="p-top"><span class="p-badge ' + kind2 + '">' + kindIcon(kind2) + kind2 + '</span>'
      + '<span class="p-branch">' + esc(p.supplierName || '-') + '</span>'
      + '<span class="p-money">' + p.quantity + ' units of ' + esc(p.itemId) + '</span></div>'
      + '<div class="p-line">Deliver by ' + p.expectedDelivery + ' - prepared by '
      + (p.preparedBy === 'automation' ? 'the automatic run' : 'the agent') + '</div>'
      + '<div class="p-id" dir="ltr">' + esc(p.proposalId) + '</div>'
      + '<div class="p-actions">'
      + '<select class="role-pick" data-pid="' + esc(p.proposalId) + '">'
      + '<option value="pharmacist"' + (roleChoice[p.proposalId] === 'inventory_clerk' ? '' : ' selected') + '>Pharmacist</option>'
      + '<option value="inventory_clerk"' + (roleChoice[p.proposalId] === 'inventory_clerk' ? ' selected' : '') + '>Inventory clerk</option>'
      + '</select>'
      + '<button class="run mini" data-pid="' + esc(p.proposalId) + '">Approve</button>'
      + '</div>'
      + '</div>';
  }
  el('pending').innerHTML = pcards || '<div class="empty">No proposals waiting for approval.</div>';
  // The panel is repainted on every poll, so the handlers live on the container
  // instead of on each card: a click that straddles a repaint still lands once.

  var audit = d.audit || [];
  var arows = '';
  for(var j=audit.length-1;j>=0;j--){ arows += auditRowHtml(audit[j]); }
  el('autoAudit').querySelector('tbody').innerHTML = arows || '<tr><td colspan="7" class="note">No events yet.</td></tr>';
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

function kindIcon(kind){
  if(kind === 'transfer'){ return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>'; }
  if(kind === 'purchase'){ return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h2l2.2 10.2h9.6L20 8H7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="10" cy="19" r="1.4" fill="currentColor"/><circle cx="17" cy="19" r="1.4" fill="currentColor"/></svg>'; }
  if(kind === 'cut'){ return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="18" r="2.4" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="17" cy="18" r="2.4" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8.5 16 18 4M15.5 16 6 4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>'; }
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 21 19H3L12 4z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 10v4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';
}

function approveFromPanel(proposalId, picker){
  var role = picker ? picker.value : 'pharmacist';
  var msg = el('autoMsg');
  return fetch('/api/approve', {
    method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({ proposalId: proposalId, role: role, userId: role === 'pharmacist' ? 'pharm01' : 'clerk01' })
  }).then(function(r){ return r.json().then(function(d){ return { ok:r.ok, d:d }; }); })
    .then(function(res){
      var d = res.d;
      if(res.ok){ msg.className = 'msg ok'; msg.textContent = d.message || 'Approved.'; }
      else { msg.className = 'msg err'; msg.textContent = d.message || d.error || 'Rejected.'; }
      // On a phone the cards stack, so the answer can land below the fold. Bring it
      // into view; on a wide screen it is already visible and this does nothing.
      if(msg.scrollIntoView){ msg.scrollIntoView({ block:'nearest' }); }
      // The decision moves the projection, so the KPI row has to be re-read too.
      return loadAutomation().then(function(){ return loadState(); });
    });
}

// One listener for the proposal cards, so a repaint cannot orphan a click
// half-way through it. Remember the role someone picked: after a refusal the
// same person should still see the role they chose.
el('pending').addEventListener('click', function(ev){
  var b = ev.target && ev.target.closest ? ev.target.closest('button[data-pid]') : null;
  if(!b){ return; }
  var picker = b.parentNode.querySelector('.role-pick');
  approveFromPanel(b.getAttribute('data-pid'), picker);
});
el('pending').addEventListener('change', function(ev){
  var s = ev.target && ev.target.closest ? ev.target.closest('.role-pick') : null;
  if(!s){ return; }
  roleChoice[s.getAttribute('data-pid')] = s.value;
});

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

el('resetBtn').addEventListener('click', function(){
  var btn = el('resetBtn');
  var msg = el('autoMsg');
  btn.disabled = true; btn.textContent = 'Resetting...';
  fetch('/api/demo/reset?scenario=' + el('scenario').value, { method:'POST' })
    .then(function(r){ return r.json().then(function(d){ return { ok:r.ok, d:d }; }); })
    .then(function(res){
      if(!res.ok){ throw new Error(res.d.error || 'Could not reset the demo.'); }
      msg.className = 'msg'; msg.textContent = '';
      roleChoice = {};
      renderAutomation(res.d);
      return loadState();
    })
    .catch(function(e){ msg.className = 'msg err'; msg.textContent = e.message; })
    .then(function(){ btn.disabled = false; btn.textContent = 'Reset demo'; });
});

el('scenario').addEventListener('change', function(){
  el('steps').innerHTML = '';
  el('answerWrap').classList.add('hidden');
  el('propCard').classList.add('hidden');
  el('agenttag').textContent = 'Ready';
  el('agentErr').textContent = '';
  loadState();
});

el('run').addEventListener('click', function(){
  var btn = el('run');
  btn.disabled = true; btn.textContent = 'Running...';
  el('agentErr').textContent = '';
  el('steps').innerHTML = '<div class="step">The agent is reading the sessions and the stock and running its calculation...</div>';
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
      if(msg.scrollIntoView){ msg.scrollIntoView({ block:'nearest' }); }
      renderAudit(d.audit);
      loadState();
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
  var kpis = document.querySelector('.kpis');
  var all = document.querySelectorAll('main .card');
  var more = document.getElementById('moreCard');
  var patientsCard = document.getElementById('patientsCard');
  var wasteCard = document.getElementById('wasteCard');
  var autoCard = document.getElementById('todayCard');
  var planCard = document.getElementById('planCard');
  var approveCard = document.getElementById('approveCard');
  var prop = document.getElementById('propCard');
  var cols = document.querySelector('.cols');
  function show(n){ if(n){ n.style.display = ''; } }
  function hideAll(){
    kpis.style.display = 'none';
    for(var i=0;i<all.length;i++){ all[i].style.display = 'none'; }
    if(cols){ cols.style.display = ''; }
    if(patientsCard){ patientsCard.style.display = ''; }
    if(wasteCard){ wasteCard.style.display = ''; }
  }
  if(only === 'risk'){ hideAll(); show(kpis); show(autoCard); show(planCard); show(approveCard); }
  else if(only === 'patients'){ hideAll(); show(more); show(patientsCard); }
  else if(only === 'waste'){ hideAll(); show(more); show(wasteCard); }
  else if(only === 'auto'){ hideAll(); show(autoCard); }
  else if(only === 'req'){ hideAll(); show(kpis); show(more); }
  else if(only === 'prop'){ hideAll(); show(kpis); show(more); show(prop); }
  var ds = document.querySelectorAll('details');
  for(var j=0;j<ds.length;j++){ ds[j].open = true; }
}

var wantedScenario = params.get('scenario');
if(wantedScenario === 'baseline' || wantedScenario === 'delay' || wantedScenario === 'stale' || wantedScenario === 'newpatients'){
  el('scenario').value = wantedScenario;
}

var step = params.get('step');
if(window.__SESSIO_BOOT__){ try { paintBootKpis(window.__SESSIO_BOOT__); renderAutomation(window.__SESSIO_BOOT__); } catch(e){} }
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
