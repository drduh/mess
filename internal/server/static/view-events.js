"use strict";

const PAGE = 150;

const EVENT_COLS = {
  time: { label: "time", cls: "when", cell: (e) => stamp(e.time) },
  user: { label: "uid", cell: userCell },
  caller: { label: "caller", cell: (e) => nameCell("caller", e.path) },
  started: { label: "started", cell: (e) => nameCell("started", startedPath(e), e.script) },
  signing: { label: "signing", cell: signingCell },
  argv: { label: "arguments", cls: "argv", text: (e) => (e.cmd || []).slice(1).join(" ") },
  pid: { label: "pid", cls: "num", cell: (e) => eventsLink(`pid:${e.pid}`, e.pid) },
  ppid: { label: "ppid", cls: "num", cell: (e) => eventsLink(`pid:${e.ppid}`, e.ppid) },
  session: { label: "session", cls: "num", cell: (e) => (e.sid ? eventsLink(`sid:${e.sid}`, e.sid) : "") },
  tty: { label: "terminal", cell: (e) => escapeHTML(e.tty || "") },
  cwd: { label: "working dir", cls: "argv", text: (e) => e.cwd || "" },
  arch: { label: "arch", cell: (e) => (e.cpu ? escapeHTML(archName(e.cpu)) : "") },
  seq: { label: "sequence", cls: "num", cell: (e) => (e.seq ? eventsLink(`seq:${e.seq}`, e.seq) : "") },
};

const EVENT_COL_DEFAULT = ["time", "user", "caller", "started", "signing", "argv"];

function filterCell(query, label, { cls = "link", title = "", extra = "" } = {}) {
  const q = escapeHTML(query);
  return `<button type="button" class="${cls}" data-events="${q}" title="${escapeHTML(title)}">${
    escapeHTML(label)}</button>${extra}
    <button type="button" class="hider" data-hide="${q}" title="Exclude">&times;</button>`;
}

function userCell(e) {
  let extra = "";
  if (e.tgt && e.tgt.uid !== e.uid) {
    extra += ` <span class="shift" title="started as uid ${e.tgt.uid}">&rarr;${escapeHTML(who(e.tgt.uid))}</span>`;
  }
  if (e.tty) extra += ` <span class="tty" title="${escapeHTML(e.tty)}">tty</span>`;
  return filterCell(`uid:${e.uid}`, who(e.uid), { extra });
}

function nameCell(field, path, script) {
  const name = commandName(path);
  let extra = script
    ? ` <span class="script" title="${escapeHTML(mask(script))}">${escapeHTML(commandName(script))}</span>` : "";
  if (state.eventTags) {
    const { category, role } = binaryNamed(name);
    extra += catTag(category || state.origins[path]) + roleTag(role);
  }
  return filterCell(searchTerm(field, name), name, { extra, title: mask(path) });
}

function signingCell(e) {
  const s = signingOf(e);
  const title = s.sign || "no signing id";
  if (s.sys) return filterCell("signed:apple", "Apple", { cls: "tag platform", title });
  if (s.team) return filterCell(`team:${s.team}`, s.team, { cls: "tag third", title });
  return filterCell("signed:unsigned", "unsigned", { cls: "tag unsigned", title });
}

let eventRequest = 0;

async function loadEvents(offset = 0) {
  const request = ++eventRequest;
  const query = new URLSearchParams({
    q: state.eventQuery, offset, limit: PAGE,
    sort: state.eventSort.col, dir: state.eventSort.dir,
  });
  if (state.eventRange) {
    query.set("from", state.eventRange.from.toISOString());
    query.set("to", state.eventRange.to.toISOString());
  }
  try {
    const page = await getJSON(api("/api/events?" + query));
    if (request !== eventRequest || (offset && !state.stream)) return;
    const rows = offset ? state.stream.rows.concat(page.events) : page.events;
    state.stream = { ...page, rows };
    setFailed("events");
  } catch (err) {
    if (request !== eventRequest) return;
    if (!offset) state.stream = null;
    setFailed("events", err);
  }
  renderEvents();
}

function askEvents(query, range = null) {
  state.eventQuery = query;
  state.eventRange = range;
  state.stream = null;
  goView("events");
}

let searchTimer;

function searchEvents(query) {
  state.eventQuery = query;
  state.eventRange = null;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadEvents, 250);
}

function excludeEvents(term) {
  const query = state.eventQuery.trim();
  if (` ${query} `.includes(` -${term} `)) return;
  const find = document.getElementById("eventFind");
  find.value = `${query} -${term}`.trim();
  searchEvents(find.value);
}

function pickInterval(range) {
  const picked = state.eventRange;
  state.eventRange = picked && +picked.from === +range.from && +picked.to === +range.to ? null : range;
  loadEvents();
}

