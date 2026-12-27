"use strict";

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Late night" : h < 12 ? "Good morning"
    : h < 18 ? "Good afternoon" : h < 22 ? "Good evening" : "Good night";
}

function figure(n, label, goto, tone) {
  const body = `<b>${typeof n === "number" ? num(n) : n}</b><em>${label}</em>`;
  const cls = `figure${tone === "alert" ? " alert" : ""}`;
  return goto
    ? `<button class="${cls}" data-goto="${goto}">${body}</button>`
    : `<div class="${cls}">${body}</div>`;
}

function rootEvents() {
  return (state.users || []).filter((u) => u.uid === 0).reduce((a, u) => a + u.events, 0);
}

function captureHost() {
  const hosts = ((state.overview || {}).health || {}).hosts || [];
  return hosts.length === 1 ? hosts[0] : "";
}

function helloCard(r) {
  const host = captureHost();
  const cap = state.capture || {};
  const over = cap.seconds
    ? ` over the last <b title="${num(Math.round(cap.seconds))} seconds">${escapeHTML(spanUp(cap.seconds))}</b>`
    : "";
  return `<section class="card">${cardHead("hello", greeting())}
    <p class="lead">Here is what ${host ? `<b>${escapeHTML(host)}</b>` : "the machine"} did${over}.</p>
    <div class="figures">${overviewFigures(r, state.overview)}</div>
    ${(() => { const line = healthLine(state.overview);
      return line ? `<p class="health">${line}</p>` : ""; })()}
    <p class="more"><button class="link" data-goto="health">Coverage &rarr;</button></p>
  </section>`;
}

function activityCard() {
  return `<section class="card">${cardHead("activity", "Activity")}
    <div id="pulse"><p class="empty">Loading</p></div>
    <p class="more"><button class="link" data-goto="timeline">Timeline &rarr;</button></p>
  </section>`;
}

function waiting(mark, title) {
  return `<section class="card">${cardHead(mark, title)}
    <p class="lead dim">Loading</p></section>`;
}

async function loadPulse() {
  state.pulse = await fetch(api("/api/timeline")).then((r) => r.json());
}

function renderPulse() {
  const host = document.getElementById("pulse");
  const t = state.pulse;
  if (!host || !t) return;
  if (!t.buckets) {
    host.innerHTML = `<p class="empty">No events</p>`;
    return;
  }

  const W = chartWidth(host), H = 78, plot = 54, x0 = 4, cw = W - 8;
  const bw = cw / t.buckets;
  const startMs = new Date(t.start).getTime(), endMs = new Date(t.end).getTime();

  let bars = "";
  t.total.forEach((count, i) => {
    if (!count) return;
    const x = (x0 + i * bw).toFixed(2), w = Math.max(0.9, bw - 0.3).toFixed(2);
    const scale = Math.max(1.5, (count / t.peak) * plot) / count;
    let y = plot;
    for (const kind of ["system", "app", "person"]) {
      const h = t.who[kind][i] * scale;
      if (!h) continue;
      y -= h;
      bars += `<rect x="${x}" y="${y.toFixed(2)}" width="${w}" height="${h.toFixed(2)}" class="cell ${kind}"></rect>`;
    }
  });

  let axis = "";
  for (let i = 0; i <= 4; i++) {
    const x = x0 + (cw / 4) * i;
    const when = new Date(startMs + ((endMs - startMs) / 4) * i);
    axis += `<line x1="${x}" y1="0" x2="${x}" y2="${plot}" class="grid"></line>
      <text x="${x}" y="${H - 6}" class="axis"
      text-anchor="${i === 0 ? "start" : i === 4 ? "end" : "middle"}">${stampAxis(when)}</text>`;
  }

  const sum = (counts) => counts.reduce((a, b) => a + b, 0);
  const total = sum(t.total);
  const legend = [["person", "people"], ["app", "apps"], ["system", "system"]].map(([kind, label]) => {
    const n = sum(t.who[kind]);
    return `<span><i class="swatch ${kind}"></i> ${label} <b>${num(n)}</b>
      <span class="dim">${Math.round((n / total) * 100)}%</span></span>`;
  }).join("");

  const peakAt = t.total.indexOf(t.peak);
  const peakSpan = spanText(columnSpan(t.start, t.end, t.buckets, peakAt));
  const busiest = t.top[peakAt].slice(0, 2).map((c) => `<b>${escapeHTML(c.key)}</b>`).join(" and ");

  host.innerHTML = `<svg id="pulseChart" class="chart strip fit"
    viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin meet"
    >${axis}${bars}${hitColumns(t.buckets, x0, cw, plot)}</svg>
    <p class="pulse-legend">${legend}</p>
    <p class="note tlhover" id="pulseNote">One column per ${typedSpan(t.seconds)}. Busiest ${peakSpan}: ${num(t.peak)} events, mostly ${busiest}.</p>`;

  wireColumns(document.getElementById("pulseChart"), {
    start: t.start, end: t.end, buckets: t.buckets, counts: t.total,
    note: document.getElementById("pulseNote"),
    detail: (i) => t.top[i].map((c) => `${escapeHTML(c.key)} ${num(c.n)}`).join(", "),
  });
}

