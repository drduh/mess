"use strict";

const HEALTH = {
  wait: "Reading",
  ok: "OK",
  warn: "Read failed",
  down: "No connection",
};

let lastRead = 0;
let lastHealth = { kind: "wait", detail: "" };

function health() {
  const [failed] = Object.values(state.failed);
  return failed && lastHealth.kind === "ok" ? { kind: "warn", detail: failed } : lastHealth;
}

function healthTitle() {
  const { kind, detail } = health();
  const when = lastRead ? ` Last read ${agoWords(lastRead)}.` : "";
  return `${HEALTH[kind]}.${when}${detail ? ` ${detail}` : ""}`;
}

function drawHealth() {
  const { kind } = health();
  const lamp = document.getElementById("health");
  document.getElementById("capture").classList.toggle("waiting", kind === "wait");
  lamp.className = `lamp ${kind}`;
  lamp.setAttribute("aria-label", HEALTH[kind]);
  lamp.closest(".lampbox").title = healthTitle();
}

function setHealth(kind, detail = "") {
  lastHealth = { kind, detail };
  drawHealth();
}

function setFailed(part, err) {
  if (err) state.failed[part] = err.message;
  else delete state.failed[part];
  drawHealth();
}

function readFailed(err) {
  const head = document.getElementById("capture");
  head.textContent = `Read failed: ${err.message}`;
  head.classList.add("failed");
  if (err.offline) setHealth("down");
  else setHealth("warn", err.message);
}

document.addEventListener("pointerenter", (ev) => {
  const box = ev.target.closest ? ev.target.closest(".lampbox") : null;
  if (box) box.title = healthTitle();
}, true);

function describe(capture) {
  const head = document.getElementById("capture");
  head.classList.remove("failed", "waiting");
  const shown = capture.events, all = capture.total;
  head.textContent = shown < all ? `${num(shown)} of ${num(all)} events` : "";
  showRange();
}

async function refresh() {
  try {
    await getJSON(api("/api/reload"), { method: "POST", headers: { "X-Mess": "reload" } });
    describe(await load());
  } catch (err) {
    readFailed(err);
    return;
  }
  resetDerived();
  keepPlace(() => show(viewFromHash()));
  lastRead = Date.now();
  setHealth("ok");
}

document.getElementById("autoDial").addEventListener("click", () => {
  setAutoReload(state.autoReload ? 0 : 60);
  refresh();
});

document.getElementById("maskNote").addEventListener("click", cycleMask);
document.getElementById("modeBadge").addEventListener("click", cycleMode);

document.getElementById("headSince").addEventListener("change", (ev) => {
  applyWindow(ev.target.value);
});

function resetDerived() {
  state.pulse = null;
  state.overview = null;
  state.stream = null;
  state.failed = {};
}

const KEYS = [
  { key: "?", what: "this list", do: () => { showKeys(!keysOpen()); return true; } },
  { key: "Esc", what: "close this list" },
  {
    key: "/", what: "search",
    do: () => {
      const box = document.querySelector("#main input[type=search]");
      if (!box) return false;
      box.select();
      return true;
    },
  },
  { key: "o", what: "Overview", do: () => goView("overview") },
  { key: "s", what: "Signals", do: () => goView("signals") },
  { key: "e", what: "Events", do: () => goView("events") },
  { key: "r", what: "reload", do: () => { refresh(); return true; } },
  { key: "t", what: "light, dark or system", do: () => { cycleMode(); return true; } },
  { key: "m", what: "mask account names", do: () => { cycleMask(); return true; } },
  {
    key: "n", what: "show or hide the sidebar",
    do: () => {
      setNav(navToggle.getAttribute("aria-expanded") !== "true");
      reshow();
      return true;
    },
  },
];

function goView(name) {
  if (!views[name]) return false;
  location.hash = "#" + name;
  show(name);
  return true;
}

const keysOpen = () => {
  const box = document.getElementById("keysHelp");
  return Boolean(box) && !box.hidden;
};

function showKeys(open) {
  const box = document.getElementById("keysHelp");
  if (!box) return;
  const list = document.getElementById("keysList");
  if (list && open) {
    list.innerHTML = KEYS.map((k) =>
      `<dt><kbd>${escapeHTML(k.key)}</kbd></dt><dd>${escapeHTML(k.what)}</dd>`).join("");
  }
  box.hidden = !open;
  document.body.classList.toggle("showkeys", open);
}