function sortEvents(col) {
  const { col: was, dir } = state.eventSort;
  const first = col === "time" || col === "seq" ? "desc" : "asc";
  state.eventSort = { col, dir: col !== was ? first : dir === "asc" ? "desc" : "asc" };
  remember("mess-event-sort", `${state.eventSort.col}:${state.eventSort.dir}`);
  loadEvents();
}

function setEventColumns(cols) {
  state.eventCols = cols;
  remember("mess-event-cols", cols.join(","));
  renderEvents();
}

const eventKey = (e) => (e.seq ? `seq:${e.seq}` : `${e.pid}@${e.time}`);

function recordRow(e) {
  return `<tr><td colspan="${state.eventCols.length + 1}">${record(e)}</td></tr>`;
}

function toggleRecord(row) {
  const e = state.stream.rows[row.dataset.row], key = eventKey(e);
  const open = !state.eventOpen.has(key);
  if (open) {
    state.eventOpen.add(key);
    row.insertAdjacentHTML("afterend", recordRow(e));
  } else {
    state.eventOpen.delete(key);
    row.nextElementSibling.remove();
  }
  row.querySelector(".twist").setAttribute("aria-expanded", open);
}

function eventMark(e) {
  const s = signingOf(e);
  if (!s.sys && !s.team) return "unsigned";
  return !s.sys && (e.tgt ? e.tgt.uid : e.uid) === 0 ? "root" : "";
}

function eventRow(e, i) {
  const cells = state.eventCols.map((k) => {
    const { cls = "", cell, text } = EVENT_COLS[k];
    if (!text) return `<td class="${cls}">${cell(e)}</td>`;
    const shown = escapeHTML(mask(text(e)));
    return `<td class="${cls}" title="${shown}">${shown}</td>`;
  }).join("");
  const open = state.eventOpen.has(eventKey(e));
  return `<tr class="erow" data-row="${i}" data-mark="${eventMark(e)}">
    <td class="grip"><button type="button" class="twist" aria-expanded="${open}" title="Details"></button></td>
    ${cells}</tr>${open ? recordRow(e) : ""}`;
}

function eventHeader() {
  const { col, dir } = state.eventSort;
  return state.eventCols.map((k) => {
    const { label, cls = "" } = EVENT_COLS[k];
    const sorted = k !== col ? "none" : dir === "asc" ? "ascending" : "descending";
    return `<th draggable="true" data-col="${k}" class="${cls}" aria-sort="${sorted}"
      title="Click to sort, drag to move">${label}<button type="button" class="dismiss"
      data-drop-col="${k}" title="Hide column" aria-label="Hide column">&times;</button></th>`;
  }).join("");
}

function columnTray() {
  const hidden = Object.keys(EVENT_COLS).filter((k) => !state.eventCols.includes(k)).map((k) =>
    `<button type="button" class="chip-col" data-add-col="${k}">+ ${EVENT_COLS[k].label}</button>`).join("");
  const reset = state.eventCols.join() === EVENT_COL_DEFAULT.join() ? ""
    : `<button type="button" class="link" data-reset-cols>Reset columns</button>`;
  return `<p class="note coltray">${hidden}${reset}</p>`;
}

function eventChart(p, host) {
  if (!p.peak) return "";
  const W = chartWidth(host), H = 54, plot = 38, x0 = 2, cw = W - 4;
  const bw = cw / p.buckets;
  const bars = p.counts.map((count, i) => {
    if (!count) return "";
    const h = Math.max(1.5, (count / p.peak) * plot);
    return `<rect x="${(x0 + i * bw).toFixed(2)}" y="${(plot - h).toFixed(2)}"
      width="${Math.max(1, bw - 0.4).toFixed(2)}" height="${h.toFixed(2)}" class="cell"></rect>`;
  }).join("");

  let picked = "";
  if (state.eventRange) {
    const start = new Date(p.start).getTime(), perMs = cw / (new Date(p.end).getTime() - start);
    const { from, to } = state.eventRange;
    picked = `<rect x="${(x0 + (from - start) * perMs).toFixed(2)}" y="0"
      width="${((to - from) * perMs).toFixed(2)}" height="${plot}" class="picked"></rect>`;
  }

  return `<svg id="eventChart" class="chart strip fit"
    viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin meet"
    >${timeAxis(p.start, p.end, x0, cw, plot, H - 4)}${bars}${picked}${hitColumns(p.buckets, x0, cw, plot)}</svg>`;
}