async function loadOverview() {
  state.overview = await fetch(api("/api/overview")).then((r) => r.json());
}

const MISSING_PCT = 5;

function missingShare(h) {
  const expected = h.sequenced + h.dropped;
  return expected ? (h.dropped / expected) * 100 : 0;
}

function overviewFigures(r, o) {
  const dash = `<span class="dim">&hellip;</span>`;
  const blankFigure = (label) => `<div class="figure"><b>${dash}</b><em>${label}</em></div>`;
  const h = o ? o.health : null;
  const missing = h ? missingShare(h) : 0;
  return [
    figure(r.total, "exec events", "events"),
    figure(rootEvents(), "as root", "users"),
    o ? figure(o.people.sessions, "sessions", "sessions") : blankFigure("sessions"),
    o ? figure(o.vendors.length, o.vendors.length === 1 ? "vendor" : "vendors", "provenance") : blankFigure("vendors"),
    h && missing > MISSING_PCT
      ? figure(num(h.dropped), "missing events", "health", "alert") : "",
  ].join("");
}

function healthLine(o) {
  if (!o) return "";
  const h = o.health;
  const parts = [
    h.hosts.length > 1 ? `hosts ${h.hosts.map(escapeHTML).join(", ")}` : "",
    h.withTarget === h.events ? ""
      : h.withTarget ? `<span class="warn">${num(h.withTarget)} of ${num(h.events)} events have a target</span>`
      : `<span class="warn">no targets (older log format)</span>`,
    h.sequenced ? "" : `<span class="dim">no sequence numbers</span>`,
    h.bad ? `<button type="button" class="link warn" data-goto="health">skipped ${num(h.bad)} unreadable ${h.bad === 1 ? "line" : "lines"}</button>` : "",
  ].filter(Boolean);
  return parts.join(" &middot; ");
}

const CARD_MARKS = {
  people: `<path d="M8 8a2.6 2.6 0 1 0 0-5.2A2.6 2.6 0 0 0 8 8Z M3 13.5c0-2.4 2.2-3.8 5-3.8s5 1.4 5 3.8"/>`,
  software: `<path d="M2.5 4.5h11v7h-11z M5 7.5l1.6 1.6L5 10.7 M8.6 10.7h2.4"/>`,
  changes: `<path d="M3 9.5a5 5 0 0 1 8.6-3.4 M13 6.5a5 5 0 0 1-8.6 3.4 M11.6 3.4v2.7H8.9 M4.4 12.6V9.9h2.7"/>`,
  hello: `<path d="M8 3.1V1.5 M3.4 7.6H1.8 M14.2 7.6h-1.6 M4.6 4.2 3.5 3.1 M11.4 4.2l1.1-1.1"/><path d="M4.6 10.6a3.4 3.4 0 0 1 6.8 0"/><path d="M1.8 13.2h12.4"/>`,
  activity: `<path d="M1.8 9.2h2.4l1.5-5 2 9 1.7-6 1.2 2h3.6"/>`,
};

function cardHead(mark, title) {
  return `<h3><svg class="cardmark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"
    >${CARD_MARKS[mark] || ""}</svg>${escapeHTML(title)}<button type="button" class="dismiss"
    data-hide-card title="Hide card" aria-label="Hide card">&times;</button></h3>`;
}

function accountBars() {
  const users = state.users.filter((u) => uidKind(u.uid) !== "service")
    .sort((a, b) => b.events - a.events || a.uid - b.uid);
  if (!users.length) return "";
  const max = Math.max(1, users[0].events);
  return `<div class="rank accountbars">${users.map((u) => `
    <button type="button" class="row arow" data-user="${u.uid}" data-tone="${uidKind(u.uid)}"
      style="--w:${Math.max(1, (u.events / max) * 100).toFixed(1)}%" title="${plural(u.events, "event")}">
      <span class="n">${num(u.events)}</span>
      <span class="k">${escapeHTML(who(u.uid))}</span>
      <span class="dim">${u.nonSys ? `${num(u.nonSys)} third-party` : ""}</span>
    </button>`).join("")}</div>`;
}

