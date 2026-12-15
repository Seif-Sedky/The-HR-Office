// Seed data for the demo. Everything is stored in this browser only (localStorage).
(function () {
  const DAY = 86400000;
  const iso = (offsetDays) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
  const stamp = (offsetHours) => new Date(Date.now() + offsetHours * 3600000).toISOString();

  window.seedState = function () {
    return {
      version: 1,
      people: [
        { id: "sherif", name: "Sherif", role: "Team manager", manager: null, tone: "#2F5D8A" },
        { id: "hisham", name: "Hisham", role: "Senior engineer", manager: "sherif", tone: "#C8232C" },
        { id: "ahmed", name: "Ahmed", role: "Engineer", manager: "sherif", tone: "#1D8A4B" },
        { id: "youssef", name: "Youssef", role: "Engineer", manager: "sherif", tone: "#B7791F" },
        { id: "seif", name: "Seif", role: "Product lead", manager: "sherif", tone: "#6B4FA0" },
        { id: "nour", name: "Nour", role: "HR business partner", manager: null, tone: "#444", hr: true }
      ],

      // Exception log: every time a rule is bent, it's written down with a reason and an end date.
      exceptions: [
        { id: "EX-014", person: "hisham", rule: "Dress code", detail: "Café outfit on client days", reason: "Says formal clothes block his creativity", approvedBy: "sherif", created: iso(-62), expires: iso(28), status: "active" },
        { id: "EX-015", person: "hisham", rule: "Personal devices at desk", detail: "Keeps his 'creativity device' on the desk", reason: "Helps him focus during deep work", approvedBy: "sherif", created: iso(-40), expires: iso(50), status: "active" },
        { id: "EX-016", person: "hisham", rule: "Core hours (9:00 to 17:00)", detail: "Starts at 11:00 every day", reason: "Works late on deployments", approvedBy: "sherif", created: iso(-35), expires: iso(55), status: "active" },
        { id: "EX-017", person: "hisham", rule: "No food or drinks at desks", detail: "Snacks and coffee at his desk", reason: "Not recorded", approvedBy: "sherif", created: iso(-20), expires: iso(70), status: "active" },
        { id: "EX-018", person: "ahmed", rule: "No food or drinks at desks", detail: "Milk juice at his desk", reason: "Long debugging sessions", approvedBy: "sherif", created: iso(-18), expires: iso(30), status: "denied" },
        { id: "EX-019", person: "youssef", rule: "Core hours (9:00 to 17:00)", detail: "Leaves at 16:30 on Thursday", reason: "Weekly medical appointment, note on file", approvedBy: "nour", created: iso(-10), expires: iso(45), status: "active" }
      ],

      // Private channel: complaints that don't go through the direct manager.
      complaints: [
        { code: "CASE-7Q2M", category: "Unfair blame", summary: "I was blamed for client slides that were never assigned to me.", aboutManager: true, identity: "confidential", from: "ahmed", received: stamp(-50), acked: stamp(-30), status: "Under review", reviewer: "nour", log: [
          { at: stamp(-50), text: "Received through the private channel" },
          { at: stamp(-50), text: "Names the direct manager, so routed to Nour (HR) instead of Sherif" },
          { at: stamp(-30), text: "Acknowledged by Nour" },
          { at: stamp(-8), text: "Task ownership records requested" }
        ] },
        { code: "CASE-K81D", category: "Favoritism", summary: "The rules here apply to everyone except one person.", aboutManager: true, identity: "anonymous", from: null, received: stamp(-5), acked: null, status: "New", reviewer: "nour", log: [
          { at: stamp(-5), text: "Received anonymously through the private channel" },
          { at: stamp(-5), text: "Names the direct manager, so routed to Nour (HR) instead of Sherif" }
        ] },
        { code: "CASE-3HZT", category: "Policy applied unequally", summary: "My request to drink at my desk was denied, but others do it every day.", aboutManager: false, identity: "confidential", from: "ahmed", received: stamp(-400), acked: stamp(-390), status: "Resolved", reviewer: "nour", resolution: "Drinks-at-desk rule updated for the whole team. Logged as a policy change, not an exception.", log: [
          { at: stamp(-400), text: "Received through the private channel" },
          { at: stamp(-390), text: "Acknowledged by Nour" },
          { at: stamp(-200), text: "Resolved: rule updated for everyone" }
        ] }
      ],

      // Tasks have owners, so a missed deliverable is recorded against whoever owned it.
      tasks: [
        { id: "T-31", title: "Client pitch slides", owner: "hisham", due: iso(-6) },
        { id: "T-32", title: "QA report for release 2.4", owner: "ahmed", due: iso(-3) },
        { id: "T-33", title: "Release notes", owner: "youssef", due: iso(4) },
        { id: "T-34", title: "Production deployment", owner: "hisham", due: iso(9) }
      ],

      // Discipline ladder: one record per breach, same steps for everyone.
      breaches: [
        { id: "B-101", person: "youssef", type: "Late arrival", note: "2 minutes late", date: iso(-9), excused: false, legacy: "Public warning in front of the team" },
        { id: "B-102", person: "hisham", type: "Missed deliverable", task: "T-31", note: "Client pitch slides not delivered", date: iso(-6), excused: false, legacy: "Blamed on Ahmed" },
        { id: "B-103", person: "hisham", type: "Late arrival", note: "Arrived 11:40", date: iso(-28), excused: true, excuseReason: "Manager waived it" },
        { id: "B-104", person: "hisham", type: "Late arrival", note: "Arrived 12:10", date: iso(-15), excused: true, excuseReason: "Manager waived it" },
        { id: "B-105", person: "ahmed", type: "Late arrival", note: "10 minutes late, metro delay", date: iso(-40), excused: false }
      ],

      // Coverage: who can do each critical duty, and how ready their understudy is.
      duties: [
        { id: "D-1", title: "Client deployments", owner: "hisham", understudy: "ahmed", readiness: 40 },
        { id: "D-2", title: "Production database access", owner: "hisham", understudy: null, readiness: 0 },
        { id: "D-3", title: "Client pitch decks", owner: "hisham", understudy: "youssef", readiness: 70 },
        { id: "D-4", title: "QA sign-off", owner: "ahmed", understudy: "youssef", readiness: 90 },
        { id: "D-5", title: "Sprint planning", owner: "sherif", understudy: "seif", readiness: 80 },
        { id: "D-6", title: "Expense approvals", owner: "sherif", understudy: "nour", readiness: 100 }
      ],
      leaves: [
        { person: "hisham", lastUnplugged: iso(-520), planned: null },
        { person: "sherif", lastUnplugged: iso(-210), planned: iso(40) },
        { person: "ahmed", lastUnplugged: iso(-150), planned: null }
      ],

      // Monthly pulse: "Rules here apply to everyone equally" (% agree).
      pulse: [
        { m: "Jul", v: 41 }, { m: "Aug", v: 38 }, { m: "Sep", v: 33 },
        { m: "Oct", v: 30 }, { m: "Nov", v: 46 }, { m: "Dec", v: 58 }
      ],

      calc: { value: 300000, salary: 360000, disengaged: 3, drop: 20, resign: 1, replace: 50 }
    };
  };
})();
