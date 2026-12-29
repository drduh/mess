"use strict";

const TIERS = [["alert", "Alerts"], ["notice", "Notices"], ["context", "Context"]];

const MARK_LABELS = { writable: "writable path", untyped: "no terminal" };

const ackKey = (s, row) => `${s.id}|${row.key}`;
const acked = (s, row) => state.acks.has(ackKey(s, row));
const threshold = (tune) => Number(recall(`mess-tune-${tune.key}`, tune.default));
const thresholdText = (tune, n) => (tune.unit === "seconds" ? typedSpan(n) : num(n));

function rowHidden(s, row) {
  if (s.tier === "alert") return false;
  const { tune } = s, key = row.key.toLowerCase();
  if (tune && (tune.keep === "above" ? row.measure < threshold(tune) : row.measure > threshold(tune))) return true;
  if (state.mutes.some((m) => key.includes(m.toLowerCase()))) return true;
  return state.hideSystem && (s.scope === "path" || s.scope === "binary")
    && state.labels.system.some((p) => row.key.startsWith(p));
}

const signalsOn = () => state.signals.filter((s) => !state.sigOff.includes(s.id));
const shownRows = (s) => s.rows.filter((row) => !rowHidden(s, row));
const liveRows = (s) => shownRows(s).filter((row) => !acked(s, row));
const inTier = (tier) => signalsOn().filter((s) => s.tier === tier && s.count);
const liveInTier = (tier) => inTier(tier).flatMap(liveRows).length;

function showAlerts() {
  const badge = (tier) => {
    const n = liveInTier(tier);
    return n ? `<button type="button" class="ctl ${tier}" data-signals="tier-${tier}">${plural(n, tier)}</button>` : "";
  };
  document.getElementById("alertBadge").innerHTML = badge("alert") + badge("notice");
  const alerts = liveInTier("alert");
  document.title = alerts ? `(${plural(alerts, "alert")}) mess` : "mess";
}

function showSignals(id) {
  goView("signals");
  const box = document.getElementById(id);
  for (let d = box; d; d = d.parentElement.closest("details")) {
    d.open = true;
    state.sigOpen.set(d.id, true);
  }
  box.scrollIntoView();
}

function saveSignals() {
  remember("mess-acks", JSON.stringify([...state.acks]));
  remember("mess-mutes", JSON.stringify(state.mutes));
  remember("mess-signals-off", JSON.stringify(state.sigOff));
  remember("mess-hide-system", state.hideSystem);
  renderSignals();
  showAlerts();
}

function seenAt({ first, last }) {
  const from = stampAxis(first);
  return from === stampAxis(last) ? from : spanText({ from: first, to: last });
}

function signalRow(s, row) {
  const act = (hook, value, label) =>
    `<button type="button" class="link" data-${hook}="${escapeHTML(value)}">${label}</button>`;
  const marks = row.marks.map((m) =>
    `<span class="flag" data-mark="${m}">${MARK_LABELS[m] || m}</span>`).join(" ");
  const age = s.tune && row.measure ? `${s.tune.label.toLowerCase()} ${thresholdText(s.tune, row.measure)}` : "";
  const names = row.who.slice(0, 4).join(", ") + (row.who.length > 4 ? ` and ${num(row.who.length - 4)} more` : "");
  return `<div class="sigrow${acked(s, row) ? " acked" : ""}">
    <span class="n">${num(row.n)}</span>
    <div><div class="k">${escapeHTML(mask(row.key))}</div>
      <div class="dim">${marks} ${[age, escapeHTML(names), seenAt(row)].filter(Boolean).join(" &middot; ")}</div></div>
    <span class="acts">${row.find ? eventsLink(row.find, "events") : ""}
      ${act("ack", ackKey(s, row), acked(s, row) ? "unack" : "ack")}
      ${s.tier === "alert" ? "" : act("mute", row.key, "hide")}</span></div>`;
}

function thresholdPick({ tune }) {
  const options = tune.choices.map((n) =>
    `<option value="${n}"${n === threshold(tune) ? " selected" : ""}>${thresholdText(tune, n)}</option>`).join("");
  return `<p><label>${escapeHTML(tune.label)} <select data-tune="${tune.key}">${options}</select></label></p>`;
}

const foldState = (id, open) => `id="${id}"${(state.sigOpen.get(id) ?? open) ? " open" : ""}`;

function signalBox(s) {
  const shown = shownRows(s), live = liveRows(s).length;
  const hidden = s.rows.length - shown.length, acks = shown.length - live;
  const counts = [
    plural(s.count, "event"), seenAt(s),
    acks && `${num(acks)} acknowledged`,
    hidden && `${num(hidden)} hidden`,
  ].filter(Boolean).join(" &middot; ");
  return `<details class="sig${live ? "" : " quiet"}" ${foldState(`sig-${s.id}`, live > 0)}>
    <summary><span><b>${escapeHTML(s.title)}</b> <span class="dim">${counts}</span></span>${spark(s.counts)}
      <button type="button" class="dismiss" data-signal-off="${s.id}"
        title="Turn off" aria-label="Turn off">&times;</button></summary>
    <p>${escapeHTML(s.summary)} <span class="dim">${escapeHTML(s.because)}</span></p>
    ${s.tune ? thresholdPick(s) : ""}
    ${shown.map((row) => signalRow(s, row)).join("")}
    ${s.distinct > s.rows.length ? `<p class="dim">First ${num(s.rows.length)} of ${num(s.distinct)}</p>` : ""}
  </details>`;
}

