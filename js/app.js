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


  /* ---------- What each lead fixes, and why it's worth it ---------- */
  const META = {
    exceptions: { title: "Exception log", img: "privileges", fixes: "Special privileges", stat: "+60%", statText: "effort when rules are seen as fair", src: "Great Place To Work, 2024" },
    channel: { title: "Private channel", img: "rights", fixes: "Rights ignored", stat: "+55%", statText: "engagement when people feel respected", src: "Porath, HBR, 2014" },
    ladder: { title: "Discipline ladder", img: "hypocrisy", fixes: "Hypocrisy in discipline", stat: "3×", statText: "engagement when all are held accountable", src: "Gallup, 2025" },
    monitor: { title: "Fairness monitor", img: "motivation", fixes: "Favoritism creeping back", stat: "84%", statText: "of execs see favoritism. Only 23% admit it", src: "Georgetown University" },
    coverage: { title: "Coverage", img: "root", fixes: "One man the company can't lose", stat: "42%", statText: "of job know-how lives in one head", src: "Panopto" },
    star: { title: "Star cost", img: "hisham", fixes: "Overvaluing the star", stat: "2×", statText: "a toxic worker costs vs. a superstar adds", src: "Housman & Minor, HBS" }
  };
  const ORDER = ["exceptions", "channel", "ladder", "monitor", "coverage", "star"];
  const route = () => { const r = location.hash.replace(/^#\/?/, ""); return META[r] ? r : ""; };
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  const av = (id, cls = "") => { const p = person(id); return `<span class="av ${cls}" style="background:${p.tone}" title="${esc(p.name)}">${esc(p.name[0])}</span>`; };
  const stamp = (ok, yes, no, land) => `<span class="stamp${ok ? " ok" : ""}${land ? " land" : ""}">${ok ? yes : no}</span>`;
  const sec = (label, body, color = "") => `<section class="sec"><span class="dymo sm ${color} lbl">${label}</span>${body}</section>`;

  /* ================= BOARD ================= */
  function pageBoard() {
    const L = leads(), cases = L.filter((l) => !l.neutral), solved = cases.filter((l) => l.ok).length, closed = solved === cases.length;
    return `<div class="hero">
        <span class="dymo big">Case 502</span>
        <span class="slip">Rules for everyone… except him</span>
        <div class="score"><div class="sticky">${solved}/${cases.length}<small>leads solved</small></div>
          <div class="dots" aria-hidden="true">${cases.map((l) => `<span class="pin ${l.ok ? "ok" : ""}"></span>`).join("")}</div>
          ${closed ? stamp(true, "Case closed", "", true) : ""}</div>
      </div>
      <div class="board"><svg class="strings" aria-hidden="true"></svg>${ORDER.map((id) => {
        const m = META[id], l = L.find((x) => x.id === id);
        return `<a class="lead" href="#${id}" data-ok="${l.ok ? 1 : 0}"><div class="pol"><span class="pin ${l.neutral ? "gold" : l.ok ? "ok" : ""}"></span>
            <img src="img/${m.img}.jpg" alt="">${l.neutral ? "" : stamp(l.ok, "Solved", "Open")}<span class="cap">${m.title}</span></div>
          <div class="sticky"><b>${m.stat}</b><span>${m.statText}</span></div></a>`;
      }).join("")}</div>
      <p class="credit">Case 502 team, HROB 502. Demo data from our video, kept only in this browser.</p>`;
  }
  function drawStrings() {
    const board = $(".board"); if (!board) return;
    const svg = $("svg.strings", board), bb = board.getBoundingClientRect();
    const pts = $$(".lead", board).map((a) => { const p = $(".pin", a).getBoundingClientRect(); return { x: p.left + p.width / 2 - bb.left, y: p.top + p.height / 2 - bb.top, ok: a.dataset.ok === "1" }; });
    svg.setAttribute("viewBox", `0 0 ${bb.width} ${bb.height}`);
    let d = "";
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], mx = (a.x + b.x) / 2, my = Math.max(a.y, b.y) + 26;
      d += `<path class="${a.ok && b.ok ? "ok" : ""}" d="M${a.x} ${a.y} Q${mx} ${my} ${b.x} ${b.y}"/>`;
    }
    svg.innerHTML = d;
  }

  /* ---------- Lead header ---------- */
  function fhead(id) {
    const m = META[id], l = leads().find((x) => x.id === id);
    return `<header class="fh">
      <div class="pol"><span class="pin ${l.neutral ? "gold" : l.ok ? "ok" : ""}"></span><img src="img/${m.img}.jpg" alt="">${l.neutral ? "" : stamp(l.ok, "Solved", "Open")}</div>
      <div><h1 class="sr">${m.title}</h1><span class="dymo" aria-hidden="true">${m.title}</span><br><span class="crime">Fixes <s>${m.fixes}</s></span></div>
      <div class="sticky"><b>${m.stat}</b><span>${m.statText}<small>${m.src}</small></span></div></header>`;
  }

  /* ================= EXCEPTION LOG ================= */
  function pageExceptions() {
    const act = activeExceptions(), conf = conflicts();
    const people = S.people.filter((p) => !p.hr);
    const max = Math.max(...people.map((p) => act.filter((e) => e.person === p.id).length));
    const rows = S.exceptions.slice().sort((a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1) || a.expires.localeCompare(b.expires));
    const piles = `<div class="paper piles"><span class="tape"></span>${people.map((p) => {
      const n = act.filter((e) => e.person === p.id).length, hot = n >= 3 && n === max;
      return `<div class="pile ${hot ? "hot" : ""}"><b>${n}</b><div class="stack">${"<i></i>".repeat(n)}</div>${av(p.id)}</div>`;
    }).join("")}</div>`;
    const vs = conf.map((c) => `<p class="q">Same rule?!</p><div class="vs">
        <div class="paper"><span class="pin"></span><div class="who">${av(c.yes[0].person, "lg")}${esc(person(c.yes[0].person).name)}</div><p>${esc(c.yes[0].detail)}</p>${stamp(true, "Approved", "")}</div>
        <div class="paper"><span class="pin"></span><div class="who">${av(c.no[0].person, "lg")}${esc(person(c.no[0].person).name)}</div><p>${esc(c.no[0].detail)}</p>${stamp(false, "", "Denied")}</div></div>
      <div class="acts"><button class="dymo sm green" data-act="teamrule" data-rule="${esc(c.rule)}">Allow for all</button><button class="dymo sm red" data-act="revokerule" data-rule="${esc(c.rule)}">Ban for all</button></div>`).join("");
    const tickets = `<div class="tickets">${rows.map((e) => {
      const missing = !e.reason || /not recorded/i.test(e.reason), on = e.status === "active", d = daysFromNow(e.expires);
      return `<div class="ticket ${on ? (e.person === "hisham" && max >= 3 ? "hot" : "") : "off"}">${av(e.person)}
        <div><div class="t">${esc(e.detail)}</div><div class="s">${missing ? `<span class="bad">No reason given</span>` : esc(e.reason)}</div></div>
        ${on ? `<div style="display:flex;gap:8px;align-items:center"><div class="days">${d}<small>days</small></div><button class="x" data-act="revoke" data-id="${e.id}" aria-label="Revoke ${esc(e.detail)}">${icon("x")}</button></div>` : stamp(e.status === "team", "Team rule", e.status === "denied" ? "Denied" : "Revoked")}</div>`;
    }).join("")}</div>
      <details class="add" style="margin-top:16px"><summary class="dymo sm">+ Log exception</summary>
        <form class="form index" id="exForm" novalidate>
          <div class="two"><label class="f">Who<select name="person">${peopleOpts("hisham", (p) => !p.hr).replace(/, [^<]+</g, "<")}</select></label>
          <label class="f">Rule<select name="rule">${opts(RULES.map((r) => [r, r]), RULES[0])}</select></label></div>
          <label class="f">Allowed<input type="text" name="detail" placeholder="Works from home Sundays"></label>
          <label class="f">Why<input type="text" name="reason" placeholder="Caregiving, note on file"></label>
          <div class="two"><label class="f">Approver<select name="approvedBy">${peopleOpts("sherif", (p) => p.id === "sherif" || p.hr || p.id === "seif").replace(/, [^<]+</g, "<")}</select></label>
          <label class="f">Ends<input type="date" name="expires" value="${isoDay(Date.now() + 30 * DAY)}"></label></div>
          <div id="secondWrap"></div><p class="err" id="exErr"></p>
          <button class="btn" type="submit">Log it</button></form></details>`;
    return sec("Who holds the exceptions", piles) + (conf.length ? sec("Evidence", vs, "red") : "") + sec("The log", tickets);
  }
  function bindExceptions() {
    const f = $("#exForm"); if (!f) return;
    const syncSecond = () => {
      const pid = f.person.value, n = activeExceptions().filter((e) => e.person === pid).length;
      $("#secondWrap").innerHTML = n >= 2 ? `<label class="f">2nd approver, ${esc(person(pid).name)} holds ${n}<select name="second">${peopleOpts("nour", (p) => p.hr)}</select></label>` : "";
    };
    syncSecond(); f.person.addEventListener("change", syncSecond);
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f)), err = $("#exErr"), days = daysFromNow(d.expires);
      if (!d.detail.trim()) return (err.textContent = "Say what's allowed.");
      if (d.reason.trim().length < 12) return (err.textContent = "Give a real reason. \"He asked\" isn't one.");
      if (!d.expires || days < 1 || days > 90) return (err.textContent = "End date must be within 90 days.");
      if (d.approvedBy === d.person) return (err.textContent = "Nobody approves their own.");
      S.exceptions.push({ id: nextId("EX", S.exceptions), person: d.person, rule: d.rule, detail: d.detail.trim(), reason: d.reason.trim(), approvedBy: d.approvedBy, second: d.second || null, created: isoDay(Date.now()), expires: d.expires, status: "active" });
      save(); render(); toast("Logged for " + person(d.person).name);
    });
  }

  /* ================= PRIVATE CHANNEL ================= */
  let chTab = "raise", lastReceipt = null, trackCode = "", resolving = null;
  function pageChannel() {
    const open = openComplaints();
    const route = `<div class="paper route"><span class="tape"></span>
      <div class="node">${av("ahmed", "lg")}Ahmed</div><span class="arrow">→</span>
      <div class="node blocked">${av("sherif", "lg")}Sherif</div><span class="arrow">→</span>
      <div class="node">${av("nour", "lg")}HR</div></div>`;
    const tabs = [["raise", "Raise"], ["track", "Track"], ["queue", `HR queue (${open.length})`]];
    let body = "";
    if (chTab === "raise") {
      body = lastReceipt ? `<div class="envelope"><span class="seal">HR</span><div class="note">Case code</div><div class="code">${lastReceipt.code}</div>
          <p class="hand" style="font-size:18px;margin:8px 0 12px">${lastReceipt.aboutManager ? "Sherif can't see it." : "Sent to HR."} Reply in 48h.</p>
          <div class="acts" style="justify-content:flex-start"><button class="btn" data-act="trackthis" data-code="${lastReceipt.code}">Track it</button><button class="btn ghost" data-act="newcase">Write another</button></div></div>`
        : `<form class="form letter" id="chForm" novalidate>
          <label class="f">About<select name="category">${opts(["Unfair blame", "Favoritism", "Rules applied unequally", "Disrespect", "Something else"].map((x) => [x, x]))}</select></label>
          <label class="f">What happened<textarea name="summary" placeholder="I was blamed for slides that were never mine."></textarea></label>
          <div class="pick"><label><input type="radio" name="identity" value="anonymous"><b>Anonymous</b>no name stored</label><label><input type="radio" name="identity" value="confidential" checked><b>Confidential</b>only HR knows</label></div>
          <label class="chk"><input type="checkbox" name="aboutManager" checked>It's about my manager</label>
          <p class="err" id="chErr"></p><button class="btn red" type="submit">${icon("lock")}Seal and send</button></form>`;
    } else if (chTab === "track") {
      const c = S.complaints.find((x) => x.code === trackCode.trim().toUpperCase());
      body = `<form class="form" id="trForm" style="grid-template-columns:1fr auto;align-items:end"><label class="f">Case code<input type="text" name="code" value="${esc(trackCode)}" placeholder="CASE-7Q2M" autocomplete="off"></label><button class="btn" type="submit">${icon("search")}</button></form>
        ${trackCode && !c ? `<p class="err" style="margin-top:10px">No case ${esc(trackCode)}.</p>` : ""}
        ${c ? `<div class="envelope" style="margin-top:14px"><span class="seal">HR</span><div class="code" style="font-size:30px">${c.code}</div>
          <div style="margin:8px 0">${c.status === "Resolved" ? stamp(true, "Resolved", "") : c.acked ? stamp(false, "", "Under review") : stamp(false, "", "Waiting")}</div>
          <div class="strips">${c.log.map((x) => `<div class="strip" style="grid-template-columns:1fr auto"><span class="s" style="color:var(--ink)">${esc(x.text)}</span><span class="s">${ago(x.at)}</span></div>`).join("")}</div>
          ${c.resolution ? `<p class="hand" style="font-size:17px;margin:10px 0 0">${esc(c.resolution)}</p>` : ""}</div>` : ""}`;
    } else {
      body = `<div class="envs">${S.complaints.slice().sort((a, b) => (a.status === "Resolved") - (b.status === "Resolved") || b.received.localeCompare(a.received)).map((c) => {
        const left = Math.round(48 - (Date.now() - new Date(c.received)) / 3600000), done = c.status === "Resolved";
        return `<div class="envelope ${done ? "done" : ""}">${c.identity === "anonymous" ? `<span class="av" style="background:#555">?</span>` : av(c.from)}
          <div><b>${esc(c.category)}</b><div class="note" style="color:#4E4636">${esc(c.summary)}</div>${c.aboutManager ? `<div class="hand" style="color:var(--red);font-size:14px;margin-top:3px">skips Sherif</div>` : ""}
          ${resolving === c.code ? `<form class="form" id="resForm" style="margin-top:8px"><input type="text" name="text" placeholder="What was decided"><p class="err" id="resErr"></p><div style="display:flex;gap:6px"><button class="btn sm" type="submit">Resolve</button><button class="btn sm ghost" type="button" data-act="cancelres">Cancel</button></div></form>` : ""}</div>
          <div style="display:grid;gap:6px;justify-items:end">${done ? stamp(true, "Done", "") : !c.acked ? `<div class="timer">${left < 0 ? "late" : left + "h"}<small>to reply</small></div><button class="btn sm" data-act="ack" data-code="${c.code}">Reply</button>` : `<button class="btn sm ghost" data-act="resolve" data-code="${c.code}">Resolve</button>`}</div></div>`;
      }).join("")}</div>`;
    }
    return sec("The route", route) + `<div class="folder-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${chTab === k}" data-tab="${k}">${t}</button>`).join("")}</div><div class="folder">${body}</div>`;
  }
  function bindChannel() {
    $$("[data-tab]").forEach((b) => b.addEventListener("click", () => { chTab = b.dataset.tab; lastReceipt = null; render(); }));
    const f = $("#chForm");
    if (f) f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (d.summary.trim().length < 15) return ($("#chErr").textContent = "A bit more detail, so HR can act.");
      const code = "CASE-" + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[O0IL1]/g, "7");
      const now = new Date().toISOString(), about = !!d.aboutManager;
      const c = { code, category: d.category, summary: d.summary.trim(), aboutManager: about, identity: d.identity, from: d.identity === "anonymous" ? null : "ahmed", received: now, acked: null, status: "New", reviewer: "nour",
        log: [{ at: now, text: `Received ${d.identity === "anonymous" ? "anonymously" : "privately"}` }, { at: now, text: about ? "Routed to HR, not Sherif" : "Routed to HR" }] };
      S.complaints.push(c); save(); lastReceipt = c; render(); toast("Sealed: " + code);
    });
    const t = $("#trForm");
    if (t) t.addEventListener("submit", (ev) => { ev.preventDefault(); trackCode = t.code.value.trim().toUpperCase(); render(); });
    const r = $("#resForm");
    if (r) {
      r.text.focus();
      r.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const text = r.text.value.trim();
        if (text.length < 6) return ($("#resErr").textContent = "Write the decision.");
        const c = S.complaints.find((x) => x.code === resolving);
        c.status = "Resolved"; c.resolution = text; c.log.push({ at: new Date().toISOString(), text: "Resolved: " + text });
        resolving = null; save(); render(); toast(c.code + " resolved");
      });
    }
  }

  /* ================= DISCIPLINE LADDER ================= */
  function pageLadder() {
    const legacy = legacyOpen();
    const onRung = [[], [], []];
    S.people.filter((p) => !p.hr).forEach((p) => {
      const n = S.breaches.filter((b) => b.person === p.id && !b.excused && daysFromNow(b.date) >= -90).length;
      if (n) onRung[Math.min(n, 3) - 1].push(p.id);
    });
    const ladder = `<div class="paper ladder-wrap"><span class="tape"></span>
      <div class="ladder">${[2, 1, 0].map((i) => `<div class="rung">${onRung[i].map((id) => av(id)).join("")}</div>`).join("")}</div>
      <div class="rungs">${[2, 1, 0].map((i) => `<div><span class="n">step ${i + 1}</span><b>${STEPS[i].name}</b><span>${["1st breach in 90 days", "2nd breach", "3rd or more"][i]}</span></div>`).join("")}</div></div>`;
    const fixes = legacy.length ? `<div class="fixcards">${legacy.map((b) => {
      const task = b.task && S.tasks.find((t) => t.id === b.task);
      return `<div class="paper fixcard"><span class="pin"></span><div style="display:flex;gap:10px;align-items:center;margin-bottom:8px">${av(b.person)}<b>${esc(b.note)}</b></div>
        <div class="was">${esc(b.legacy)}</div><div class="now">→ ${task ? `${person(task.owner).name} owns it: ` : ""}${STEPS[stepOfRecord(b)].name.toLowerCase()}</div>
        <div style="margin-top:10px"><button class="dymo sm green" data-act="correct" data-id="${b.id}">Fix the record</button></div></div>`;
    }).join("")}</div>` : "";
    const list = S.breaches.slice().sort((a, b) => b.date.localeCompare(a.date));
    const strips = `<div class="strips">${list.map((b) => {
      const task = b.task && S.tasks.find((t) => t.id === b.task);
      return `<div class="strip ${daysFromNow(b.date) < -90 ? "off" : ""}">${av(b.person)}<div><div class="t">${esc(b.type)}</div><div class="s">${esc(b.note)}${task ? `, owner ${esc(person(task.owner).name)}` : ""}</div></div>
        ${b.excused ? `<span class="stamp" style="color:#777">Excused</span>` : `<span class="stamp${stepOfRecord(b) === 0 ? "" : ""}" style="color:${stepOfRecord(b) === 0 ? "var(--blue)" : "var(--red)"}">${["Reminder", "Warning", "HR review"][stepOfRecord(b)]}</span>`}</div>`;
    }).join("")}</div>
      <details class="add" style="margin-top:14px"><summary class="dymo sm">+ Record breach</summary>
        <form class="form index" id="brForm" novalidate>
          <label class="f">What<select name="type">${opts(BREACH_TYPES.map((x) => [x, x]))}</select></label>
          <div id="brWho"></div>
          <label class="f">Details<input type="text" name="note" placeholder="2 minutes late"></label>
          <label class="chk"><input type="checkbox" name="excused">Excuse it (stays visible)</label>
          <div id="exWrap"></div>
          <div id="brPreview" class="hand" style="font-size:18px;color:var(--green)"></div>
          <p class="err" id="brErr"></p><button class="btn" type="submit">Record</button></form></details>`;
    return sec("Same breach, same step", ladder) + (fixes ? sec("Then vs. now", fixes, "red") : "") + sec("Breaches", strips);
  }
  function bindLadder() {
    const f = $("#brForm"); if (!f) return;
    const sync = () => {
      const type = f.type.value;
      if (type === "Missed deliverable") {
        const tid = f.task ? f.task.value : S.tasks[0].id;
        $("#brWho").innerHTML = `<label class="f">Task<select name="task">${opts(S.tasks.map((t) => [t.id, t.title]), tid)}</select></label>`;
      } else if (!f.person) {
        $("#brWho").innerHTML = `<label class="f">Who<select name="person">${peopleOpts("youssef", (p) => !p.hr).replace(/, [^<]+</g, "<")}</select></label>`;
      }
      const pid = type === "Missed deliverable" ? S.tasks.find((t) => t.id === f.task.value).owner : f.person.value;
      $("#exWrap").innerHTML = f.excused.checked ? `<label class="f">Reason<input type="text" name="excuseReason" placeholder="Hospital visit"></label>` : "";
      $("#brPreview").textContent = f.excused.checked ? "Excused, but on record." : `${type === "Missed deliverable" ? "Owner " : ""}${person(pid).name} → ${STEPS[stepIndexFor(pid, isoDay(Date.now()))].name.toLowerCase()}`;
      f.dataset.pid = pid;
    };
    f.addEventListener("change", (e) => { if (e.target.name === "type") $("#brWho").innerHTML = ""; sync(); });
    sync();
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (!d.note || !d.note.trim()) return ($("#brErr").textContent = "Add a detail.");
      if (d.excused && (!d.excuseReason || d.excuseReason.trim().length < 6)) return ($("#brErr").textContent = "Excusing needs a reason.");
      const pid = f.dataset.pid;
      const b = { id: nextId("B", S.breaches), person: pid, type: d.type, task: d.task || null, note: d.note.trim(), date: isoDay(Date.now()), excused: !!d.excused, excuseReason: d.excuseReason ? d.excuseReason.trim() : null };
      S.breaches.push(b); save(); render();
      toast(b.excused ? "Excused, on record" : `${STEPS[stepOfRecord(b)].name}: ${person(pid).name}`);
    });
  }

  /* ================= FAIRNESS MONITOR ================= */
  function pageMonitor() {
    const fl = flags();
    const rows = S.people.filter((p) => !p.hr).map((p) => {
      const br = recentBreaches(p.id), exc = br.filter((b) => b.excused).length, ex = activeExceptions().filter((e) => e.person === p.id).length;
      return { p, ex, exc, load: ex + exc, flag: fl.some((f) => f.person === p.id) };
    });
    const top = rows.slice().sort((a, b) => b.load - a.load)[0], others = rows.filter((r) => r !== top);
    const avg = others.reduce((s, r) => s + r.load, 0) / others.length;
    const off = fl.length > 0, tilt = off ? Math.max(-15, -(top.load - avg) * 2.6) : -1.2;
    const coins = (n, x) => Array.from({ length: Math.min(n, 8) }, (_, i) => `<circle cx="${x - 24 + (i % 4) * 16}" cy="${150 - Math.floor(i / 4) * 14}" r="7" fill="#F2C230" stroke="#000" stroke-width="2"/>`).join("");
    const scale = `<div class="paper scale-card"><span class="tape"></span><svg class="scale" viewBox="0 0 500 270" role="img" aria-label="${off ? "Scale tipped toward " + esc(top.p.name) : "Scale nearly level"}">
        <path d="M250 80 V245 M180 252 H320" stroke="#000" stroke-width="9" stroke-linecap="round"/>
        <g class="beam" style="transform:rotate(${tilt}deg)">
          <path d="M50 80 H450" stroke="#000" stroke-width="9" stroke-linecap="round"/>
          <path d="M75 80 L40 160 M75 80 L110 160 M425 80 L390 160 M425 80 L460 160" stroke="#000" stroke-width="3"/>
          <path d="M30 160 h90 a45 22 0 0 1 -90 0z" fill="${off ? "#D7263D" : "#1E9A55"}" stroke="#000" stroke-width="3"/>
          <path d="M380 160 h90 a45 22 0 0 1 -90 0z" fill="#3A3A3A" stroke="#000" stroke-width="3"/>
          ${coins(off ? top.load : 1, 75)}${coins(Math.round(avg) || 1, 425)}
          <text x="75" y="212" text-anchor="middle" style="font:400 22px var(--hand)" fill="${off ? "#D7263D" : "#1E9A55"}">${off ? esc(top.p.name) : "anyone"}</text>
          <text x="425" y="212" text-anchor="middle" style="font:400 22px var(--hand)">the team</text></g>
        <circle cx="250" cy="80" r="12" fill="#000"/></svg></div>
      ${off ? `<div class="flags">${fl.map((f) => `<div class="sticky"><span>${esc(f.text)}</span>${f.kind === "excused" ? `<button class="btn sm" data-act="reinstateall" data-p="${f.person}">Undo excuses</button>` : `<a class="btn sm" href="#exceptions">Review</a>`}</div>`).join("")}</div>` : `<p class="q" style="margin-top:14px">Balanced. Keep checking.</p>`}`;
    const lineup = `<div class="paper lineup"><span class="tape"></span>${rows.map((r) => `<div class="${r.flag ? "hot" : ""}"><div class="marks">${"<i></i>".repeat(r.ex)}${'<i class="x"></i>'.repeat(r.exc)}</div>${av(r.p.id)}${esc(r.p.name)}</div>`).join("")}</div>
      <p class="note" style="color:#E8D9C2;margin:6px 2px 0;text-shadow:0 1px 2px #000">● exception &nbsp; <span style="color:#FF8A93">●</span> excused breach</p>`;
    const pulse = `<div class="graph"><div class="pulse">${S.pulse.map((x, i) => `<div class="${i >= 4 ? "after" : ""}"><b>${x.v}%</b><i style="height:${x.v * 1.6}px"></i>${x.m}</div>`).join("")}</div>
      <p class="hand" style="margin:8px 0 0;font-size:15px">"Rules apply to everyone." Green = after launch</p></div>`;
    return sec("The scale", scale) + `<div class="two-up">${sec("Line-up", lineup)}${sec("Team pulse", pulse)}</div>`;
  }

  /* ================= COVERAGE ================= */
  let testPerson = "hisham", testRun = false;
  function pageCoverage() {
    const ds = S.duties.filter((d) => d.owner === testPerson), breaks = ds.filter((d) => dutyStatus(d) === "breaks").length;
    const owners = [...new Set(S.duties.map((d) => d.owner))], ap = apprentice("hisham");
    const test = `<div class="paper away"><span class="tape"></span>
        <select id="tp" aria-label="Who goes away">${opts(owners.map((id) => [id, person(id).name]), testPerson)}</select>
        <button class="dymo red" data-act="runtest" style="justify-content:center">Send ${esc(person(testPerson).name)} away</button>
        ${testRun ? `<div class="cal ${breaks ? "bad" : "good"}">${Array.from({ length: 14 }, (_, i) => `<span data-d="${["S", "M", "T", "W", "T", "F", "S"][i % 7]}"></span>`).join("")}</div>
          <p class="hand" style="margin:0;font-size:20px;color:${breaks ? "var(--red)" : "var(--green)"}">${breaks ? `${pl(breaks, "duty stops", "duties stop")} without ${esc(person(testPerson).name)}` : `Team covers everything. ${esc(person(testPerson).name)} can go.`}</p>` : ""}</div>`;
    const batons = `${ap ? `<div class="sticky clause" style="background:${ap.ok ? "var(--sticky3)" : "var(--sticky)"};transform:rotate(-1deg)">Apprentice clause: Hisham's perks <b>${ap.ok ? "ON" : "PAUSED"}</b> until his understudies hit 50% (now ${ap.avg}%)</div>` : ""}
      <div class="batons">${S.duties.map((d) => {
        const st = dutyStatus(d), w = d.understudy ? d.readiness : 0;
        return `<div class="paper baton"><div class="head"><b>${esc(d.title)}</b>${stamp(st === "ok", "Covered", st === "risk" ? "At risk" : "Stops")}</div>
          <div class="row">${av(d.owner)}<div class="track"><i class="${st === "ok" ? "ok" : st === "risk" ? "mid" : ""}" style="width:${w}%"></i></div>${d.understudy ? av(d.understudy) : `<span class="av" style="background:#bbb">?</span>`}</div>
          <div class="ctl"><input type="range" min="0" max="100" step="10" value="${d.readiness}" data-ready="${d.id}" ${d.understudy ? "" : "disabled"} aria-label="Readiness for ${esc(d.title)}"><output>${w}%</output></div>
          <select data-und="${d.id}" aria-label="Understudy for ${esc(d.title)}"><option value="">No understudy</option>${peopleOpts(d.understudy, (p) => p.id !== d.owner).replace(/, [^<]+</g, "<")}</select></div>`;
      }).join("")}</div>`;
    const leave = `<div class="strips">${S.leaves.map((l) => {
      const months = Math.round(-daysFromNow(l.lastUnplugged) / 30), od = months > 12 && !l.planned;
      return `<div class="strip">${av(l.person)}<div><div class="t">${esc(person(l.person).name)} <span class="s">last break ${months} mo ago</span></div>
        <input type="date" value="${l.planned || ""}" data-leave="${l.person}" aria-label="Plan 14 days for ${esc(person(l.person).name)}" min="${isoDay(Date.now() + DAY)}" style="min-height:34px;padding:4px;font-size:15px"></div>
        ${od ? `<span class="stamp">Overdue</span>` : l.planned ? `<span class="stamp ok">Booked</span>` : `<span class="stamp" style="color:#888">Not due</span>`}</div>`;
    }).join("")}</div>`;
    return sec("The 14-day test", test) + `<div class="two-up">${sec("Pass the baton", batons)}${sec("Unplugged leave", leave)}</div>`;
  }
  function bindCoverage() {
    const tp = $("#tp"); if (tp) tp.addEventListener("change", (e) => { testPerson = e.target.value; testRun = false; render(); });
    $$("[data-und]").forEach((s) => s.addEventListener("change", () => {
      const d = S.duties.find((x) => x.id === s.dataset.und); d.understudy = s.value || null; if (!d.understudy) d.readiness = 0; save(); render();
      toast(d.understudy ? `${person(d.understudy).name} takes ${d.title}` : `${d.title}: no cover`);
    }));
    $$("[data-ready]").forEach((r) => {
      r.addEventListener("input", () => { r.nextElementSibling.textContent = r.value + "%"; r.closest(".baton").querySelector(".track i").style.width = r.value + "%"; });
      r.addEventListener("change", () => { const d = S.duties.find((x) => x.id === r.dataset.ready); d.readiness = +r.value; save(); const y = scrollY; render(); scrollTo(0, y); });
    });
    $$("[data-leave]").forEach((i) => i.addEventListener("change", () => {
      const l = S.leaves.find((x) => x.person === i.dataset.leave); l.planned = i.value || null; save(); render();
      if (l.planned) toast(`14 days booked: ${person(l.person).name}`);
    }));
  }

  /* ================= STAR COST ================= */
  const CALC = [
    { k: "value", label: "He adds / year", min: 0, max: 2000000, step: 50000, fmt: fmtMoney },
    { k: "salary", label: "Avg. salary", min: 120000, max: 1200000, step: 20000, fmt: fmtMoney },
    { k: "disengaged", label: "Checked out", min: 0, max: 10, step: 1, fmt: (v) => pl(v, "person", "people") },
    { k: "drop", label: "Output lost each", min: 0, max: 40, step: 1, fmt: (v) => v + "%" },
    { k: "resign", label: "Will resign", min: 0, max: 5, step: 1, fmt: (v) => pl(v, "person", "people") },
    { k: "replace", label: "Replace cost", min: 20, max: 150, step: 5, fmt: (v) => v + "% salary" }
  ];
  const kfmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : Math.round(n / 1000) + "K");
  function pageStar() {
    const r = calcResult(), max = Math.max(r.value, r.cost, 1), fl = flags().some((f) => f.person === "hisham"), ap = apprentice("hisham");
    const conds = [{ ok: r.net >= 0, t: "Adds more than the team loses" }, { ok: !fl, t: "No fairness flags" }, { ok: ap ? ap.ok : true, t: "Understudies 50% ready" }];
    const met = conds.filter((c) => c.ok).length;
    const viz = `<div class="paper" style="padding:18px 10px 14px"><span class="pin gold"></span>
        <div class="columns"><div class="g"><b>EGP ${kfmt(r.value)}</b><i style="height:${(r.value / max) * 150}px"></i></div><div class="r"><b>EGP ${kfmt(r.cost)}</b><i style="height:${(r.cost / max) * 150}px"></i></div></div>
        <div class="legend"><span>He adds</span><span>Team loses</span></div>
        <div class="verdict-wrap">${stamp(r.net >= 0, "Worth it", "Costs more than he brings")}</div>
        <ul class="conds">${conds.map((c) => `<li class="${c.ok ? "ok" : ""}"><i>${c.ok ? "✓" : "✕"}</i>${c.t}</li>`).join("")}</ul>
        <p style="margin:12px 0 0;text-align:center">${met === 3 ? `<span class="dymo sm green">Privileges allowed</span>` : `<span class="dymo sm red">No privileges</span>`}</p></div>`;
    const sliders = `<form class="index sliders" id="calcForm">${CALC.map((c) => `<label><span>${c.label}<output id="o_${c.k}">${c.fmt(S.calc[c.k])}</output></span><input type="range" name="${c.k}" min="${c.min}" max="${c.max}" step="${c.step}" value="${S.calc[c.k]}"></label>`).join("")}</form>`;
    return `<div class="two-up">${sec("The verdict", viz)}${sec("Your numbers", sliders)}</div>`;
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
    if (a === "revoke") { const e = S.exceptions.find((x) => x.id === b.dataset.id); e.status = "revoked"; save(); render(); toast("Revoked"); }
    if (a === "teamrule" || a === "revokerule") {
      const rule = b.dataset.rule;
      S.exceptions.filter((e) => e.rule === rule && (e.status === "active" || e.status === "denied")).forEach((e) => { e.status = a === "teamrule" ? "team" : "revoked"; });
      save(); render(); toast(a === "teamrule" ? "Allowed for everyone" : "Banned for everyone");
    }
    if (a === "ack") { const c = S.complaints.find((x) => x.code === b.dataset.code); c.acked = new Date().toISOString(); c.status = "Under review"; c.log.push({ at: c.acked, text: "Acknowledged by HR" }); save(); render(); toast("Replied: " + c.code); }
    if (a === "resolve") { resolving = b.dataset.code; render(); }
    if (a === "cancelres") { resolving = null; render(); }
    if (a === "trackthis") { chTab = "track"; trackCode = b.dataset.code; lastReceipt = null; render(); }
    if (a === "newcase") { lastReceipt = null; render(); }
    if (a === "correct") { const br = S.breaches.find((x) => x.id === b.dataset.id); br.corrected = true; if (br.task) br.person = S.tasks.find((x) => x.id === br.task).owner; save(); render(); toast("Record fixed"); }
    if (a === "reinstateall") { S.breaches.filter((x) => x.person === b.dataset.p && x.excused).forEach((x) => { x.excused = false; x.excuseReason = null; }); save(); render(); toast("Excuses undone"); }
    if (a === "runtest") { testRun = true; render(); }
  });
  let resetArmed = null;
  $("#resetDemo").addEventListener("click", (ev) => {
    const btn = ev.currentTarget;
    if (!resetArmed) { btn.textContent = "Tap again"; resetArmed = setTimeout(() => { btn.textContent = "Reset demo"; resetArmed = null; }, 3000); return; }
    clearTimeout(resetArmed); resetArmed = null; btn.textContent = "Reset demo";
    S = window.seedState(); save(); chTab = "raise"; lastReceipt = null; trackCode = ""; testRun = false; resolving = null; render(); toast("Demo reset");
  });

  /* ---------- Render ---------- */
  const PAGES = { exceptions: [pageExceptions, bindExceptions], channel: [pageChannel, bindChannel], ladder: [pageLadder, bindLadder], monitor: [pageMonitor, null], coverage: [pageCoverage, bindCoverage], star: [pageStar, bindStar] };
  let lastRoute = null;
  function render() {
    const r = route();
    if (!r) { $("#main").innerHTML = pageBoard(); requestAnimationFrame(drawStrings); $("#topnav").innerHTML = ""; }
    else {
      const [view, bind] = PAGES[r];
      $("#main").innerHTML = fhead(r) + view();
      if (bind) bind();
      const i = ORDER.indexOf(r), prev = ORDER[(i + 5) % 6], next = ORDER[(i + 1) % 6];
      $("#topnav").innerHTML = `<a href="#${prev}" aria-label="Previous: ${META[prev].title}"><span style="display:inline-flex;transform:scaleX(-1)">${icon("chev")}</span></a><span>${i + 1}/6</span><a href="#${next}" aria-label="Next: ${META[next].title}">${icon("chev")}</a>`;
    }
    document.title = (r ? META[r].title + " | " : "") + "The HR Office: case 502";
    if (lastRoute !== r) { scrollTo(0, 0); if (lastRoute !== null) $("#main").focus({ preventScroll: true }); lastRoute = r; }
  }
  addEventListener("hashchange", render);
  addEventListener("resize", () => { if (!route()) drawStrings(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!route()) drawStrings(); });
  render();
})();
