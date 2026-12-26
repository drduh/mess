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
  hello: `<path d="M8 3.1V1.5 M3.4 7.6H1.8 M14.2 7.6h-1.6 M4.6 4.2 3.5 3.1 M11.4 4.2l1.1-1.1"/><path d="M4.6 10.6a3.4 3.4 0 0 1 6.8 0"/><path d="M1.8 13.2h12.4"/>`,
};

function cardHead(mark, title) {
  return `<h3><svg class="cardmark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"
    >${CARD_MARKS[mark] || ""}</svg>${escapeHTML(title)}</h3>`;
}

function overviewCards(o, r) {
  return helloCard(r);
}

function renderOverviewParts() {
  const host = document.getElementById("ovCards");
  if (!host) return;
  host.innerHTML = overviewCards(state.overview, state.report);
}

const summaryView = {
  label: "Overview",
  render(r) {
    return `<div class="cards" id="ovCards">${overviewCards(state.overview, r)}</div>`;
  },
  async mount() {
    const need = [];
    if (!state.overview) need.push(loadOverview());
    await Promise.all(need);
    renderOverviewParts();
  },
};
