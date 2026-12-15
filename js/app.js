/* The HR Office — prototype. Plain JavaScript, no build step, works on GitHub Pages. */
(function () {
  "use strict";

  /* ---------- State ---------- */
  const KEY = "hroffice.case502.v1";
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
  if (!S || S.version !== 1) S = window.seedState();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode: keep in memory */ } };

  /* ---------- Helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${window.ICONS[n] || ""}</svg>`;
  const DAY = 86400000;
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
  const daysFromNow = (iso) => Math.round((new Date(iso) - today()) / DAY);
  const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const fmtMoney = (n) => "EGP " + Math.round(n).toLocaleString("en-US");
  const person = (id) => S.people.find((p) => p.id === id) || { name: "Unknown", tone: "#777", role: "" };
  const who = (id, withRole) => {
    const p = person(id);
    return `<span class="who"><span class="av" style="background:${p.tone}" aria-hidden="true">${esc(p.name[0])}</span>${esc(p.name)}${withRole ? `<span class="small" style="font-weight:400;color:var(--muted)">${esc(p.role)}</span>` : ""}</span>`;
  };
  const ago = (iso) => {
    const h = Math.round((Date.now() - new Date(iso)) / 3600000);
    if (h < 1) return "just now";
    if (h < 48) return h + " h ago";
    return Math.round(h / 24) + " days ago";
  };
  const opts = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(t)}</option>`).join("");
  const peopleOpts = (sel, filter) => opts(S.people.filter(filter || (() => true)).map((p) => [p.id, p.name + ", " + p.role]), sel);
  const nextId = (prefix, list, key = "id") => {
    const n = list.reduce((m, x) => Math.max(m, parseInt(String(x[key]).split("-")[1], 10) || 0), 0) + 1;
    return prefix + "-" + n;
  };
  let toastTimer;
  const toast = (msg) => {
    const t = $("#toast");
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  };

  /* ---------- Derived facts (shared by every tool) ---------- */
  const RULES = ["Dress code", "Personal devices at desk", "Core hours (9:00 to 17:00)", "No food or drinks at desks", "Remote work days", "Deadline extension"];
  const STEPS = [
    { name: "Private reminder", when: "First breach in 90 days" },
    { name: "Written warning", when: "Second breach in 90 days" },
    { name: "Review with HR", when: "Third breach or more" }
  ];
  const BREACH_TYPES = ["Late arrival", "Missed deliverable", "Dress code", "Unapproved absence"];

  const activeExceptions = () => S.exceptions.filter((e) => e.status === "active" && daysFromNow(e.expires) >= 0);
  const concentration = () => {
    const act = activeExceptions();
    const by = {};
    act.forEach((e) => { by[e.person] = (by[e.person] || 0) + 1; });
    const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
    if (!top || act.length < 3) return null;
    return { person: top[0], count: top[1], total: act.length, share: top[1] / act.length };
  };
  const conflicts = () => {
    // Same rule, different answer for different people.
    const out = [];
    RULES.forEach((rule) => {
      const rows = S.exceptions.filter((e) => e.rule === rule && (e.status === "active" || e.status === "denied"));
      const yes = rows.filter((e) => e.status === "active"), no = rows.filter((e) => e.status === "denied");
      if (yes.length && no.length) out.push({ rule, yes, no });
    });
    return out;
  };
  const stepIndexFor = (pid, uptoDate, excludeId) => {
    const end = new Date(uptoDate), start = new Date(end - 90 * DAY);
    const n = S.breaches.filter((b) => b.person === pid && !b.excused && b.id !== excludeId && new Date(b.date) >= start && new Date(b.date) <= end).length;
    return Math.min(n, 2);
  };
  const stepOfRecord = (b) => {
    // Position of this breach among the person's non-excused breaches in the 90 days before it.
    const end = new Date(b.date), start = new Date(end - 90 * DAY);
    const earlier = S.breaches.filter((x) => x.person === b.person && !x.excused && x.id !== b.id && new Date(x.date) >= start && (new Date(x.date) < end || (x.date === b.date && x.id < b.id))).length;
    return Math.min(earlier, 2);
  };
  const recentBreaches = (pid) => S.breaches.filter((b) => b.person === pid && daysFromNow(b.date) >= -90);
  const flags = () => {
    const out = [];
    S.people.forEach((p) => {
      const br = recentBreaches(p.id), exc = br.filter((b) => b.excused).length;
      const ex = activeExceptions().filter((e) => e.person === p.id).length;
      if (br.length >= 2 && exc / br.length >= 0.5) out.push({ person: p.id, kind: "excused", text: `${p.name} had ${exc} of ${br.length} breaches excused in 90 days` });
      if (ex >= 3) out.push({ person: p.id, kind: "exceptions", text: `${p.name} holds ${ex} active exceptions` });
    });
    return out;
  };
  const dutyStatus = (d) => (!d.understudy || d.readiness < 40 ? "breaks" : d.readiness < 70 ? "risk" : "ok");
  const overdueLeaves = () => S.leaves.filter((l) => daysFromNow(l.lastUnplugged) < -365 && !l.planned);
  const openComplaints = () => S.complaints.filter((c) => c.status !== "Resolved");
  const ackOverdue = (c) => !c.acked && (Date.now() - new Date(c.received)) / 3600000 > 48;
  const legacyOpen = () => S.breaches.filter((b) => b.legacy && !b.corrected);
  const apprentice = (pid) => {
    const ds = S.duties.filter((d) => d.owner === pid);
    if (!ds.length) return null;
    const avg = Math.round(ds.reduce((s, d) => s + (d.understudy ? d.readiness : 0), 0) / ds.length);
    return { avg, ok: avg >= 50, count: ds.length };
  };
  const calcResult = () => {
    const c = S.calc;
    const cost = c.disengaged * c.salary * (c.drop / 100) + c.resign * c.salary * (c.replace / 100);
    return { value: c.value, cost, net: c.value - cost };
  };

  /* Status of each lead, used by the board, the rail and the open-leads list. */
  const leads = () => {
    const conc = concentration(), conf = conflicts();
    const exOk = !(conc && conc.share >= 0.5) && !conf.length && !activeExceptions().some((e) => !e.reason || /not recorded/i.test(e.reason));
    const chOpen = openComplaints(), chUnacked = chOpen.filter((c) => !c.acked);
    const fl = flags();
    const broken = S.duties.filter((d) => dutyStatus(d) === "breaks");
    const od = overdueLeaves();
    const legacy = legacyOpen();
    const r = calcResult();
    return [
      { id: "exceptions", title: "Exception log", img: "privileges", ok: exOk, count: conf.length + (conc && conc.share >= 0.5 ? 1 : 0),
        tag: exOk ? "Exceptions are spread fairly and all have a reason" : conc && conc.share >= 0.5 ? `${person(conc.person).name} holds ${conc.count} of ${conc.total} active exceptions` : `Same rule, different answer: ${conf[0] ? conf[0].rule : ""}` },
      { id: "channel", title: "Private channel", img: "rights", ok: chUnacked.length === 0, count: chUnacked.length,
        tag: chUnacked.length ? `${chUnacked.length} new complaint${chUnacked.length > 1 ? "s" : ""} waiting for a reply` : `${chOpen.length} open, every one acknowledged` },
      { id: "ladder", title: "Discipline ladder", img: "hypocrisy", ok: legacy.length === 0, count: legacy.length,
        tag: legacy.length ? `${legacy.length} old decision${legacy.length > 1 ? "s" : ""} to put back on the ladder` : "Every breach is on the same ladder" },
      { id: "monitor", title: "Fairness monitor", img: "motivation", ok: fl.length === 0, count: fl.length,
        tag: fl.length ? fl[0].text : "Nobody is treated differently right now" },
      { id: "coverage", title: "Coverage and time off", img: "root", ok: broken.length === 0 && od.length === 0, count: broken.length + od.length,
        tag: broken.length ? `${broken.length} ${broken.length === 1 ? "duty stops" : "duties stop"} if ${person(broken[0].owner).name} is away` : od.length ? `${person(od[0].person).name} hasn't had 14 days off in over a year` : "The team runs fine with anyone away" },
      { id: "star", title: "Star cost calculator", img: "hisham", ok: r.net >= 0, count: 0, neutral: true,
        tag: r.net >= 0 ? `Net gain of ${fmtMoney(r.net)} a year` : `Costs the team ${fmtMoney(-r.net)} more than he adds` }
    ];
  };

  /* ---------- Navigation ---------- */
  const NAV = [
    { id: "", label: "Case board", icon: "board" },
    { id: "exceptions", label: "Exception log", icon: "log" },
    { id: "channel", label: "Private channel", icon: "channel" },
    { id: "ladder", label: "Discipline ladder", icon: "ladder" },
    { id: "monitor", label: "Fairness monitor", icon: "monitor" },
    { id: "coverage", label: "Coverage and time off", icon: "coverage" },
    { id: "star", label: "Star cost calculator", icon: "calc" }
  ];
  const route = () => (location.hash.replace(/^#\/?/, "").split("?")[0] || "").replace(/^board$/, "");

  function renderRail() {
    const L = leads(), cur = route();
    $("#rail").innerHTML = NAV.map((n) => {
      const l = L.find((x) => x.id === n.id);
      const count = l && !l.neutral && l.count ? `<span class="count" aria-label="${l.count} open">${l.count}</span>` : "";
      return `<a href="#${n.id}"${n.id === cur ? ' aria-current="page"' : ""}>${icon(n.icon)}<span>${n.label}</span>${count}</a>`;
    }).join("") + `<p class="rail-note">Demo data from the case in our video. Everything you change stays in this browser.</p>`;
  }

  /* ---------- Shared page parts ---------- */
  const head = (title, lede, evidence) => `<header class="head"><h1>${title}</h1><p>${lede}</p>${evidence ? `<p class="evidence">${evidence}</p>` : ""}</header>`;
  const foot = `<p class="foot">Prototype built by the Case 502 team for HROB 502. Names come from our video. Nothing you type leaves this browser; use Reset demo to start over.</p>`;
  const chip = (cls, text) => `<span class="chip ${cls}">${text}</span>`;

  /* ================= CASE BOARD ================= */
  const POS = {
    exceptions: { l: 4, t: 4, r: -3 },
    channel: { l: 39, t: 2.5, r: 1.5 },
    ladder: { l: 74, t: 4, r: 3 },
    monitor: { l: 4, t: 58, r: 2 },
    coverage: { l: 39, t: 64, r: -1.5 },
    star: { l: 74, t: 58, r: -2.5 }
  };
  function pageBoard() {
    const L = leads(), solved = L.filter((l) => !l.neutral && l.ok).length, total = L.filter((l) => !l.neutral).length;
    const closed = solved === total;
    const pols = L.map((l) => {
      const p = POS[l.id];
      return `<a class="pol${l.neutral ? " tool" : l.ok ? " ok" : ""}" href="#${l.id}" data-lead="${l.id}" style="left:${p.l}%;top:${p.t}%;transform:rotate(${p.r}deg)">
        <img src="img/${l.img}.jpg" alt="" loading="lazy"><span class="cap">${l.title}</span><span class="tag">${esc(l.tag)}</span></a>`;
    }).join("");
    const open = L.filter((l) => !l.ok && !l.neutral);
    return `<div class="page">
      ${head("Six leads. One office.", "Each photo is one of our fixes, working. A red pin means that problem is still open in the demo data. Open the tool, fix it, and the pin turns green.")}
      <section class="board" aria-label="Case board">
        <svg class="strings" aria-hidden="true"></svg>
        <div class="center"><b>The Office</b><span>Rules for everyone, no exceptions without a record</span>
          <div class="score${closed ? " ok" : ""}">${closed ? `<span class="stamp land">Case closed</span>` : `<b>${solved}/${total}</b><span>leads solved</span>`}</div></div>
        ${pols}
      </section>
      <div class="below">
        <section class="sheet"><h2>Open leads</h2>
          ${open.length ? `<ul class="leads">${open.map((l) => `<li><span class="dot"></span><div><a href="#${l.id}">${l.title}</a><br>${esc(l.tag)}</div></li>`).join("")}</ul>` : `<p>Every lead is solved. The case is closed, and the monitor keeps watching.</p>`}
        </section>
        <section class="sheet"><h2>Persons of interest</h2>
          <ul class="leads">${S.people.map((p) => {
            const ex = activeExceptions().filter((e) => e.person === p.id).length, br = recentBreaches(p.id).length;
            return `<li>${who(p.id)}<div style="margin-left:auto;text-align:right;font-size:14px;color:var(--muted)">${esc(p.role)}<br>${ex} exception${ex === 1 ? "" : "s"}, ${br} breach${br === 1 ? "" : "es"}</div></li>`;
          }).join("")}</ul>
        </section>
      </div>${foot}</div>`;
  }
  function drawStrings() {
    const board = $(".board"); if (!board) return;
    const svg = $("svg.strings", board), bb = board.getBoundingClientRect();
    const c = $(".center", board).getBoundingClientRect();
    const cx = c.left + c.width / 2 - bb.left, cy = c.top - bb.top + 4;
    svg.setAttribute("viewBox", `0 0 ${bb.width} ${bb.height}`);
    svg.innerHTML = $$(".pol", board).map((p) => {
      const r = p.getBoundingClientRect();
      return `<line class="${p.classList.contains("tool") ? "tool" : p.classList.contains("ok") ? "ok" : ""}" x1="${cx}" y1="${cy}" x2="${r.left + r.width / 2 - bb.left}" y2="${r.top - bb.top + 2}"/>`;
    }).join("");
  }

  /* ================= EXCEPTION LOG ================= */
  let exFilter = { person: "all", status: "all" };
  function pageExceptions() {
    const act = activeExceptions(), conc = concentration(), conf = conflicts();
    const exp30 = act.filter((e) => daysFromNow(e.expires) <= 30).length;
    const noReason = act.filter((e) => !e.reason || /not recorded/i.test(e.reason)).length;
    const rows = S.exceptions.filter((e) => (exFilter.person === "all" || e.person === exFilter.person) && (exFilter.status === "all" || e.status === exFilter.status))
      .sort((a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1) || b.created.localeCompare(a.created));
    const confRules = new Set(conf.map((c) => c.rule));
    const statusChip = (e) => e.status === "active" ? (daysFromNow(e.expires) < 0 ? chip("grey", "Ended") : chip("amber", "Active")) : e.status === "denied" ? chip("grey", "Denied") : e.status === "team" ? chip("green", "Now a team rule") : chip("grey", "Revoked");
    return `<div class="page">
      ${head("Every exception, on the record", "When a rule bends for someone, it gets written down: who, which rule, why, who approved it and when it ends. Authorized teams can read the whole log, so nothing is decided in a side conversation.",
        "<strong>Why it matters:</strong> when rules are applied consistently and openly, employee effort rises by up to 60% (Great Place To Work, 2024).")}
      ${conc && conc.share >= 0.5 ? `<div class="alert">${icon("alert")}<p><b>${person(conc.person).name} holds ${conc.count} of ${conc.total} active exceptions (${Math.round(conc.share * 100)}%).</b> New exceptions for him now need a second approver from outside his reporting line.</p></div>` : ""}
      ${conf.map((c) => `<div class="alert amber">${icon("calc")}<p><b>Same rule, different answer: ${esc(c.rule)}.</b> Approved for ${c.yes.map((e) => person(e.person).name).join(", ")}, denied for ${c.no.map((e) => person(e.person).name).join(", ")}.
        <span style="display:inline-flex;gap:8px;margin-left:6px;flex-wrap:wrap"><button class="btn small" data-act="teamrule" data-rule="${esc(c.rule)}">Allow it for everyone</button><button class="btn small ghost" data-act="revokerule" data-rule="${esc(c.rule)}">Revoke it for everyone</button></span></p></div>`).join("")}
      <div class="figures">
        <div class="figure"><b>${act.length}</b><span>active exceptions</span></div>
        <div class="figure"><b>${exp30}</b><span>end in the next 30 days</span></div>
        <div class="figure ${noReason ? "red" : ""}"><b>${noReason}</b><span>with no reason recorded</span></div>
        <div class="figure ${conf.length ? "red" : "green"}"><b>${conf.length}</b><span>rules with mixed answers</span></div>
      </div>
      <section class="sheet"><h2>The log</h2><p class="sub">Visible to HR, the team manager and the leadership team.</p>
          <div class="form row2" style="margin-bottom:12px">
            <label class="f">Person<select id="fxP"><option value="all">Everyone</option>${peopleOpts(exFilter.person)}</select></label>
            <label class="f">Status<select id="fxS">${opts([["all", "All"], ["active", "Active"], ["denied", "Denied"], ["revoked", "Revoked"], ["team", "Now a team rule"]], exFilter.status)}</select></label>
          </div>
          <div class="table-wrap"><table><thead><tr><th>Who</th><th>Rule and exception</th><th>Reason</th><th>Approved by</th><th>Ends</th><th>Status</th><th><span class="sr">Actions</span></th></tr></thead><tbody>
          ${rows.length ? rows.map((e) => {
            const missing = !e.reason || /not recorded/i.test(e.reason);
            const d = daysFromNow(e.expires);
            return `<tr class="${e.status !== "active" ? "dim" : ""} ${confRules.has(e.rule) && e.status === "active" ? "flag" : ""}">
              <td>${who(e.person)}<span class="small">${e.id}</span></td>
              <td><b>${esc(e.rule)}</b><span class="small">${esc(e.detail)}</span></td>
              <td>${missing ? chip("red", "No reason given") : esc(e.reason)}</td>
              <td>${esc(person(e.approvedBy).name)}${e.second ? `<span class="small">and ${esc(person(e.second).name)}</span>` : ""}</td>
              <td>${fmtDate(e.expires)}<span class="small">${e.status === "active" ? (d >= 0 ? "in " + d + " days" : "ended") : ""}</span></td>
              <td>${statusChip(e)}</td>
              <td>${e.status === "active" ? `<button class="btn small ghost" data-act="revoke" data-id="${e.id}">Revoke</button>` : ""}</td></tr>`;
          }).join("") : `<tr><td colspan="7">No exceptions match these filters. Choose Everyone and All to see the full log.</td></tr>`}
          </tbody></table></div>
        </section>
      <div class="cols even">
        <section class="sheet"><h2>Log an exception</h2><p class="sub">A reason and an end date are required. Nothing is open-ended.</p>
          <form class="form" id="exForm" novalidate>
            <label class="f">Who is it for<select name="person">${peopleOpts("hisham", (p) => !p.hr)}</select></label>
            <label class="f">Which rule<select name="rule">${opts(RULES.map((r) => [r, r]), RULES[0])}</select></label>
            <label class="f">What is allowed<input type="text" name="detail" placeholder="For example, works from home on Sundays"></label>
            <label class="f">Why<span class="hint">Specific enough that someone else could judge it.</span><textarea name="reason" placeholder="For example, two-week caregiving need, doctor's note on file"></textarea></label>
            <div class="row2">
              <label class="f">Approved by<select name="approvedBy">${peopleOpts("sherif", (p) => p.id === "sherif" || p.hr || p.id === "seif")}</select></label>
              <label class="f">Ends on<span class="hint">90 days at most</span><input type="date" name="expires" value="${isoDay(Date.now() + 30 * DAY)}"></label>
            </div>
            <div id="secondWrap"></div>
            <p class="err" id="exErr"></p>
            <button class="btn" type="submit">${icon("plus")}Log exception</button>
          </form>
        </section>
        <section class="sheet"><h2>The rules for exceptions</h2><p class="sub">The log enforces these, so nobody has to remember them.</p>
          <ul class="leads">
            <li><span class="dot ok"></span><div><b>Every exception has a reason.</b> Someone else should be able to read it and agree or disagree.</div></li>
            <li><span class="dot ok"></span><div><b>Nothing is open-ended.</b> Exceptions last 90 days at most, then need a new decision.</div></li>
            <li><span class="dot ok"></span><div><b>Nobody approves their own.</b> And a person holding 2 or more needs a second approver from HR.</div></li>
            <li><span class="dot ok"></span><div><b>Same rule, same answer.</b> If one person gets a yes and another a no, the log flags it until it's settled for everyone.</div></li>
            <li><span class="dot ok"></span><div><b>Visible to authorized teams.</b> HR, the team manager and leadership can read the whole log.</div></li>
          </ul></section>
      </div>${foot}</div>`;
  }
  function bindExceptions() {
    const f = $("#exForm");
    const syncSecond = () => {
      const pid = f.person.value, n = activeExceptions().filter((e) => e.person === pid).length;
      $("#secondWrap").innerHTML = n >= 2 ? `<label class="f">Second approver<span class="hint">${esc(person(pid).name)} already holds ${n} active exceptions, so someone outside his reporting line must also approve.</span><select name="second">${peopleOpts("nour", (p) => p.hr)}</select></label>` : "";
    };
    syncSecond();
    f.person.addEventListener("change", syncSecond);
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      const err = $("#exErr"), days = daysFromNow(d.expires);
      if (!d.detail.trim()) return (err.textContent = "Say what is allowed, so the exception can be checked later.");
      if (d.reason.trim().length < 15) return (err.textContent = "Give a reason of at least 15 characters. 'Because he asked' isn't a reason.");
      if (!d.expires || days < 1) return (err.textContent = "Pick an end date after today.");
      if (days > 90) return (err.textContent = "Exceptions can last 90 days at most. Log a new one when this one ends.");
      if (d.approvedBy === d.person) return (err.textContent = "Nobody can approve their own exception.");
      S.exceptions.push({ id: nextId("EX", S.exceptions), person: d.person, rule: d.rule, detail: d.detail.trim(), reason: d.reason.trim(), approvedBy: d.approvedBy, second: d.second || null, created: isoDay(Date.now()), expires: d.expires, status: "active" });
      save(); render(); toast("Exception logged for " + person(d.person).name);
    });
    $("#fxP").addEventListener("change", (e) => { exFilter.person = e.target.value; render(); });
    $("#fxS").addEventListener("change", (e) => { exFilter.status = e.target.value; render(); });
  }

  /* ================= PRIVATE CHANNEL ================= */
  let chTab = "raise", lastReceipt = null, trackCode = "";
  function pageChannel() {
    const open = openComplaints(), unacked = open.filter((c) => !c.acked);
    const tabs = [["raise", "Raise a concern"], ["track", "Track a case"], ["queue", `HR queue (${open.length})`]];
    let body = "";
    if (chTab === "raise") {
      body = lastReceipt ? receipt(lastReceipt) : `<div class="cols"><section class="sheet"><h2>Raise a concern</h2><p class="sub">You're signed in as Ahmed for this demo. Your manager never sees this form.</p>
        <form class="form" id="chForm" novalidate>
          <label class="f">What is it about<select name="category">${opts(["Unfair blame", "Favoritism", "Policy applied unequally", "Disrespect", "Workload", "Something else"].map((x) => [x, x]))}</select></label>
          <fieldset class="choice" style="border:0;padding:0;margin:0"><legend class="f" style="font-weight:600;font-size:14px;margin-bottom:6px">Does it involve your direct manager?</legend>
            <label><input type="radio" name="aboutManager" value="yes" checked><span><b>Yes</b>It goes straight to an independent reviewer in HR.</span></label>
            <label><input type="radio" name="aboutManager" value="no"><span><b>No</b>It still goes to HR first. Your manager is told only if you agree.</span></label></fieldset>
          <label class="f">What happened<span class="hint">Dates, places and who was there help the reviewer most.</span><textarea name="summary" placeholder="On Sunday the client slides were missing and I was blamed, but the task was assigned to someone else."></textarea></label>
          <fieldset class="choice" style="border:0;padding:0;margin:0"><legend class="f" style="font-weight:600;font-size:14px;margin-bottom:6px">How do you want to be identified?</legend>
            <label><input type="radio" name="identity" value="anonymous"><span><b>Anonymous</b>No name is stored. Follow your case with the code you get.</span></label>
            <label><input type="radio" name="identity" value="confidential" checked><span><b>Confidential</b>Only the reviewer sees your name.</span></label></fieldset>
          <p class="err" id="chErr"></p>
          <button class="btn" type="submit">${icon("lock")}Send privately</button>
        </form></section>
        <section class="sheet"><h2>What happens next</h2><ul class="timeline">
          <li><time>Right away</time>You get a case code. It's the only way to follow an anonymous case.</li>
          <li><time>Within 48 hours</time>An independent reviewer acknowledges it.</li>
          <li><time>Within 10 working days</time>You get an answer, with what changed or why not.</li>
          <li><time>After</time>The case stays in the record, so patterns across complaints show up.</li></ul></section></div>`;
    } else if (chTab === "track") {
      const c = S.complaints.find((x) => x.code === trackCode.trim().toUpperCase());
      body = `<div class="cols"><section class="sheet"><h2>Track a case</h2><p class="sub">Enter the code you got when you raised it. Try CASE-7Q2M.</p>
        <form class="form" id="trForm"><label class="f">Case code<input type="text" name="code" value="${esc(trackCode)}" placeholder="CASE-XXXX" autocomplete="off"></label><button class="btn" type="submit">${icon("search")}Find case</button></form>
        ${trackCode && !c ? `<p class="err" style="margin-top:14px">No case has the code ${esc(trackCode)}. Check for typos; codes start with CASE-.</p>` : ""}</section>
        ${c ? `<section class="sheet"><h2>${c.code}</h2><p class="sub">${esc(c.category)}, reviewed by ${esc(person(c.reviewer).name)}</p>
          <p>${c.status === "Resolved" ? chip("green", "Resolved") : c.acked ? chip("amber", c.status) : chip("red", "Waiting for acknowledgement")}</p>
          <ul class="timeline">${c.log.map((x) => `<li><time>${ago(x.at)}</time>${esc(x.text)}</li>`).join("")}</ul>
          ${c.resolution ? `<p><b>Outcome:</b> ${esc(c.resolution)}</p>` : ""}</section>` : ""}</div>`;
    } else {
      body = `<section class="sheet"><h2>HR queue</h2><p class="sub">Only the independent reviewer sees this. Complaints that name the direct manager never reach him.</p>
        <div class="table-wrap"><table><thead><tr><th>Case</th><th>About</th><th>Raised by</th><th>Received</th><th>Deadline</th><th>Status</th><th><span class="sr">Actions</span></th></tr></thead><tbody>
        ${S.complaints.slice().sort((a, b) => (a.status === "Resolved") - (b.status === "Resolved") || b.received.localeCompare(a.received)).map((c) => {
          const hrsLeft = 48 - (Date.now() - new Date(c.received)) / 3600000;
          const dl = c.status === "Resolved" ? "" : !c.acked ? (hrsLeft < 0 ? chip("red", "Reply overdue") : chip("amber", `Reply in ${Math.round(hrsLeft)} h`)) : "Answer within 10 working days";
          return `<tr class="${c.status === "Resolved" ? "dim" : ""}"><td><b>${c.code}</b>${c.aboutManager ? `<span class="small">Routed past ${esc(person("sherif").name)}</span>` : ""}</td>
            <td><b>${esc(c.category)}</b><span class="small">${esc(c.summary)}</span></td>
            <td>${c.identity === "anonymous" ? chip("grey", "Anonymous") : who(c.from)}</td>
            <td>${ago(c.received)}</td><td>${dl}</td>
            <td>${c.status === "Resolved" ? chip("green", "Resolved") : chip(c.acked ? "amber" : "red", c.status)}</td>
            <td style="white-space:nowrap">${c.status === "Resolved" ? "" : !c.acked ? `<button class="btn small" data-act="ack" data-code="${c.code}">Acknowledge</button>` : `<button class="btn small ghost" data-act="resolve" data-code="${c.code}">Resolve</button>`}</td></tr>
            ${resolving === c.code ? `<tr><td colspan="7"><form class="form" id="resForm"><label class="f">What was decided<span class="hint">The person who raised it reads this.</span><textarea name="text" placeholder="Task ownership checked: the slides were assigned to Hisham. Ahmed's record is cleared."></textarea></label><p class="err" id="resErr"></p><div style="display:flex;gap:8px"><button class="btn" type="submit">${icon("check")}Resolve case</button><button class="btn ghost" type="button" data-act="cancelres">Cancel</button></div></form></td></tr>` : ""}`;
        }).join("")}</tbody></table></div></section>`;
    }
    return `<div class="page">
      ${head("Every serious complaint gets heard", "Complaints skip the direct manager. Each one goes to an independent reviewer, gets a deadline for a reply, and can be followed with a code, even when it's anonymous.",
        "<strong>Why it matters:</strong> people who feel respected at work are 55% more engaged (Porath, Harvard Business Review, 2014).")}
      ${unacked.length ? `<div class="alert">${icon("clock")}<p><b>${unacked.length} complaint${unacked.length > 1 ? "s are" : " is"} waiting for a reply.</b> The channel promises an acknowledgement within 48 hours.</p></div>` : `<div class="alert green">${icon("check")}<p><b>Every open complaint has been acknowledged.</b></p></div>`}
      <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${chTab === k}" data-tab="${k}">${t}</button>`).join("")}</div>
      ${body}${foot}</div>`;
  }
  let resolving = null;
  const receipt = (c) => `<div class="cols"><section class="sheet"><h2>Sent privately</h2>
      <div class="receipt"><p style="margin:0">Your case code</p><div class="code">${c.code}</div><p style="margin:0">Save it. It's the only way to follow ${c.identity === "anonymous" ? "an anonymous" : "this"} case.</p></div>
      <ul class="timeline" style="margin-top:18px">${c.log.map((x) => `<li><time>${ago(x.at)}</time>${esc(x.text)}</li>`).join("")}</ul>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="trackthis" data-code="${c.code}">${icon("search")}Track this case</button><button class="btn ghost" data-act="newcase">Raise another</button></div></section>
      <section class="sheet"><h2>Who sees it</h2><p>${c.aboutManager ? `Your complaint names your direct manager, so it went to <b>Nour, HR business partner</b>. Sherif can't see it.` : `It went to <b>Nour, HR business partner</b>. Your manager is told only if you agree.`}</p><p>${c.identity === "anonymous" ? "No name was stored with it." : "Only Nour can see your name."}</p></section></div>`;
  function bindChannel() {
    $$("[data-tab]").forEach((b) => b.addEventListener("click", () => { chTab = b.dataset.tab; lastReceipt = null; render(); }));
    const f = $("#chForm");
    if (f) f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (d.summary.trim().length < 20) return ($("#chErr").textContent = "Describe what happened in at least 20 characters so the reviewer can act on it.");
      const code = "CASE-" + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[O0IL1]/g, "7");
      const now = new Date().toISOString();
      const c = { code, category: d.category, summary: d.summary.trim(), aboutManager: d.aboutManager === "yes", identity: d.identity, from: d.identity === "anonymous" ? null : "ahmed", received: now, acked: null, status: "New", reviewer: "nour",
        log: [{ at: now, text: `Received ${d.identity === "anonymous" ? "anonymously " : ""}through the private channel` }, { at: now, text: d.aboutManager === "yes" ? "Names the direct manager, so routed to Nour (HR) instead of Sherif" : "Routed to Nour (HR)" }] };
      S.complaints.push(c); save(); lastReceipt = c; render(); toast("Sent privately. Case " + code);
    });
    const t = $("#trForm");
    if (t) t.addEventListener("submit", (ev) => { ev.preventDefault(); trackCode = t.code.value.trim().toUpperCase(); render(); });
    const r = $("#resForm");
    if (r) {
      r.text.focus();
      r.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const text = r.text.value.trim();
        if (text.length < 10) return ($("#resErr").textContent = "Write what was decided. The person who raised it will read this.");
        const c = S.complaints.find((x) => x.code === resolving);
        c.status = "Resolved"; c.resolution = text; c.log.push({ at: new Date().toISOString(), text: "Resolved: " + text });
        resolving = null; save(); render(); toast(c.code + " resolved");
      });
    }
  }

  /* ================= DISCIPLINE LADDER ================= */
  function pageLadder() {
    const legacy = legacyOpen();
    const list = S.breaches.slice().sort((a, b) => b.date.localeCompare(a.date));
    return `<div class="page">
      ${head("Same breach, same step", "Every breach goes on the same three-step ladder, whoever it is. Missed work is recorded against whoever owned the task, not whoever was standing closest.",
        "<strong>Why it matters:</strong> when leaders hold everyone to the same standard, people are 3 times as likely to be engaged (Gallup, 2025).")}
      <div class="ladder" aria-label="The three steps">${STEPS.map((s, i) => `<div><b>${i + 1}. ${s.name}</b><span>${s.when}</span></div>`).join("")}</div>
      <p class="sub" style="color:var(--muted);font-size:14px;margin:0 0 22px">No public warnings. No skipping steps. An excused breach needs a written reason, and every excuse shows up in the fairness monitor.</p>
      ${legacy.length ? `<section class="sheet" style="border-color:var(--red)"><h2>Correct the record</h2><p class="sub">Decisions made before the ladder existed. Put each one back on the same steps as everyone else.</p>
        <div class="compare">${legacy.map((b) => {
          const task = b.task && S.tasks.find((t) => t.id === b.task);
          return `<div><p style="margin:0 0 6px">${who(b.person)} ${esc(b.type.toLowerCase())}, ${fmtDate(b.date)}</p><p style="margin:0 0 4px;font-size:14px">${esc(b.note)}</p>
            <p style="margin:0">Then: <span class="was">${esc(b.legacy)}</span></p>
            <p style="margin:0 0 12px">Ladder: <span class="now">${task ? `Recorded against ${person(task.owner).name}, who owned "${esc(task.title)}". ` : ""}${STEPS[stepOfRecord(b)].name}</span></p>
            <button class="btn small" data-act="correct" data-id="${b.id}">${icon("check")}Correct the record</button></div>`;
        }).join("")}</div></section>` : ""}
      <div class="cols" style="margin-top:20px">
        <section class="sheet"><h2>All breaches</h2><p class="sub">Last 90 days count toward the next step.</p>
          <div class="table-wrap"><table><thead><tr><th>Who</th><th>What</th><th>When</th><th>Step</th></tr></thead><tbody>
          ${list.map((b) => {
            const task = b.task && S.tasks.find((t) => t.id === b.task);
            return `<tr class="${daysFromNow(b.date) < -90 ? "dim" : ""}"><td>${who(b.person)}</td><td><b>${esc(b.type)}</b><span class="small">${esc(b.note)}${task ? `. Task owner: ${esc(person(task.owner).name)}` : ""}</span></td><td>${fmtDate(b.date)}</td>
              <td>${b.excused ? chip("grey", "Excused") + `<span class="small">${esc(b.excuseReason || "")}</span>` : chip(stepOfRecord(b) === 0 ? "amber" : "red", STEPS[stepOfRecord(b)].name)}</td></tr>`;
          }).join("")}</tbody></table></div></section>
        <section class="sheet"><h2>Record a breach</h2><p class="sub">The ladder picks the step. You can't choose a harsher or softer one.</p>
          <form class="form" id="brForm" novalidate>
            <label class="f">What happened<select name="type">${opts(BREACH_TYPES.map((x) => [x, x]))}</select></label>
            <div id="brWho"></div>
            <label class="f">Details<input type="text" name="note" placeholder="For example, 2 minutes late"></label>
            <div class="choice"><label><input type="checkbox" name="excused"><span><b>Excuse this breach</b>It won't count toward the next step, and it will show in the fairness monitor.</span></label></div>
            <div id="exWrap"></div>
            <div class="alert green" id="brPreview" style="margin:0"></div>
            <p class="err" id="brErr"></p>
            <button class="btn" type="submit">${icon("plus")}Record breach</button>
          </form></section>
      </div>${foot}</div>`;
  }
  function bindLadder() {
    const f = $("#brForm"); if (!f) return;
    const sync = () => {
      const type = f.type.value;
      if (type === "Missed deliverable") {
        const tid = f.task ? f.task.value : S.tasks[0].id;
        $("#brWho").innerHTML = `<label class="f">Which task<select name="task">${opts(S.tasks.map((t) => [t.id, `${t.title} (due ${fmtDate(t.due)})`]), tid)}</select></label>`;
      } else if (!f.person) {
        $("#brWho").innerHTML = `<label class="f">Who<select name="person">${peopleOpts("youssef", (p) => !p.hr)}</select></label>`;
      }
      const pid = type === "Missed deliverable" ? S.tasks.find((t) => t.id === f.task.value).owner : f.person.value;
      $("#exWrap").innerHTML = f.excused.checked ? `<label class="f">Reason for excusing<input type="text" name="excuseReason" placeholder="For example, hospital visit, note on file"></label>` : "";
      const idx = stepIndexFor(pid, isoDay(Date.now()));
      const n = idx + 1;
      $("#brPreview").innerHTML = `${icon("ladder")}<p>${type === "Missed deliverable" ? `Recorded against <b>${esc(person(pid).name)}</b>, who owns this task. ` : ""}${f.excused.checked ? `Excused: no step, but it will show in the fairness monitor.` : `This is ${esc(person(pid).name)}'s ${["first", "second", "third"][Math.min(idx, 2)]}${idx >= 2 ? " or later" : ""} breach in 90 days, so the step is <b>${STEPS[idx].name}</b>.`}</p>`;
      f.dataset.pid = pid; f.dataset.n = n;
    };
    f.addEventListener("change", (e) => { if (e.target.name === "type") $("#brWho").innerHTML = ""; sync(); });
    sync();
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (!d.note || !d.note.trim()) return ($("#brErr").textContent = "Add a detail, like how late or which deadline.");
      if (d.excused && (!d.excuseReason || d.excuseReason.trim().length < 8)) return ($("#brErr").textContent = "Excusing a breach needs a written reason.");
      const pid = f.dataset.pid;
      const b = { id: nextId("B", S.breaches), person: pid, type: d.type, task: d.task || null, note: d.note.trim(), date: isoDay(Date.now()), excused: !!d.excused, excuseReason: d.excuseReason ? d.excuseReason.trim() : null };
      S.breaches.push(b); save(); render();
      toast(b.excused ? `Excused breach recorded for ${person(pid).name}` : `${STEPS[stepOfRecord(b)].name} for ${person(pid).name}`);
    });
  }

  /* ================= FAIRNESS MONITOR ================= */
  function pageMonitor() {
    const fl = flags();
    const rows = S.people.filter((p) => !p.hr).map((p) => {
      const br = recentBreaches(p.id), exc = br.filter((b) => b.excused), ex = activeExceptions().filter((e) => e.person === p.id).length;
      return { p, br: br.length, exc: exc.length, act: br.length - exc.length, ex, flag: fl.some((f) => f.person === p.id) };
    });
    const others = rows.filter((r) => !r.flag);
    const avgLoad = (arr) => arr.length ? arr.reduce((s, r) => s + r.ex + r.exc, 0) / arr.length : 0;
    const top = rows.slice().sort((a, b) => b.ex + b.exc - (a.ex + a.exc))[0];
    const gap = top ? top.ex + top.exc - avgLoad(rows.filter((r) => r !== top)) : 0;
    const tilt = Math.max(-16, Math.min(0, -gap * 3));
    const excusedList = S.breaches.filter((b) => b.excused && daysFromNow(b.date) >= -90);
    const conf = conflicts();
    return `<div class="page">
      ${head("Fairness needs checking, not trusting", "The monitor reads the exception log and the discipline ladder every day. It flags anyone treated differently, in either direction, and it never switches itself off.")}
      <div class="cols even">
        <section class="sheet"><h2>${fl.length ? "Off balance" : "Balanced, keep checking"}</h2><p class="sub">${fl.length ? `${esc(person(top.p.id).name)} carries ${top.ex} exceptions and ${top.exc} excused breaches. Everyone else averages ${avgLoad(rows.filter((r) => r !== top)).toFixed(1)}.` : "No one stands out right now. The scale never sits perfectly still, so the checks keep running."}</p>
          <svg class="scale" viewBox="-30 -10 480 270" role="img" aria-label="${fl.length ? "Scale tipped toward " + esc(top.p.name) : "Scale nearly level"}">
            <path d="M210 70 L210 222 M150 232 h120" stroke="#000" stroke-width="7" stroke-linecap="round" fill="none"/>
            <g class="beam" style="transform:rotate(${tilt}deg)">
              <path d="M40 70 H380" stroke="#000" stroke-width="7" stroke-linecap="round"/>
              <path d="M60 70 L30 150 M60 70 L90 150 M360 70 L330 150 M360 70 L390 150" stroke="#000" stroke-width="2.5"/>
              <path d="M22 150 h76 a38 20 0 0 1 -76 0z" fill="${fl.length ? "#C8232C" : "#1D8A4B"}"/>
              <path d="M322 150 h76 a38 20 0 0 1 -76 0z" fill="#000"/>
              <text x="60" y="196" text-anchor="middle" fill="${fl.length ? "#C8232C" : "#1D8A4B"}">${fl.length ? esc(top.p.name) : "One person"}</text>
              <text x="360" y="196" text-anchor="middle" fill="#000">The team</text>
            </g>
            <circle cx="210" cy="70" r="9" fill="#000"/>
          </svg></section>
        <section class="sheet"><h2>Flags</h2><p class="sub">Each one links to where it can be fixed.</p>
          ${fl.length || conf.length ? `<ul class="leads">${fl.map((f) => `<li><span class="dot"></span><div><b>${esc(f.text)}</b><br><a href="#${f.kind === "excused" ? "monitor" : "exceptions"}">${f.kind === "excused" ? "Reinstate the excused breaches below" : "Review them in the exception log"}</a></div></li>`).join("")}
            ${conf.map((c) => `<li><span class="dot mid"></span><div><b>Same rule, different answer: ${esc(c.rule)}</b><br><a href="#exceptions">Settle it in the exception log</a></div></li>`).join("")}</ul>` : `<p>${chip("green", "No flags")} Nothing to review today.</p>`}
        </section>
      </div>
      <section class="sheet"><h2>Everyone, side by side</h2><p class="sub">Last 90 days.</p>
        <div class="table-wrap"><table><thead><tr><th>Who</th><th>Active exceptions</th><th>Breaches</th><th>Excused</th><th>Action taken</th><th>Flag</th></tr></thead><tbody>
        ${rows.map((r) => `<tr class="${r.flag ? "flag" : ""}"><td>${who(r.p.id, false)}<span class="small">${esc(r.p.role)}</span></td><td>${r.ex}</td><td>${r.br}</td><td>${r.exc}</td><td>${r.act}</td><td>${r.flag ? chip("red", "Treated differently") : chip("green", "In line")}</td></tr>`).join("")}
        </tbody></table></div></section>
      <div class="cols even" style="margin-top:20px">
        <section class="sheet"><h2>Excused breaches</h2><p class="sub">Excuses are allowed, but they're visible. Reinstate one to put it back on the ladder.</p>
          ${excusedList.length ? `<div class="table-wrap"><table><tbody>${excusedList.map((b) => `<tr><td>${who(b.person)}</td><td><b>${esc(b.type)}</b><span class="small">${esc(b.note)}. Excused because: ${esc(b.excuseReason || "no reason")}</span></td><td><button class="btn small ghost" data-act="reinstate" data-id="${b.id}">Reinstate</button></td></tr>`).join("")}</tbody></table></div>` : `<p>No excused breaches in the last 90 days.</p>`}
        </section>
        <section class="sheet"><h2>Monthly pulse</h2><p class="sub">One anonymous question: "Rules here apply to everyone equally." Percent who agree.</p>
          <div class="pulse">${S.pulse.map((x, i) => `<div class="${i >= 4 ? "after" : ""}"><b>${x.v}%</b><i style="height:${x.v * 1.6}px"></i>${x.m}</div>`).join("")}</div>
          <p style="font-size:13.5px;color:var(--muted);margin:10px 0 0">Green months are after the exception log and private channel went live.</p></section>
      </div>${foot}</div>`;
  }

  /* ================= COVERAGE AND TIME OFF ================= */
  let testPerson = "hisham", testRun = false;
  function pageCoverage() {
    const ds = S.duties.filter((d) => d.owner === testPerson);
    const res = ds.map((d) => ({ d, st: dutyStatus(d) }));
    const breaks = res.filter((r) => r.st === "breaks").length;
    const ownersWithDuties = [...new Set(S.duties.map((d) => d.owner))];
    const ap = apprentice("hisham");
    return `<div class="page">
      ${head("Nobody the team can't live without", "Every critical duty has an understudy. Anyone in a sensitive role takes 14 unplugged days a year, and the team runs their work while they're away. If something breaks, you find out in a normal week, not on client day.",
        "<strong>Why it matters:</strong> 42% of what people know about their job lives only in their head (Panopto). Banks already require two weeks away for sensitive roles (Federal Reserve, SR 96-37).")}
      <section class="sheet"><h2>Run the 14-day test</h2><p class="sub">Pick someone and see what happens to their work if they're unreachable for two weeks.</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin-bottom:16px">
          <label class="f" style="min-width:240px">Who goes away<select id="tp">${opts(ownersWithDuties.map((id) => [id, person(id).name + ", " + person(id).role]), testPerson)}</select></label>
          <button class="btn red" data-act="runtest">${icon("coverage")}Send ${esc(person(testPerson).name)} away for 14 days</button>
        </div>
        ${testRun ? `<div class="cols even"><div class="test-result">${res.map(({ d, st }) => `<div class="d ${st}"><div><b>${esc(d.title)}</b><br><span style="font-size:14px">${d.understudy ? `${esc(person(d.understudy).name)} takes over, ${d.readiness}% ready` : "Nobody else can do this"}</span></div>${st === "breaks" ? chip("red", "Stops") : st === "risk" ? chip("amber", "At risk") : chip("green", "Covered")}</div>`).join("")}</div>
          <div><p style="margin-top:0"><b>${breaks ? `${breaks} of ${ds.length} duties stop without ${esc(person(testPerson).name)}.` : `The team covers all ${ds.length} of ${esc(person(testPerson).name)}'s duties.`}</b> ${breaks ? "Raise the understudy's readiness below, then run the test again." : "This person can take their 14 days."}</p>
          <div class="cal" aria-label="14 days">${Array.from({ length: 14 }, (_, i) => `<span style="${breaks ? "background:var(--red-soft);border-color:var(--red);color:var(--red)" : ""}">${i + 1}</span>`).join("")}</div></div></div>` : ""}
      </section>
      <section class="sheet"><h2>Critical duties</h2><p class="sub">Drag readiness as the understudy learns. 70% or more counts as covered.</p>
        ${ap ? `<div class="alert ${ap.ok ? "green" : "amber"}">${icon("bulb")}<p><b>Apprentice clause: Hisham's perks are ${ap.ok ? "active" : "paused"}.</b> They stay active while his understudies average 50% readiness or more. Right now they average ${ap.avg}%.</p></div>` : ""}
        <div class="table-wrap"><table><thead><tr><th>Duty</th><th>Owner</th><th>Understudy</th><th style="min-width:200px">Readiness</th><th>Status</th></tr></thead><tbody>
        ${S.duties.map((d) => { const st = dutyStatus(d); return `<tr><td><b>${esc(d.title)}</b></td><td>${who(d.owner)}</td>
          <td><select data-und="${d.id}" aria-label="Understudy for ${esc(d.title)}"><option value="">Nobody yet</option>${peopleOpts(d.understudy, (p) => p.id !== d.owner)}</select></td>
          <td><div style="display:flex;gap:10px;align-items:center"><input type="range" min="0" max="100" step="10" value="${d.readiness}" data-ready="${d.id}" ${d.understudy ? "" : "disabled"} aria-label="Readiness for ${esc(d.title)}"><output>${d.understudy ? d.readiness : 0}%</output></div></td>
          <td>${st === "breaks" ? chip("red", "Stops") : st === "risk" ? chip("amber", "At risk") : chip("green", "Covered")}</td></tr>`; }).join("")}
        </tbody></table></div></section>
      <section class="sheet"><h2>Unplugged leave</h2><p class="sub">Sensitive roles take 14 days in a row each year, with no email and no access.</p>
        <div class="table-wrap"><table><thead><tr><th>Who</th><th>Last 14 days off</th><th>Next window</th><th>Status</th></tr></thead><tbody>
        ${S.leaves.map((l) => { const months = Math.round(-daysFromNow(l.lastUnplugged) / 30); const od = months > 12 && !l.planned; return `<tr class="${od ? "flag" : ""}"><td>${who(l.person)}</td><td>${months} months ago</td>
          <td><input type="date" value="${l.planned || ""}" data-leave="${l.person}" aria-label="Plan leave for ${esc(person(l.person).name)}" min="${isoDay(Date.now() + DAY)}"></td>
          <td>${od ? chip("red", "Overdue") : l.planned ? chip("green", "Planned for " + fmtDate(l.planned)) : chip("grey", "Not due yet")}</td></tr>`; }).join("")}
        </tbody></table></div></section>${foot}</div>`;
  }
  function bindCoverage() {
    const tp = $("#tp"); if (tp) tp.addEventListener("change", (e) => { testPerson = e.target.value; testRun = false; render(); });
    $$("[data-und]").forEach((s) => s.addEventListener("change", () => {
      const d = S.duties.find((x) => x.id === s.dataset.und); d.understudy = s.value || null; if (!d.understudy) d.readiness = 0; save(); render();
      toast(d.understudy ? `${person(d.understudy).name} is now understudy for ${d.title}` : `${d.title} has no understudy`);
    }));
    $$("[data-ready]").forEach((r) => {
      r.addEventListener("input", () => { r.nextElementSibling.textContent = r.value + "%"; });
      r.addEventListener("change", () => { const d = S.duties.find((x) => x.id === r.dataset.ready); d.readiness = +r.value; save(); render(); });
    });
    $$("[data-leave]").forEach((i) => i.addEventListener("change", () => {
      const l = S.leaves.find((x) => x.person === i.dataset.leave); l.planned = i.value || null; save(); render();
      if (l.planned) toast(`14 unplugged days planned for ${person(l.person).name}`);
    }));
  }

  /* ================= STAR COST CALCULATOR ================= */
  const CALC = [
    { k: "value", label: "Extra value the star brings per year", min: 0, max: 2000000, step: 50000, fmt: fmtMoney },
    { k: "salary", label: "Average teammate salary per year", min: 120000, max: 1200000, step: 20000, fmt: fmtMoney },
    { k: "disengaged", label: "Teammates who have checked out", min: 0, max: 10, step: 1, fmt: (v) => v + (v === 1 ? " person" : " people") },
    { k: "drop", label: "Output lost per checked-out teammate", min: 0, max: 40, step: 1, fmt: (v) => v + "%" },
    { k: "resign", label: "Teammates likely to resign this year", min: 0, max: 5, step: 1, fmt: (v) => v + (v === 1 ? " person" : " people") },
    { k: "replace", label: "Cost to replace one person", min: 20, max: 150, step: 5, fmt: (v) => v + "% of salary" }
  ];
  function pageStar() {
    const r = calcResult(), max = Math.max(r.value, r.cost, 1);
    const fl = flags().some((f) => f.person === "hisham"), ap = apprentice("hisham");
    const conds = [
      { ok: r.net >= 0, text: "His results outweigh what the team loses" },
      { ok: !fl, text: "No fairness flags against him" },
      { ok: ap ? ap.ok : true, text: "His understudies are at least 50% ready" }
    ];
    const met = conds.filter((c) => c.ok).length;
    return `<div class="page">
      ${head("What does the star really cost?", "Before granting special treatment, put a number on it. Count what the star adds, then what the team loses around him: people who check out, and people who leave.",
        "<strong>The research:</strong> across about 50,000 workers, avoiding one toxic worker saved $12,489, while a top 1% superstar added $5,303. Avoiding the bad hire was worth about twice as much (Housman and Minor, Harvard Business School).")}
      <div class="cols">
        <section class="sheet"><h2>The numbers</h2><p class="sub">Defaults are our estimate for the team in the video. Change any of them.</p>
          <form class="form" id="calcForm">${CALC.map((c) => `<label class="f"><span style="display:flex;justify-content:space-between;gap:10px"><span>${c.label}</span><output id="o_${c.k}">${c.fmt(S.calc[c.k])}</output></span>
            <input type="range" name="${c.k}" min="${c.min}" max="${c.max}" step="${c.step}" value="${S.calc[c.k]}"></label>`).join("")}</form></section>
        <section class="sheet" aria-live="polite"><h2>The verdict</h2>
          <div class="bars">
            <div class="bar"><span>What he adds</span><div style="width:${(r.value / max) * 100}%;background:var(--green)">${fmtMoney(r.value)}</div></div>
            <div class="bar"><span>What it costs the team</span><div style="width:${(r.cost / max) * 100}%;background:var(--red)">${fmtMoney(r.cost)}</div></div>
          </div>
          <p class="verdict ${r.net >= 0 ? "green" : "red"}">${r.net >= 0 ? (r.cost > r.value * 0.5 ? "Worth keeping, on the same rules" : "A clear net gain") : "He costs more than he brings"}</p>
          <p style="margin:0 0 18px">Net per year: <b>${r.net >= 0 ? "" : "minus "}${fmtMoney(Math.abs(r.net))}</b></p>
          <h3>Can he have special privileges?</h3>
          <p style="font-size:14px;color:var(--muted);margin:0 0 8px">Only when results and behaviour are both there, and he isn't a single point of failure.</p>
          <ul class="leads">${conds.map((c) => `<li><span class="dot ${c.ok ? "ok" : ""}"></span><div>${esc(c.text)}</div></li>`).join("")}</ul>
          <p style="margin:6px 0 0"><b>${met === 3 ? "Yes, privileges can be granted, and logged." : `Not yet: ${3 - met} of 3 conditions missing.`}</b></p>
        </section>
      </div>${foot}</div>`;
  }
  function bindStar() {
    const f = $("#calcForm"); if (!f) return;
    f.addEventListener("input", (e) => {
      const c = CALC.find((x) => x.k === e.target.name); if (!c) return;
      S.calc[c.k] = +e.target.value; $("#o_" + c.k).textContent = c.fmt(+e.target.value);
    });
    f.addEventListener("change", () => { save(); const y = scrollY; render(); scrollTo(0, y); });
  }

  /* ---------- Global actions ---------- */
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]"); if (!b) return;
    const a = b.dataset.act;
    if (a === "revoke") { const e = S.exceptions.find((x) => x.id === b.dataset.id); e.status = "revoked"; save(); render(); toast(`${e.id} revoked`); }
    if (a === "teamrule" || a === "revokerule") {
      const rule = b.dataset.rule;
      S.exceptions.filter((e) => e.rule === rule && (e.status === "active" || e.status === "denied")).forEach((e) => { e.status = a === "teamrule" ? "team" : "revoked"; });
      save(); render(); toast(a === "teamrule" ? `"${rule}" relaxed for the whole team` : `"${rule}" now applies to everyone`);
    }
    if (a === "ack") { const c = S.complaints.find((x) => x.code === b.dataset.code); c.acked = new Date().toISOString(); c.status = "Under review"; c.log.push({ at: c.acked, text: "Acknowledged by Nour" }); save(); render(); toast(c.code + " acknowledged"); }
    if (a === "resolve") { resolving = b.dataset.code; render(); }
    if (a === "cancelres") { resolving = null; render(); }
    if (a === "trackthis") { chTab = "track"; trackCode = b.dataset.code; lastReceipt = null; render(); }
    if (a === "newcase") { lastReceipt = null; render(); }
    if (a === "correct") {
      const br = S.breaches.find((x) => x.id === b.dataset.id); br.corrected = true;
      if (br.task) { const t = S.tasks.find((x) => x.id === br.task); br.person = t.owner; }
      save(); render(); toast("Record corrected");
    }
    if (a === "reinstate") { const br = S.breaches.find((x) => x.id === b.dataset.id); br.excused = false; br.excuseReason = null; save(); render(); toast(`Back on the ladder: ${STEPS[stepOfRecord(br)].name} for ${person(br.person).name}`); }
    if (a === "runtest") { testRun = true; render(); }
  });
  let resetArmed = null;
  $("#resetDemo").addEventListener("click", (ev) => {
    const btn = ev.currentTarget;
    if (!resetArmed) {
      btn.textContent = "Click again to reset";
      resetArmed = setTimeout(() => { btn.textContent = "Reset demo"; resetArmed = null; }, 3000);
      return;
    }
    clearTimeout(resetArmed); resetArmed = null; btn.textContent = "Reset demo";
    S = window.seedState(); save(); exFilter = { person: "all", status: "all" }; chTab = "raise"; lastReceipt = null; trackCode = ""; testRun = false; render(); toast("Demo data reset");
  });

  /* ---------- Render ---------- */
  const PAGES = { "": [pageBoard, null], exceptions: [pageExceptions, bindExceptions], channel: [pageChannel, bindChannel], ladder: [pageLadder, bindLadder], monitor: [pageMonitor, null], coverage: [pageCoverage, bindCoverage], star: [pageStar, bindStar] };
  let lastRoute = null;
  function render() {
    const r = PAGES[route()] ? route() : "";
    const [view, bind] = PAGES[r];
    $("#main").innerHTML = view();
    if (bind) bind();
    renderRail();
    if (r === "") requestAnimationFrame(drawStrings);
    const t = NAV.find((n) => n.id === r);
    document.title = (t && t.id ? t.label + " | " : "") + "The HR Office: case 502";
    if (lastRoute !== r) { scrollTo(0, 0); if (lastRoute !== null) $("#main").focus({ preventScroll: true }); lastRoute = r; }
  }
  addEventListener("hashchange", render);
  addEventListener("resize", () => { if (route() === "") drawStrings(); });
  render();
})();