function latestCommand(l) {
  const args = (l.cmd || []).slice(l.script ? 2 : 1).join(" ");
  const line = `${commandName(l.script || l.image)} ${short(args)}`.trim();
  return `<code>${escapeHTML(line)}</code>
    <span class="dim">${agoShort(l.time)}${l.tty ? ", " + escapeHTML(l.tty.replace("/dev/", "")) : ""}</span>
    <button class="link" data-open-session="${l.sid}">open</button>`;
}

function peopleCard(o) {
  const p = o.people;
  if (!p.sessions) {
    return `<section class="card">${cardHead("people", "People")}
      <p class="lead dim">No terminal sessions</p></section>`;
  }
  const lead = `<b>${num(p.sessions)}</b> terminal ${p.sessions === 1 ? "session" : "sessions"} &middot;
    <b>${num(p.commands)}</b> commands typed` +
    (p.root ? ` &middot; <b class="asroot">${num(p.root)}</b> as root` : "");
  return `<section class="card">${cardHead("people", "People")}
    <p class="lead">${lead}</p>
    ${accountBars()}
    ${facts([
      ["as root by", p.rootBy.map((c) => `${uidLink(c.key)} <span class="dim">&times;${num(c.n)}</span>`).join(", ")],
      ["over ssh", p.remote ? plural(p.remote, "session") : ""],
      ["terminals", p.terminals.map((c) => `${escapeHTML(bundleName(c.key))} <span class="dim">${num(c.n)}</span>`).join(", ")],
      ["latest", p.latest ? latestCommand(p.latest) : ""],
    ])}
    <p class="more"><button class="link" data-goto="sessions">Sessions &rarr;</button></p></section>`;
}

function softwareCard(o) {
  const s = o.started;
  const vendors = o.vendors.map((v) =>
    `<button class="vchip" data-events-query="team:${escapeHTML(v.team)}" title="Show events">
      <b>${escapeHTML(v.label)}</b> <span class="dim">${escapeHTML(v.team)}</span> <span class="n">${num(v.n)}</span></button>`).join("");
  return `<section class="card">${cardHead("software", "Software")}
    <p class="lead"><b>${num(s.third)}</b> third-party${
      s.unsigned ? ` &middot; <b class="warn">${num(s.unsigned)}</b> with no team` : ""} &middot; <b>${num(s.apple)}</b> Apple</p>
    ${vendors ? `<div class="vchips">${vendors}</div>` : ""}
    ${facts([
      ["apps active", o.apps.map((c) => `<span title="${escapeHTML(c.key)}">${escapeHTML(bundleName(c.key))}</span>`).join(", ")],
    ])}
    <p class="more"><button class="link" data-goto="provenance">Provenance &rarr;</button></p></section>`;
}

function changesCard(o) {
  const binary = (name) => `<button class="link" data-go="${escapeHTML(name)}">${escapeHTML(name)}</button>`;
  const arrived = o.arrived.slice(0, 6).map((a) =>
    `<span class="bit">${binary(a.name)} <span class="dim">${escapeHTML(a.kind)} ${clock(a.first)}</span></span>`).join("");
  const more = o.arrived.length > 6 ? `<span class="bit dim">and ${num(o.arrived.length - 6)} more</span>` : "";
  const changed = o.changed.map((c) =>
    `<span class="bit"><span class="warn">${num(c.builds)} builds</span> of ${binary(c.name)}
      <span class="dim">since ${clock(c.since)}</span></span>`).join("");
  return `<section class="card">${cardHead("changes", "Changes")}
    <p class="lead"><span title="First seen in the last fifth of the range"><b>${num(o.arrived.length)}</b> new ${
      o.arrived.length === 1 ? "binary" : "binaries"}</span>${
      o.changed.length ? ` &middot; <b class="warn">${num(o.changed.length)}</b> changed` : ""}</p>
    ${facts([
      ["new", arrived + more],
      ["changed", changed],
    ])}
    <p class="more"><button class="link" data-goto="changes">Changes &rarr;</button></p></section>`;
}