document.addEventListener("keydown", (ev) => {
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const el = ev.target;
  const typing = Boolean(el) && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"
    || el.tagName === "SELECT" || el.isContentEditable);

  if (ev.key === "Escape") {
    if (keysOpen()) { showKeys(false); ev.preventDefault(); return; }
    if (typing) el.blur();
    return;
  }
  if (typing || document.body.classList.contains("busy")) return;
  if (keysOpen() && ev.key !== "?") return;

  const hit = KEYS.find((k) => k.key === ev.key);
  if (hit && hit.do && hit.do()) ev.preventDefault();
});

const NAV = [
  { id: "start", label: "", views: ["overview", "signals", "events"] },
];

function loadFolded() {
  let saved = [];
  try {
    saved = JSON.parse(recall("mess-nav-folded", "[]"));
  } catch (e) {
    saved = [];
  }
  const groups = new Set(NAV.map((g) => g.id));
  const kept = Array.isArray(saved) ? saved.filter((id) => groups.has(id)) : [];
  state.folded = new Set(kept);
  if (!Array.isArray(saved) || kept.length !== saved.length) saveFolded();
}

function saveFolded() {
  remember("mess-nav-folded", JSON.stringify([...state.folded]));
}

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

const navToggle = document.getElementById("navToggle");

function setNav(open) {
  document.querySelector(".frame").classList.toggle("nav-hidden", !open);
  navToggle.setAttribute("aria-expanded", String(open));
  remember("mess-nav", String(open));
}

navToggle.addEventListener("click", () => {
  const open = navToggle.getAttribute("aria-expanded") !== "true";
  setNav(open);
  reshow();
});

async function applyWindow(since) {
  if (since === state.since) return;

  const pick = document.getElementById("headSince");
  const previous = state.since;
  state.since = since;
  pick.disabled = true;
  setBusy(true, since ? `last ${since}` : "all events");
  try {
    describe(await load());
  } catch (err) {
    state.since = previous;
    readFailed(err);
    return;
  } finally {
    pick.disabled = false;
    setBusy(false);
    showRange();
  }
  remember("mess-since", since);
  resetDerived();
  reshow();
  setHealth("ok");
}

const HEAD_RANGES = ["", "15m", "1h", "6h", "12h", "24h", "3d", "7d"];

function showRange() {
  const pick = document.getElementById("headSince");
  if (!pick) return;
  const opts = HEAD_RANGES.includes(state.since) ? HEAD_RANGES : [...HEAD_RANGES, state.since];
  pick.innerHTML = opts.map((v) =>
    `<option value="${escapeHTML(v)}"${v === state.since ? " selected" : ""}>${v ? escapeHTML(v) : "all"}</option>`).join("");
  const cap = state.capture || {};
  const wrap = pick.closest(".range");
  if (wrap && cap.events) {
    wrap.title = `${stamp(cap.first)} to ${stamp(cap.last)}`;
  }
}

let autoTimer = null;
let autoTick = null;
let autoDue = 0;

function stopAuto() {
  if (autoTimer) clearTimeout(autoTimer);
  if (autoTick) clearInterval(autoTick);
  autoTimer = autoTick = null;
}

function scheduleAuto(ms) {
  stopAuto();
  if (!state.autoReload || document.hidden) return;
  const again = () => {
    autoDue = Date.now() + state.autoReload * 1000;
    refresh();
    autoTimer = setTimeout(again, state.autoReload * 1000);
  };
  autoTimer = setTimeout(again, Math.max(0, ms));
  autoTick = setInterval(drawDial, 500);
}

function setAutoReload(seconds) {
  state.autoReload = Math.max(0, seconds || 0);
  remember("mess-auto", String(state.autoReload));
  stopAuto();
  autoDue = state.autoReload ? Date.now() + state.autoReload * 1000 : 0;
  scheduleAuto(state.autoReload * 1000);
  drawDial();
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopAuto();
    return;
  }
  if (!state.autoReload) return;
  const left = autoDue - Date.now();
  if (left <= 0) {
    autoDue = Date.now() + state.autoReload * 1000;
    refresh();
    scheduleAuto(state.autoReload * 1000);
  } else {
    scheduleAuto(left);
  }
  drawDial();
});

const DIAL_LEN = 2 * Math.PI * 9;

function drawDial() {
  const dial = document.getElementById("autoDial");
  if (!dial) return;
  const sweep = dial.querySelector(".sweep");
  const on = state.autoReload > 0;
  dial.classList.toggle("on", on);
  if (!on) {
    sweep.style.strokeDasharray = `${DIAL_LEN} 0`;
    sweep.style.strokeDashoffset = "0";
    dial.title = "Auto-reload: off";
    return;
  }
  const due = Math.max(0, autoDue - Date.now()) / 1000;
  const left = due / state.autoReload;
  sweep.style.strokeDasharray = `${DIAL_LEN} ${DIAL_LEN}`;
  sweep.style.strokeDashoffset = `${DIAL_LEN * (1 - left)}`;
  dial.title = `Auto-reload: every ${typedSpan(state.autoReload)}, next in ${Math.ceil(due)}s`;
}