function renderEvents() {
  const host = document.getElementById("eventRows");
  const p = state.stream;
  if (!host) return;
  if (!p) {
    host.innerHTML = `<p class="empty">${partNote("events")}</p>`;
    return;
  }

  const matches = state.eventRange
    ? `${num(p.ranged)} of ${plural(p.total, "event")} in <b>${spanText(state.eventRange)}</b>`
    : plural(p.total, "event");
  const shown = p.rows.length < p.ranged ? `, ${num(p.rows.length)} shown` : "";
  const clear = state.eventRange ? ` <button type="button" class="link" data-clear-range>Clear</button>` : "";
  const widen = !p.total && state.since
    ? ` <button type="button" class="link" data-widen>Search all events</button>` : "";
  const table = `<div class="scroller"><table>
      <thead><tr><th></th>${eventHeader()}</tr></thead>
      <tbody>${p.rows.map(eventRow).join("")}</tbody></table></div>`;

  host.innerHTML = `${eventChart(p, host)}
    <p class="note tlhover" id="eventNote">${matches}${shown}${clear}${widen}
      ${state.failed.events ? partNote("events") : ""}</p>
    ${p.rows.length ? columnTray() + table : ""}
    ${shown ? `<button type="button" data-more>Show more</button>` : ""}`;

  const chart = document.getElementById("eventChart");
  if (!chart) return;
  wireColumns(chart, {
    start: p.start, end: p.end, buckets: p.buckets, counts: p.counts,
    note: document.getElementById("eventNote"), onPick: pickInterval,
  });
}

function clickEvents(ev) {
  const on = (hook) => ev.target.closest(hook);
  const drop = on("[data-drop-col]"), add = on("[data-add-col]"), head = on("th[data-col]"), hide = on("[data-hide]");
  if (hide) excludeEvents(hide.dataset.hide);
  else if (on(".twist, td.when")) toggleRecord(on("tr"));
  else if (drop) {
    const left = state.eventCols.filter((k) => k !== drop.dataset.dropCol);
    if (left.length) setEventColumns(left);
  } else if (head) sortEvents(head.dataset.col);
  else if (add) setEventColumns([...state.eventCols, add.dataset.addCol]);
  else if (on("[data-reset-cols]")) setEventColumns(EVENT_COL_DEFAULT);
  else if (on("[data-clear-range]")) pickInterval(state.eventRange);
  else if (on("[data-widen]")) applyWindow("");
  else if (on("[data-more]")) loadEvents(state.stream.rows.length);
}

function dragColumns(host) {
  let held = null;
  const headOf = (ev) => ev.target.closest("th[data-col]");
  const mark = (over) => {
    for (const th of host.querySelectorAll("th[data-col]")) th.classList.toggle("over", th === over);
  };
  host.addEventListener("dragstart", (ev) => {
    const th = headOf(ev);
    held = th && th.dataset.col;
  });
  host.addEventListener("dragover", (ev) => {
    const th = headOf(ev);
    if (!held || !th) return;
    ev.preventDefault();
    mark(th);
  });
  host.addEventListener("dragend", () => {
    held = null;
    mark(null);
  });
  host.addEventListener("drop", (ev) => {
    const th = headOf(ev);
    if (!held || !th) return;
    ev.preventDefault();
    const cols = [...state.eventCols];
    const from = cols.indexOf(held), to = cols.indexOf(th.dataset.col);
    cols.splice(to, 0, ...cols.splice(from, 1));
    held = null;
    setEventColumns(cols);
  });
}

const SEARCH_HELP = [
  ["caller: started:", "name or path"],
  ["uid: pid: rpid: sid:", "number; pid: also finds children, rpid: the responsible process"],
  ["seq:", "number, or a range like 900-910"],
  ["sign: team: cdhash:", "signing id, team id, start of the code hash"],
  ["signed:", "apple, third or unsigned"],
  ["from: to:", "time, like 2026-09-15T10:00:00Z"],
];

const eventsView = {
  label: "Events",
  render() {
    return `
    <div class="finder">
      <input type="search" id="eventFind" spellcheck="false" aria-label="Search events"
        placeholder="uid:0 caller:sudo" value="${escapeHTML(state.eventQuery)}">
      <button type="button" class="toggle" id="eventTags" aria-pressed="${state.eventTags}">tags</button>
      <details class="help"><summary>Search help</summary>
        <p>Plain words match paths, arguments, environment and signing. Quote a value with spaces.
          A minus in front excludes: <code>-caller:git</code></p>
        <dl>${SEARCH_HELP.map(([k, v]) => `<dt><code>${k}</code></dt><dd>${v}</dd>`).join("")}</dl>
      </details>
    </div>
    <div id="eventRows"></div>`;
  },
  mount() {
    const find = document.getElementById("eventFind");
    find.addEventListener("input", () => searchEvents(find.value));
    const tags = document.getElementById("eventTags");
    tags.addEventListener("click", () => {
      state.eventTags = !state.eventTags;
      remember("mess-event-tags", state.eventTags);
      tags.setAttribute("aria-pressed", state.eventTags);
      renderEvents();
    });
    const host = document.getElementById("eventRows");
    host.addEventListener("click", clickEvents);
    dragColumns(host);
    renderEvents();
    if (!state.stream) loadEvents();
  },
};
