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


  /* ---------- What each tool fixes, and why it's worth it ---------- */
  const META = {
    exceptions: { title: "Exception log", icon: "log", img: "privileges", fixes: "Special privileges for the star", stat: "+60%", statText: "employee effort when rules are seen as fair", src: "Great Place To Work, 2024" },
    channel: { title: "Private channel", icon: "channel", img: "rights", fixes: "Rights ignored by the manager", stat: "+55%", statText: "engagement when people feel respected", src: "Porath, HBR, 2014" },
    ladder: { title: "Discipline ladder", icon: "ladder", img: "hypocrisy", fixes: "Hypocrisy in discipline", stat: "3×", statText: "as likely to be engaged when everyone is held accountable", src: "Gallup, 2025" },
    monitor: { title: "Fairness monitor", icon: "monitor", img: "motivation", fixes: "Favoritism creeping back", stat: "84%", statText: "of executives see favoritism, only 23% admit to it", src: "Georgetown University" },
    coverage: { title: "Coverage", icon: "coverage", img: "root", fixes: "Depending on one employee", stat: "42%", statText: "of job knowledge lives only in one person's head", src: "Panopto" },
    star: { title: "Star cost", icon: "calc", img: "hisham", fixes: "Overvaluing the star", stat: "2×", statText: "avoiding one toxic worker beats hiring a superstar", src: "Housman and Minor, HBS" }
  };
  const ORDER = ["exceptions", "channel", "ladder", "monitor", "coverage", "star"];
  const route = () => {
    const r = location.hash.replace(/^#\/?/, "");
    return META[r] ? r : "";
  };
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  const chip = (cls, text) => `<span class="chip ${cls}">${text}</span>`;
  const leadState = (l) => (l.neutral ? "tool" : l.ok ? "ok" : "");

  /* ================= DASHBOARD ================= */
  function pageBoard() {
    const L = leads(), cases = L.filter((l) => !l.neutral), solved = cases.filter((l) => l.ok).length, closed = solved === cases.length;
    return `<section class="case"><div class="wrap">
        <h1>Case 502</h1>
        <div class="count${closed ? " ok" : ""}">${closed ? `<span class="stamp">Case closed</span>` : `<b>${solved}/${cases.length}</b><span>leads solved</span>`}</div>
        <p>Rules for everyone. Fix a lead and its pin turns green.</p>
        <div class="progress" aria-hidden="true">${cases.map((l) => `<i class="${l.ok ? "ok" : ""}"></i>`).join("")}</div>
      </div></section>
      <div class="wrap"><div class="tiles">${ORDER.map((id) => {
        const m = META[id], l = L.find((x) => x.id === id), st = leadState(l);
        return `<a class="tile" href="#${id}"><span class="pin ${st}" aria-hidden="true"></span>
          <span class="ph"><img src="img/${m.img}.jpg" alt=""></span>
          <h2>${m.title}</h2>
          <p class="fix">Fixes <b>${m.fixes.toLowerCase()}</b></p>
          <span class="val"><b>${m.stat}</b><span>${m.statText}</span></span>
          <span class="st ${st}">${esc(l.tag)}</span></a>`;
      }).join("")}</div>
      <p class="credit">Prototype by the Case 502 team, HROB 502. Demo data from our video, stored only in this browser.</p></div>`;
  }

  /* Shared header for every tool */
  function chips(cur) {
    const L = leads();
    return `<nav class="chips" aria-label="Tools"><a href="#board">${icon("board")}<span class="sr">Case board</span></a>${ORDER.map((id) => {
      const l = L.find((x) => x.id === id);
      return `<a href="#${id}"${id === cur ? ' aria-current="page"' : ""}><span class="d ${leadState(l)}"></span>${META[id].title}</a>`;
    }).join("")}</nav>`;
  }
  function fhead(id) {
    const m = META[id], l = leads().find((x) => x.id === id);
    return `<header class="fhead"><h1>${m.title}</h1>
      <p class="fix">${l.ok && !l.neutral ? chip("green", "Solved") : chip(l.neutral ? "amber" : "red", "Fixes")} <s>${m.fixes}</s></p>
      <div class="value"><b>${m.stat}</b><span>${m.statText}<small>${m.src}</small></span></div></header>`;
  }

  /* ================= EXCEPTION LOG ================= */
  function pageExceptions() {
    const conc = concentration(), conf = conflicts();
    const rows = S.exceptions.slice().sort((a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1) || b.created.localeCompare(a.created));
    const confRules = new Set(conf.map((c) => c.rule));
    const st = (e) => e.status === "active" ? (daysFromNow(e.expires) < 0 ? chip("grey", "Ended") : chip("amber", `${daysFromNow(e.expires)}d left`)) : e.status === "denied" ? chip("grey", "Denied") : e.status === "team" ? chip("green", "Team rule") : chip("grey", "Revoked");
    return `${conc && conc.share >= 0.5 ? `<div class="alert"><p><b>${person(conc.person).name} holds ${conc.count} of ${conc.total} active exceptions.</b> His next one needs a second approver from HR.</p></div>` : ""}
      ${conf.map((c) => `<div class="alert amber"><p><b>Same rule, different answer.</b> "${esc(c.rule)}": yes for ${c.yes.map((e) => person(e.person).name).join(", ")}, no for ${c.no.map((e) => person(e.person).name).join(", ")}.</p>
        <div class="acts"><button class="btn sm" data-act="teamrule" data-rule="${esc(c.rule)}">Allow for everyone</button><button class="btn sm ghost" data-act="revokerule" data-rule="${esc(c.rule)}">Ban for everyone</button></div></div>`).join("")}
      <section class="card"><h2>The log</h2><ul class="items">${rows.map((e) => {
        const missing = !e.reason || /not recorded/i.test(e.reason);
        return `<li class="${e.status !== "active" ? "dim" : ""} ${confRules.has(e.rule) && e.status === "active" ? "flag" : ""}">
          <span class="av" style="background:${person(e.person).tone}" aria-hidden="true">${person(e.person).name[0]}</span>
          <div><div class="t">${esc(person(e.person).name)}: ${esc(e.detail)}</div><div class="s">${esc(e.rule)}. ${missing ? `<span style="color:var(--red);font-weight:700">No reason given.</span>` : "Why: " + esc(e.reason)} Approved by ${esc(person(e.approvedBy).name)}.</div></div>
          <div class="r">${st(e)}${e.status === "active" ? `<button class="btn sm ghost" data-act="revoke" data-id="${e.id}">Revoke</button>` : ""}</div></li>`;
      }).join("")}</ul>
      <details class="add"><summary class="btn wide">${icon("plus")}Log an exception</summary>
        <form class="form" id="exForm" novalidate>
          <div class="two"><label class="f">Who<select name="person">${peopleOpts("hisham", (p) => !p.hr)}</select></label>
          <label class="f">Rule<select name="rule">${opts(RULES.map((r) => [r, r]), RULES[0])}</select></label></div>
          <label class="f">What's allowed<input type="text" name="detail" placeholder="Works from home on Sundays"></label>
          <label class="f">Why<input type="text" name="reason" placeholder="Caregiving need, note on file"></label>
          <div class="two"><label class="f">Approved by<select name="approvedBy">${peopleOpts("sherif", (p) => p.id === "sherif" || p.hr || p.id === "seif")}</select></label>
          <label class="f">Ends (max 90 days)<input type="date" name="expires" value="${isoDay(Date.now() + 30 * DAY)}"></label></div>
          <div id="secondWrap"></div><p class="err" id="exErr"></p>
          <button class="btn" type="submit">Log exception</button></form></details></section>`;
  }
  function bindExceptions() {
    const f = $("#exForm"); if (!f) return;
    const syncSecond = () => {
      const pid = f.person.value, n = activeExceptions().filter((e) => e.person === pid).length;
      $("#secondWrap").innerHTML = n >= 2 ? `<label class="f">Second approver (${esc(person(pid).name)} holds ${n})<select name="second">${peopleOpts("nour", (p) => p.hr)}</select></label>` : "";
    };
    syncSecond(); f.person.addEventListener("change", syncSecond);
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f)), err = $("#exErr"), days = daysFromNow(d.expires);
      if (!d.detail.trim()) return (err.textContent = "Say what's allowed.");
      if (d.reason.trim().length < 12) return (err.textContent = "Give a real reason. \"He asked\" isn't one.");
      if (!d.expires || days < 1 || days > 90) return (err.textContent = "Pick an end date within the next 90 days.");
      if (d.approvedBy === d.person) return (err.textContent = "Nobody approves their own exception.");
      S.exceptions.push({ id: nextId("EX", S.exceptions), person: d.person, rule: d.rule, detail: d.detail.trim(), reason: d.reason.trim(), approvedBy: d.approvedBy, second: d.second || null, created: isoDay(Date.now()), expires: d.expires, status: "active" });
      save(); render(); toast("Exception logged for " + person(d.person).name);
    });
  }

  /* ================= PRIVATE CHANNEL ================= */
  let chTab = "raise", lastReceipt = null, trackCode = "", resolving = null;
  function pageChannel() {
    const open = openComplaints();
    const tabs = [["raise", "Raise"], ["track", "Track"], ["queue", `HR queue (${open.length})`]];
    let body = "";
    if (chTab === "raise") {
      body = lastReceipt ? `<section class="card"><h2>Sent privately</h2>
          <div class="receipt"><div class="s">Your case code</div><div class="code">${lastReceipt.code}</div><div class="s">${lastReceipt.aboutManager ? "Went to Nour in HR. Sherif can't see it." : "Went to Nour in HR."} ${lastReceipt.identity === "anonymous" ? "No name stored." : "Only Nour sees your name."} Reply within 48 hours.</div></div>
          <div class="acts" style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn" data-act="trackthis" data-code="${lastReceipt.code}">Track it</button><button class="btn ghost" data-act="newcase">Raise another</button></div></section>`
        : `<section class="card"><h2>Raise a concern</h2><form class="form" id="chForm" novalidate>
          <label class="f">About<select name="category">${opts(["Unfair blame", "Favoritism", "Policy applied unequally", "Disrespect", "Something else"].map((x) => [x, x]))}</select></label>
          <label class="f">What happened<textarea name="summary" placeholder="I was blamed for client slides that were assigned to someone else."></textarea></label>
          <div class="f" style="font-weight:700;font-size:14px">Involves my manager?</div>
          <div class="seg"><label><input type="radio" name="aboutManager" value="yes" checked><b>Yes</b>Skips him entirely</label><label><input type="radio" name="aboutManager" value="no"><b>No</b>Still goes to HR</label></div>
          <div class="seg"><label><input type="radio" name="identity" value="anonymous"><b>Anonymous</b>No name stored</label><label><input type="radio" name="identity" value="confidential" checked><b>Confidential</b>Only HR sees it</label></div>
          <p class="err" id="chErr"></p><button class="btn" type="submit">${icon("lock")}Send privately</button></form>
          <p class="s" style="margin:10px 0 0;font-size:13px;color:var(--muted)">Signed in as Ahmed for this demo.</p></section>`;
    } else if (chTab === "track") {
      const c = S.complaints.find((x) => x.code === trackCode.trim().toUpperCase());
      body = `<section class="card"><form class="form" id="trForm"><label class="f">Case code<input type="text" name="code" value="${esc(trackCode)}" placeholder="Try CASE-7Q2M" autocomplete="off"></label><button class="btn" type="submit">${icon("search")}Find case</button></form>
        ${trackCode && !c ? `<p class="err" style="margin-top:10px">No case has the code ${esc(trackCode)}.</p>` : ""}
        ${c ? `<div style="margin-top:16px"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b>${c.code}</b>${c.status === "Resolved" ? chip("green", "Resolved") : c.acked ? chip("amber", c.status) : chip("red", "Waiting for reply")}</div>
          <ul class="items" style="margin-top:8px">${c.log.map((x) => `<li><span></span><div class="s">${esc(x.text)}</div><div class="r s">${ago(x.at)}</div></li>`).join("")}</ul>
          ${c.resolution ? `<p style="margin:8px 0 0"><b>Outcome:</b> ${esc(c.resolution)}</p>` : ""}</div>` : ""}</section>`;
    } else {
      body = `<section class="card"><h2>HR queue</h2><ul class="items">${S.complaints.slice().sort((a, b) => (a.status === "Resolved") - (b.status === "Resolved") || b.received.localeCompare(a.received)).map((c) => {
        const left = 48 - (Date.now() - new Date(c.received)) / 3600000;
        const due = c.status === "Resolved" ? chip("green", "Resolved") : !c.acked ? (left < 0 ? chip("red", "Overdue") : chip("red", `Reply in ${Math.round(left)}h`)) : chip("amber", "Under review");
        return `<li class="${c.status === "Resolved" ? "dim" : ""}"><span class="av" style="background:${c.identity === "anonymous" ? "#777" : person(c.from).tone}" aria-hidden="true">${c.identity === "anonymous" ? "?" : person(c.from).name[0]}</span>
          <div><div class="t">${esc(c.category)}</div><div class="s">"${esc(c.summary)}" ${c.aboutManager ? "Routed past Sherif." : ""}</div></div>
          <div class="r">${due}${c.status === "Resolved" ? "" : !c.acked ? `<button class="btn sm" data-act="ack" data-code="${c.code}">Acknowledge</button>` : `<button class="btn sm ghost" data-act="resolve" data-code="${c.code}">Resolve</button>`}</div>
          ${resolving === c.code ? `<form class="form" id="resForm" style="grid-column:1/-1;margin-top:8px"><input type="text" name="text" placeholder="What was decided"><p class="err" id="resErr"></p><div style="display:flex;gap:8px"><button class="btn sm" type="submit">Resolve case</button><button class="btn sm ghost" type="button" data-act="cancelres">Cancel</button></div></form>` : ""}</li>`;
      }).join("")}</ul></section>`;
    }
    return `<div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${chTab === k}" data-tab="${k}">${t}</button>`).join("")}</div>${body}`;
  }
  function bindChannel() {
    $$("[data-tab]").forEach((b) => b.addEventListener("click", () => { chTab = b.dataset.tab; lastReceipt = null; render(); }));
    const f = $("#chForm");
    if (f) f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (d.summary.trim().length < 15) return ($("#chErr").textContent = "Add a little more detail so HR can act on it.");
      const code = "CASE-" + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[O0IL1]/g, "7");
      const now = new Date().toISOString();
      const c = { code, category: d.category, summary: d.summary.trim(), aboutManager: d.aboutManager === "yes", identity: d.identity, from: d.identity === "anonymous" ? null : "ahmed", received: now, acked: null, status: "New", reviewer: "nour",
        log: [{ at: now, text: `Received ${d.identity === "anonymous" ? "anonymously" : "privately"}` }, { at: now, text: d.aboutManager === "yes" ? "Routed to Nour (HR), not Sherif" : "Routed to Nour (HR)" }] };
      S.complaints.push(c); save(); lastReceipt = c; render(); toast("Sent privately: " + code);
    });
    const t = $("#trForm");
    if (t) t.addEventListener("submit", (ev) => { ev.preventDefault(); trackCode = t.code.value.trim().toUpperCase(); render(); });
    const r = $("#resForm");
    if (r) {
      r.text.focus();
      r.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const text = r.text.value.trim();
        if (text.length < 8) return ($("#resErr").textContent = "Write what was decided.");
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
    return `<div class="ladder" aria-label="The three steps">${STEPS.map((s, i) => `<div><b>${i + 1}. ${s.name}</b><span>${["1st breach", "2nd breach", "3rd or more"][i]}</span></div>`).join("")}</div>
      ${legacy.length ? `<section class="card" style="border-color:var(--red);margin-top:14px"><h2>Correct the record</h2><ul class="items">${legacy.map((b) => {
        const task = b.task && S.tasks.find((t) => t.id === b.task);
        return `<li><span class="av" style="background:${person(b.person).tone}" aria-hidden="true">${person(b.person).name[0]}</span>
          <div><div class="t">${esc(person(b.person).name)}: ${esc(b.note)}</div><div class="s"><span class="was">${esc(b.legacy)}</span><br><span class="now">${task ? `Owner ${person(task.owner).name}: ` : ""}${STEPS[stepOfRecord(b)].name}</span></div></div>
          <div class="r"><button class="btn sm" data-act="correct" data-id="${b.id}">Fix</button></div></li>`;
      }).join("")}</ul></section>` : ""}
      <section class="card" style="margin-top:14px"><h2>Breaches</h2><ul class="items">${list.map((b) => {
        const task = b.task && S.tasks.find((t) => t.id === b.task);
        return `<li class="${daysFromNow(b.date) < -90 ? "dim" : ""}"><span class="av" style="background:${person(b.person).tone}" aria-hidden="true">${person(b.person).name[0]}</span>
          <div><div class="t">${esc(person(b.person).name)}: ${esc(b.type.toLowerCase())}</div><div class="s">${esc(b.note)}${task ? `, owner ${esc(person(task.owner).name)}` : ""}. ${fmtDate(b.date)}</div></div>
          <div class="r">${b.excused ? chip("grey", "Excused") : chip(stepOfRecord(b) === 0 ? "amber" : "red", STEPS[stepOfRecord(b)].name)}</div></li>`;
      }).join("")}</ul>
      <details class="add"><summary class="btn wide">${icon("plus")}Record a breach</summary>
        <form class="form" id="brForm" novalidate>
          <label class="f">What happened<select name="type">${opts(BREACH_TYPES.map((x) => [x, x]))}</select></label>
          <div id="brWho"></div>
          <label class="f">Details<input type="text" name="note" placeholder="2 minutes late"></label>
          <label class="check"><input type="checkbox" name="excused">Excuse it (shows in the fairness monitor)</label>
          <div id="exWrap"></div>
          <div class="alert green" id="brPreview" style="margin:0"></div>
          <p class="err" id="brErr"></p><button class="btn" type="submit">Record breach</button></form></details></section>`;
  }
  function bindLadder() {
    const f = $("#brForm"); if (!f) return;
    const sync = () => {
      const type = f.type.value;
      if (type === "Missed deliverable") {
        const tid = f.task ? f.task.value : S.tasks[0].id;
        $("#brWho").innerHTML = `<label class="f">Task<select name="task">${opts(S.tasks.map((t) => [t.id, t.title]), tid)}</select></label>`;
      } else if (!f.person) {
        $("#brWho").innerHTML = `<label class="f">Who<select name="person">${peopleOpts("youssef", (p) => !p.hr)}</select></label>`;
      }
      const pid = type === "Missed deliverable" ? S.tasks.find((t) => t.id === f.task.value).owner : f.person.value;
      $("#exWrap").innerHTML = f.excused.checked ? `<label class="f">Reason<input type="text" name="excuseReason" placeholder="Hospital visit, note on file"></label>` : "";
      const idx = stepIndexFor(pid, isoDay(Date.now()));
      $("#brPreview").innerHTML = `<p>${type === "Missed deliverable" ? `Goes to the owner, <b>${esc(person(pid).name)}</b>. ` : ""}${f.excused.checked ? "Excused: no step, but it's visible." : `Step for ${esc(person(pid).name)}: <b>${STEPS[idx].name}</b>`}</p>`;
      f.dataset.pid = pid;
    };
    f.addEventListener("change", (e) => { if (e.target.name === "type") $("#brWho").innerHTML = ""; sync(); });
    sync();
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (!d.note || !d.note.trim()) return ($("#brErr").textContent = "Add a detail, like how late.");
      if (d.excused && (!d.excuseReason || d.excuseReason.trim().length < 6)) return ($("#brErr").textContent = "Excusing needs a written reason.");
      const pid = f.dataset.pid;
      const b = { id: nextId("B", S.breaches), person: pid, type: d.type, task: d.task || null, note: d.note.trim(), date: isoDay(Date.now()), excused: !!d.excused, excuseReason: d.excuseReason ? d.excuseReason.trim() : null };
      S.breaches.push(b); save(); render();
      toast(b.excused ? `Excused for ${person(pid).name}, and logged` : `${STEPS[stepOfRecord(b)].name} for ${person(pid).name}`);
    });
  }

  /* ================= FAIRNESS MONITOR ================= */
  function pageMonitor() {
    const fl = flags();
    const rows = S.people.filter((p) => !p.hr).map((p) => {
      const br = recentBreaches(p.id), exc = br.filter((b) => b.excused).length, ex = activeExceptions().filter((e) => e.person === p.id).length;
      return { p, br: br.length, exc, ex, load: ex + exc, flag: fl.some((f) => f.person === p.id) };
    });
    const top = rows.slice().sort((a, b) => b.load - a.load)[0];
    const others = rows.filter((r) => r !== top), avg = others.reduce((s, r) => s + r.load, 0) / others.length;
    const tilt = Math.max(-16, Math.min(0, -(top.load - avg) * 3));
    const excused = S.breaches.filter((b) => b.excused && daysFromNow(b.date) >= -90);
    return `<div class="grid two">
      <section class="card"><h2>${fl.length ? "Off balance" : "Balanced"}</h2>
        <svg class="scale" viewBox="-30 -10 480 262" role="img" aria-label="${fl.length ? "Scale tipped toward " + esc(top.p.name) : "Scale level"}">
          <path d="M210 70 L210 215 M150 222 h120" stroke="#000" stroke-width="8" stroke-linecap="round" fill="none"/>
          <g class="beam" style="transform:rotate(${fl.length ? tilt : -1.2}deg)">
            <path d="M40 70 H380" stroke="#000" stroke-width="8" stroke-linecap="round"/>
            <path d="M60 70 L30 150 M60 70 L90 150 M360 70 L330 150 M360 70 L390 150" stroke="#000" stroke-width="3"/>
            <path d="M22 150 h76 a38 20 0 0 1 -76 0z" fill="${fl.length ? "#C8232C" : "#1D8A4B"}"/><path d="M322 150 h76 a38 20 0 0 1 -76 0z" fill="#000"/>
            <text x="60" y="200" text-anchor="middle" fill="${fl.length ? "#C8232C" : "#1D8A4B"}">${fl.length ? esc(top.p.name) : "Anyone"}</text><text x="360" y="200" text-anchor="middle">The team</text>
          </g><circle cx="210" cy="70" r="10" fill="#000"/></svg>
        ${fl.length ? `<ul class="items" style="margin-top:8px">${fl.map((f) => `<li><span class="av" style="background:var(--red)">!</span><div class="t">${esc(f.text)}</div><a class="btn sm ghost" href="#${f.kind === "excused" ? "monitor" : "exceptions"}">${f.kind === "excused" ? "See below" : "Review"}</a></li>`).join("")}</ul>` : `<p class="s" style="margin:6px 0 0;color:var(--muted)">Never perfectly still. The checks keep running.</p>`}
      </section>
      <section class="card"><h2>Side by side</h2><ul class="items">${rows.map((r) => `<li class="${r.flag ? "flag" : ""}"><span class="av" style="background:${r.p.tone}">${r.p.name[0]}</span>
          <div><div class="t">${esc(r.p.name)}</div><div class="s">${pl(r.ex, "exception")}, ${pl(r.br, "breach", "breaches")}, ${r.exc} excused</div></div>
          <div class="r">${r.flag ? chip("red", "Favored") : chip("green", "In line")}</div></li>`).join("")}</ul></section></div>
      <div class="grid two" style="margin-top:14px">
      <section class="card"><h2>Excused breaches</h2>${excused.length ? `<ul class="items">${excused.map((b) => `<li><span class="av" style="background:${person(b.person).tone}">${person(b.person).name[0]}</span>
          <div><div class="t">${esc(b.note)}</div><div class="s">${esc(b.excuseReason || "No reason")}</div></div><div class="r"><button class="btn sm ghost" data-act="reinstate" data-id="${b.id}">Reinstate</button></div></li>`).join("")}</ul>` : `<p class="s" style="margin:0;color:var(--muted)">None in the last 90 days.</p>`}</section>
      <section class="card"><h2>"Rules apply to everyone"</h2>
        <div class="pulse">${S.pulse.map((x, i) => `<div class="${i >= 4 ? "after" : ""}"><b>${x.v}%</b><i style="height:${x.v * 1.5}px"></i>${x.m}</div>`).join("")}</div>
        <p class="s" style="margin:8px 0 0;font-size:13px;color:var(--muted)">Monthly anonymous pulse. Green: after launch.</p></section></div>`;
  }

  /* ================= COVERAGE ================= */
  let testPerson = "hisham", testRun = false;
  function pageCoverage() {
    const ds = S.duties.filter((d) => d.owner === testPerson), res = ds.map((d) => ({ d, st: dutyStatus(d) })), breaks = res.filter((r) => r.st === "breaks").length;
    const owners = [...new Set(S.duties.map((d) => d.owner))], ap = apprentice("hisham");
    const stChip = (st) => (st === "breaks" ? chip("red", "Stops") : st === "risk" ? chip("amber", "At risk") : chip("green", "Covered"));
    return `<section class="card"><h2>The 14-day test</h2>
        <div class="form"><select id="tp" aria-label="Who goes away">${opts(owners.map((id) => [id, person(id).name]), testPerson)}</select>
        <button class="btn red" data-act="runtest">${icon("coverage")}Send ${esc(person(testPerson).name)} away for 14 days</button></div>
        ${testRun ? `<div class="result">${res.map(({ d, st }) => `<div class="d ${st}"><div><b>${esc(d.title)}</b><small>${d.understudy ? `${esc(person(d.understudy).name)}, ${d.readiness}% ready` : "Nobody else can do it"}</small></div>${stChip(st)}</div>`).join("")}</div>
          <div class="cal ${breaks ? "bad" : ""}" aria-hidden="true">${"<span></span>".repeat(14)}</div>
          <p style="margin:8px 0 0;font-weight:800">${breaks ? `${breaks} of ${ds.length} duties stop. Train the understudies below.` : `All ${ds.length} duties covered. ${esc(person(testPerson).name)} can go.`}</p>` : ""}</section>
      <section class="card"><h2>Understudies</h2>
        ${ap ? `<div class="alert ${ap.ok ? "green" : "amber"}" style="margin-bottom:10px"><p><b>Apprentice clause:</b> Hisham's perks are <b>${ap.ok ? "on" : "paused"}</b> until his understudies average 50% (now ${ap.avg}%).</p></div>` : ""}
        <ul class="items">${S.duties.map((d) => `<li><span class="av" style="background:${person(d.owner).tone}">${person(d.owner).name[0]}</span>
          <div><div class="t">${esc(d.title)}</div><select data-und="${d.id}" aria-label="Understudy for ${esc(d.title)}" style="margin-top:6px;min-height:38px;padding:6px 10px;font-size:15px"><option value="">No understudy</option>${peopleOpts(d.understudy, (p) => p.id !== d.owner).replace(/, [^<]+</g, "<")}</select></div>
          <div class="r">${stChip(dutyStatus(d))}</div>
          <div class="ready"><input type="range" min="0" max="100" step="10" value="${d.readiness}" data-ready="${d.id}" ${d.understudy ? "" : "disabled"} aria-label="Readiness for ${esc(d.title)}"><output>${d.understudy ? d.readiness : 0}%</output></div></li>`).join("")}</ul></section>
      <section class="card"><h2>14 unplugged days</h2><ul class="items">${S.leaves.map((l) => {
        const months = Math.round(-daysFromNow(l.lastUnplugged) / 30), od = months > 12 && !l.planned;
        return `<li class="${od ? "flag" : ""}"><span class="av" style="background:${person(l.person).tone}">${person(l.person).name[0]}</span>
          <div><div class="t">${esc(person(l.person).name)}</div><div class="s">Last break ${months} months ago</div>
          <input type="date" value="${l.planned || ""}" data-leave="${l.person}" aria-label="Plan leave for ${esc(person(l.person).name)}" min="${isoDay(Date.now() + DAY)}" style="margin-top:6px;min-height:38px;padding:6px 10px"></div>
          <div class="r">${od ? chip("red", "Overdue") : l.planned ? chip("green", "Planned") : chip("grey", "Not due")}</div></li>`;
      }).join("")}</ul></section>`;
  }
  function bindCoverage() {
    const tp = $("#tp"); if (tp) tp.addEventListener("change", (e) => { testPerson = e.target.value; testRun = false; render(); });
    $$("[data-und]").forEach((s) => s.addEventListener("change", () => {
      const d = S.duties.find((x) => x.id === s.dataset.und); d.understudy = s.value || null; if (!d.understudy) d.readiness = 0; save(); render();
      toast(d.understudy ? `${person(d.understudy).name} now covers ${d.title}` : `${d.title} has no cover`);
    }));
    $$("[data-ready]").forEach((r) => {
      r.addEventListener("input", () => { r.nextElementSibling.textContent = r.value + "%"; });
      r.addEventListener("change", () => { const d = S.duties.find((x) => x.id === r.dataset.ready); d.readiness = +r.value; save(); render(); });
    });
    $$("[data-leave]").forEach((i) => i.addEventListener("change", () => {
      const l = S.leaves.find((x) => x.person === i.dataset.leave); l.planned = i.value || null; save(); render();
      if (l.planned) toast(`14 days planned for ${person(l.person).name}`);
    }));
  }

  /* ================= STAR COST ================= */
  const CALC = [
    { k: "value", label: "What the star adds a year", min: 0, max: 2000000, step: 50000, fmt: fmtMoney },
    { k: "salary", label: "Average teammate salary", min: 120000, max: 1200000, step: 20000, fmt: fmtMoney },
    { k: "disengaged", label: "Teammates who checked out", min: 0, max: 10, step: 1, fmt: (v) => v },
    { k: "drop", label: "Output each one lost", min: 0, max: 40, step: 1, fmt: (v) => v + "%" },
    { k: "resign", label: "Likely resignations", min: 0, max: 5, step: 1, fmt: (v) => v },
    { k: "replace", label: "Cost to replace one", min: 20, max: 150, step: 5, fmt: (v) => v + "% of salary" }
  ];
  function pageStar() {
    const r = calcResult(), max = Math.max(r.value, r.cost, 1), fl = flags().some((f) => f.person === "hisham"), ap = apprentice("hisham");
    const conds = [{ ok: r.net >= 0, t: "Adds more than the team loses" }, { ok: !fl, t: "No fairness flags" }, { ok: ap ? ap.ok : true, t: "Understudies 50% ready" }];
    const met = conds.filter((c) => c.ok).length;
    return `<div class="grid two">
      <section class="card" aria-live="polite"><h2>The verdict on Hisham</h2>
        <div class="bars"><div class="mbar"><span>He adds</span><div style="width:${(r.value / max) * 100}%;background:var(--green)">${fmtMoney(r.value)}</div></div>
          <div class="mbar"><span>The team loses</span><div style="width:${(r.cost / max) * 100}%;background:var(--red)">${fmtMoney(r.cost)}</div></div></div>
        <p class="verdict ${r.net >= 0 ? "green" : "red"}">${r.net >= 0 ? "Worth it, on the same rules" : "Costs more than he brings"}</p>
        <p style="margin:0 0 12px;font-weight:800">${met === 3 ? "Privileges allowed, and logged." : met === 0 ? "No privileges: none of the 3 conditions are met." : `No privileges: ${3 - met} of 3 conditions not met.`}</p>
        <ul class="conds">${conds.map((c) => `<li class="${c.ok ? "ok" : ""}">${c.t}</li>`).join("")}</ul></section>
      <section class="card"><h2>Your numbers</h2><form class="form" id="calcForm">${CALC.map((c) => `<label class="slider"><span>${c.label}<output id="o_${c.k}">${c.fmt(S.calc[c.k])}</output></span>
        <input type="range" name="${c.k}" min="${c.min}" max="${c.max}" step="${c.step}" value="${S.calc[c.k]}"></label>`).join("")}</form></section></div>`;
  }
  function bindStar() {
    const f = $("#calcForm"); if (!f) return;
    f.addEventListener("input", (e) => { const c = CALC.find((x) => x.k === e.target.name); if (!c) return; S.calc[c.k] = +e.target.value; $("#o_" + c.k).textContent = c.fmt(+e.target.value); });
    f.addEventListener("change", () => { save(); const y = scrollY; render(); scrollTo(0, y); });
  }

  /* ---------- Actions ---------- */
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]"); if (!b) return;
    const a = b.dataset.act;
    if (a === "revoke") { const e = S.exceptions.find((x) => x.id === b.dataset.id); e.status = "revoked"; save(); render(); toast(`Revoked: ${e.detail}`); }
    if (a === "teamrule" || a === "revokerule") {
      const rule = b.dataset.rule;
      S.exceptions.filter((e) => e.rule === rule && (e.status === "active" || e.status === "denied")).forEach((e) => { e.status = a === "teamrule" ? "team" : "revoked"; });
      save(); render(); toast(a === "teamrule" ? "Allowed for the whole team" : "Now banned for everyone");
    }
    if (a === "ack") { const c = S.complaints.find((x) => x.code === b.dataset.code); c.acked = new Date().toISOString(); c.status = "Under review"; c.log.push({ at: c.acked, text: "Acknowledged by Nour" }); save(); render(); toast(c.code + " acknowledged"); }
    if (a === "resolve") { resolving = b.dataset.code; render(); }
    if (a === "cancelres") { resolving = null; render(); }
    if (a === "trackthis") { chTab = "track"; trackCode = b.dataset.code; lastReceipt = null; render(); }
    if (a === "newcase") { lastReceipt = null; render(); }
    if (a === "correct") { const br = S.breaches.find((x) => x.id === b.dataset.id); br.corrected = true; if (br.task) br.person = S.tasks.find((x) => x.id === br.task).owner; save(); render(); toast("Record corrected"); }
    if (a === "reinstate") { const br = S.breaches.find((x) => x.id === b.dataset.id); br.excused = false; br.excuseReason = null; save(); render(); toast(`${STEPS[stepOfRecord(br)].name} for ${person(br.person).name}`); }
    if (a === "runtest") { testRun = true; render(); }
  });
  let resetArmed = null;
  $("#resetDemo").addEventListener("click", (ev) => {
    const btn = ev.currentTarget;
    if (!resetArmed) { btn.textContent = "Tap again to reset"; resetArmed = setTimeout(() => { btn.textContent = "Reset demo"; resetArmed = null; }, 3000); return; }
    clearTimeout(resetArmed); resetArmed = null; btn.textContent = "Reset demo";
    S = window.seedState(); save(); chTab = "raise"; lastReceipt = null; trackCode = ""; testRun = false; resolving = null; render(); toast("Demo reset");
  });

  /* ---------- Render ---------- */
  const PAGES = { exceptions: [pageExceptions, bindExceptions], channel: [pageChannel, bindChannel], ladder: [pageLadder, bindLadder], monitor: [pageMonitor, null], coverage: [pageCoverage, bindCoverage], star: [pageStar, bindStar] };
  let lastRoute = null;
  function render() {
    const r = route();
    if (!r) $("#main").innerHTML = pageBoard();
    else {
      const [view, bind] = PAGES[r];
      $("#main").innerHTML = chips(r) + `<div class="wrap">${fhead(r)}${view()}</div>`;
      if (bind) bind();
      const cur = $(".chips [aria-current]"); if (cur && lastRoute !== r) cur.scrollIntoView({ inline: "center", block: "nearest" });
    }
    document.title = (r ? META[r].title + " | " : "") + "The HR Office: case 502";
    if (lastRoute !== r) { scrollTo(0, 0); if (lastRoute !== null) $("#main").focus({ preventScroll: true }); lastRoute = r; }
  }
  addEventListener("hashchange", render);
  render();
})();
