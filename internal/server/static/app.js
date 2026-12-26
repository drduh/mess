"use strict";

function describe(capture) {
  const head = document.getElementById("capture");
  head.classList.remove("failed", "waiting");
  const shown = capture.events, all = capture.total;
  head.textContent = shown < all ? `${num(shown)} of ${num(all)} events` : "";
}

const NAV = [
  { id: "start", label: "", views: ["overview", "signals", "events"] },
];

function renderNav() {
  document.getElementById("nav").innerHTML = NAV.map((g) => {
    const shut = state.folded.has(g.id);
    const links = g.views.filter((k) => views[k]).map((k) =>
      `<a href="#${k}" data-view="${k}">${views[k].label}</a>`).join("");
    const head = g.label
      ? `<button type="button" class="navgroup${shut ? " shut" : ""}"
          data-fold="${g.id}" aria-expanded="${!shut}">${g.label}</button>`
      : "";
    return `<div class="group">${head}
      <div class="links"${g.label && shut ? " hidden" : ""}>${links}</div></div>`;
  }).join("");

  const open = (location.hash || "#overview").slice(1);
  for (const a of document.querySelectorAll("nav a")) {
    a.setAttribute("aria-current", a.dataset.view === open ? "true" : "false");
  }
}

function viewFromHash() {
  const hash = (location.hash || "#" + (state.home || "overview")).slice(1).split("/")[0];
  return hash;
}

function show(name) {
  const view = views[name] ? name : "overview";
  state.view = view;
  for (const a of document.querySelectorAll("nav a")) {
    a.setAttribute("aria-current", a.dataset.view === view ? "true" : "false");
  }
  document.getElementById("main").innerHTML =
    views[view].render(state.report);
  if (views[view].mount) views[view].mount();
}

document.addEventListener("click", async (ev) => {
  const goto = ev.target.closest("[data-goto]");
  if (goto) {
    const view = goto.dataset.goto;
    location.hash = "#" + view;
    show(view);
    return;
  }
  const nav = ev.target.closest("nav a");
  if (nav) {
    ev.preventDefault();
    location.hash = "#" + nav.dataset.view;
    show(nav.dataset.view);
  }
});

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error((await res.text()).trim() || res.statusText);
  return res.json();
}

async function load() {
  const [capture, report, nodes, users, origins, labels] = await Promise.all([
    getJSON(api("/api/capture")),
    getJSON(api("/api/report")),
    getJSON(api("/api/nodes")),
    getJSON(api("/api/users")),
    getJSON(api("/api/origins")),
    getJSON("/api/labels"),
  ]);
  Object.assign(state, {
    capture, report,
    nodes: nodes.nodes || [],
    users: users.users || [],
    window: { start: nodes.start, end: nodes.end, buckets: nodes.buckets },
    origins: origins || {},
    labels: {
      roles: labels.roles || {},
      categories: labels.categories || {},
      system: labels.system || [],
      vocabulary: labels.vocabulary || [],
      bits: labels.bits || null,
      bundles: labels.bundles || {},
      notes: labels.notes || {},
    },
  });
  return capture;
}

window.addEventListener("hashchange", () => {
  const view = viewFromHash();
  if (view !== state.view) show(view);
});

function setBusy(on, what) {
  document.body.classList.toggle("busy", !!on);
  const note = document.getElementById("loadNote");
  if (note && what) note.textContent = what;
}

async function waitForCapture() {
  const every = 400, giveUpAfter = 120000;
  const until = Date.now() + giveUpAfter;
  for (;;) {
    try {
      return await load();
    } catch (err) {
      if (!String(err.message).includes("reading the capture") || Date.now() > until) throw err;
      await new Promise((go) => setTimeout(go, every));
    }
  }
}

(async function start() {
  try {
    describe(await waitForCapture());
  } finally {
    setBusy(false);
  }

  renderNav();
  show(viewFromHash());
})();