function viewFromHash() {
  const hash = (location.hash || "#" + (state.home || "overview")).slice(1).split("/")[0];
  return hash;
}

function show(name) {
  if (!state.report) return;
  const view = views[name] ? name : "overview";
  state.view = view;
  for (const a of document.querySelectorAll("nav a")) {
    a.setAttribute("aria-current", a.dataset.view === view ? "true" : "false");
  }
  document.getElementById("main").innerHTML =
    views[view].render(state.report);
  if (views[view].mount) views[view].mount();
  showAlerts();
}

const reshow = () => show(state.view || "overview");

let lastWidth = window.innerWidth;
let resizeTimer;
window.addEventListener("resize", () => {
  if (window.innerWidth === lastWidth) return;
  lastWidth = window.innerWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(reshow, 200);
});

function keepPlace(redraw) {
  const main = document.getElementById("main");
  const at = main ? main.scrollTop : 0;
  redraw();
  if (!main || !at) return;
  requestAnimationFrame(() => {
    main.scrollTop = Math.min(at, Math.max(0, main.scrollHeight - main.clientHeight));
  });
}

document.addEventListener("click", async (ev) => {
  const events = ev.target.closest("[data-events]");
  if (events) {
    askEvents(events.dataset.events);
    return;
  }
  const signals = ev.target.closest("[data-signals]");
  if (signals) {
    showSignals(signals.dataset.signals);
    return;
  }
  const goto = ev.target.closest("[data-goto]");
  if (goto) {
    const view = goto.dataset.goto;
    location.hash = "#" + view;
    show(view);
    return;
  }
  const fold = ev.target.closest("nav button.navgroup[data-fold]");
  if (fold) {
    const id = fold.dataset.fold;
    if (state.folded.has(id)) state.folded.delete(id);
    else state.folded.add(id);
    saveFolded();
    renderNav();
    return;
  }
  const nav = ev.target.closest("nav a");
  if (nav) {
    ev.preventDefault();
    location.hash = "#" + nav.dataset.view;
    show(nav.dataset.view);
  }
});

async function getJSON(url, options) {
  const res = await fetch(url, options).catch(() => {
    throw Object.assign(new Error("no connection"), { offline: true });
  });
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
    signals: report.signals || [],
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
  state.byName = new Map(state.nodes.map((n) => [n.name, n]));
  seedUsers(state.nodes);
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
  if (on && lastHealth.kind === "ok") setHealth("wait");
}

async function waitForCapture() {
  for (;;) {
    try {
      return await load();
    } catch (err) {
      if (!err.message.includes("reading the capture")) throw err;
      await new Promise((go) => setTimeout(go, 400));
    }
  }
}

(async function start() {
  setHealth("wait");
  loadFolded();
  setNav(recall("mess-nav", "true") !== "false");
  state.since = recall("mess-since", "");
  const level = recall("mess-mask", "off");
  state.mask = MASK_LEVELS.includes(level) ? level : "off";
  showMaskBadge();
  state.ovOrder = recall("mess-ov-order", "").split(",").filter(Boolean);
  state.ovShut = recall("mess-ov-shut", "").split(",").filter(Boolean);
  state.ovHide = recall("mess-ov-hide", "").split(",").filter(Boolean);
  const cols = recall("mess-event-cols", "").split(",").filter((k) => EVENT_COLS[k]);
  state.eventCols = cols.length ? cols : EVENT_COL_DEFAULT;
  const [col, dir] = recall("mess-event-sort", "").split(":");
  if (EVENT_COLS[col]) state.eventSort = { col, dir };
  state.eventTags = recall("mess-event-tags", "true") !== "false";
  state.mutes = recallList("mess-mutes");
  state.acks = new Set(recallList("mess-acks"));
  state.sigOff = recallList("mess-signals-off");
  state.hideSystem = recall("mess-hide-system", "true") !== "false";
  setMode(recall("mess-mode", "system"));
  setAutoReload(Number(recall("mess-auto", "0")));
  renderNav();
  showRange();
  try {
    describe(await waitForCapture());
  } catch (err) {
    readFailed(err);
    document.getElementById("main").innerHTML = `<p class="empty">Read failed: ${escapeHTML(err.message)}</p>`;
    return;
  } finally {
    setBusy(false);
  }
  lastRead = Date.now();
  setHealth("ok");
  show(viewFromHash());
})();