function tierBox([tier, label]) {
  const live = liveInTier(tier), shown = inTier(tier).flatMap(shownRows).length;
  const all = shown
    ? `<button type="button" class="link" data-ack-tier="${tier}">${live ? "ack all" : "unack all"}</button>` : "";
  return `<details class="tier ${tier}" ${foldState(`tier-${tier}`, tier !== "context")}>
    <summary><h3>${label}</h3> <span class="dim">${num(live)}</span> ${all}</summary>
    ${inTier(tier).map(signalBox).join("")}</details>`;
}

function signalTray() {
  const off = state.signals.filter((s) => state.sigOff.includes(s.id));
  const chips = [
    ...state.mutes.map((m) => `<button type="button" class="chip-mute" data-unmute="${escapeHTML(m)}"
      >${escapeHTML(short(m))} &times;</button>`),
    ...off.map((s) => `<button type="button" class="chip-mute" data-signal-on="${s.id}"
      >${escapeHTML(s.title)} +</button>`),
  ];
  return chips.length ? `<p class="note ovtray">Hidden: ${chips.join("")}
    <button type="button" class="link" data-show-all>Show all</button></p>` : "";
}

function renderSignals() {
  const none = signalsOn().filter((s) => !s.count);
  document.getElementById("signals").innerHTML = `${signalTray()}
    ${TIERS.map(tierBox).join("")}
    <details class="tier" ${foldState("tier-none", false)}>
      <summary><h3>No matches</h3> <span class="dim">${num(none.length)}</span></summary>
      ${facts(none.map((s) => [escapeHTML(s.title), escapeHTML(s.summary)]))}</details>`;
}

function ackTier(tier) {
  const live = liveInTier(tier);
  for (const s of inTier(tier)) {
    for (const row of shownRows(s)) state.acks[live ? "add" : "delete"](ackKey(s, row));
  }
}

function clickSignals(ev) {
  const fold = ev.target.closest("summary"), button = ev.target.closest("button");
  if (!button) {
    if (fold) state.sigOpen.set(fold.parentElement.id, !fold.parentElement.open);
    return;
  }
  const { ack, ackTier: tier, mute, unmute, signalOff, signalOn, showAll } = button.dataset;
  if (ack) {
    if (!state.acks.delete(ack)) state.acks.add(ack);
  } else if (tier) ackTier(tier);
  else if (mute) state.mutes = [...state.mutes, mute];
  else if (unmute) state.mutes = state.mutes.filter((m) => m !== unmute);
  else if (signalOff) state.sigOff = [...state.sigOff, signalOff];
  else if (signalOn) state.sigOff = state.sigOff.filter((id) => id !== signalOn);
  else if (showAll !== undefined) {
    state.mutes = [];
    state.sigOff = [];
  } else return;
  saveSignals();
}

const signalsView = {
  label: "Signals",
  render() {
    return `
    <form class="finder" id="muteForm">
      <input type="text" id="mutePattern" autocomplete="off" spellcheck="false"
        placeholder="hide rows containing" aria-label="Hide rows containing">
      <button type="button" class="toggle" id="systemPaths" aria-pressed="${!state.hideSystem}">system paths</button>
      <button type="button" class="link" data-fold-all="true">Expand all</button>
      <button type="button" class="link" data-fold-all="false">Collapse all</button>
    </form>
    <div id="signals"></div>`;
  },
  mount() {
    const form = document.getElementById("muteForm");
    const host = document.getElementById("signals");
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const box = document.getElementById("mutePattern"), pattern = box.value.trim();
      box.value = "";
      if (!pattern || state.mutes.includes(pattern)) return;
      state.mutes = [...state.mutes, pattern];
      saveSignals();
    });
    form.addEventListener("click", (ev) => {
      const { id, dataset } = ev.target;
      if (id === "systemPaths") {
        state.hideSystem = !state.hideSystem;
        ev.target.setAttribute("aria-pressed", !state.hideSystem);
        saveSignals();
      } else if (dataset.foldAll) {
        for (const box of host.querySelectorAll("details")) state.sigOpen.set(box.id, dataset.foldAll === "true");
        renderSignals();
      }
    });
    host.addEventListener("click", clickSignals);
    host.addEventListener("change", (ev) => {
      remember(`mess-tune-${ev.target.dataset.tune}`, ev.target.value);
      renderSignals();
      showAlerts();
    });
    renderSignals();
  },
};