const OV_CARDS = {
  hello: { label: "Greetings", build: (o, r) => helloCard(r) },
  activity: { label: "Activity", build: () => activityCard() },
  people: { label: "People", build: (o) => (o ? peopleCard(o) : waiting("people", "People")) },
  software: { label: "Software", build: (o) => (o ? softwareCard(o) : waiting("software", "Software")) },
  changes: { label: "Changes", build: (o) => (o ? changesCard(o) : waiting("changes", "Changes")) },
};

const OV_DEFAULT = Object.keys(OV_CARDS);

function overviewOrder() {
  const order = state.ovOrder.filter((k) => OV_CARDS[k]);
  OV_DEFAULT.forEach((k, i) => {
    if (order.includes(k)) return;
    const before = OV_DEFAULT.slice(0, i).findLast((d) => order.includes(d));
    order.splice(order.indexOf(before) + 1, 0, k);
  });
  return order;
}

function overviewCards(o, r) {
  return overviewOrder().filter((k) => !state.ovHide.includes(k)).map((k) =>
    `<div class="ovslot${state.ovShut.includes(k) ? " shut" : ""}" draggable="true" data-card="${k}"
      >${OV_CARDS[k].build(o, r)}</div>`).join("");
}

function overviewTray() {
  if (!state.ovHide.length && !state.ovShut.length && !state.ovOrder.length) return "";
  const hidden = state.ovHide.filter((k) => OV_CARDS[k]).map((k) =>
    `<button type="button" class="chip-mute" data-show-card="${k}">${OV_CARDS[k].label} +</button>`).join("");
  return `${hidden ? `Hidden: ${hidden}` : ""}
    <button type="button" class="link" data-ov-reset>Reset cards</button>`;
}

function saveCards() {
  remember("mess-ov-order", state.ovOrder.join(","));
  remember("mess-ov-shut", state.ovShut.join(","));
  remember("mess-ov-hide", state.ovHide.join(","));
  renderOverviewParts();
}

function wireCards() {
  const cards = document.getElementById("ovCards");
  const slotOf = (ev) => ev.target.closest(".ovslot");
  const toggle = (list, key) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);

  cards.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-hide-card]")) state.ovHide = toggle(state.ovHide, slotOf(ev).dataset.card);
    else if (ev.target.closest(".card h3")) state.ovShut = toggle(state.ovShut, slotOf(ev).dataset.card);
    else return;
    saveCards();
  });

  document.getElementById("ovTray").addEventListener("click", (ev) => {
    const show = ev.target.closest("[data-show-card]");
    if (show) state.ovHide = toggle(state.ovHide, show.dataset.showCard);
    else if (ev.target.closest("[data-ov-reset]")) state.ovHide = state.ovShut = state.ovOrder = [];
    else return;
    saveCards();
  });

  let held = null;
  cards.addEventListener("dragstart", (ev) => {
    const slot = slotOf(ev);
    held = slot.dataset.card;
    slot.classList.add("dragging");
    ev.dataTransfer.effectAllowed = "move";
    ev.dataTransfer.setData("text/plain", held);
  });
  cards.addEventListener("dragend", () => {
    for (const s of cards.children) s.classList.remove("dragging", "over");
    held = null;
  });
  cards.addEventListener("dragover", (ev) => {
    const slot = slotOf(ev);
    if (!slot || !held) return;
    ev.preventDefault();
    for (const s of cards.children) s.classList.toggle("over", s === slot);
  });
  cards.addEventListener("drop", (ev) => {
    const slot = slotOf(ev);
    if (!slot || !held) return;
    ev.preventDefault();
    const order = overviewOrder();
    const from = order.indexOf(held), to = order.indexOf(slot.dataset.card);
    order.splice(to, 0, ...order.splice(from, 1));
    held = null;
    state.ovOrder = order;
    saveCards();
  });
}

function renderOverviewParts() {
  const cards = document.getElementById("ovCards");
  if (!cards) return;
  cards.innerHTML = overviewCards(state.overview, state.report);
  document.getElementById("ovTray").innerHTML = overviewTray();
  renderPulse();
}

const summaryView = {
  label: "Overview",
  render(r) {
    return `<div class="cards" id="ovCards">${overviewCards(state.overview, r)}</div>
    <p class="note ovtray" id="ovTray">${overviewTray()}</p>`;
  },
  async mount() {
    wireCards();
    const need = [];
    if (!state.pulse) need.push(loadPulse());
    if (!state.overview) need.push(loadOverview());
    await Promise.all(need);
    renderOverviewParts();
  },
};
