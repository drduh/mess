"use strict";

const state = {
  capture: null, report: null, signals: [], overview: null,
  nodes: [], byName: new Map(), users: [], origins: {}, window: null,
  labels: { roles: {}, categories: {}, vocabulary: [], system: [], bits: null, bundles: {}, notes: {} },
  since: "", view: "overview", home: "overview", folded: new Set(), grouping: true,
  autoReload: 0, theme: "solarized", mode: "system", utc: false, timeFormat: "",
  pulse: null, ovOrder: [], ovShut: [], ovHide: [], mask: "off",
  failed: {}, stream: null, eventQuery: "", eventRange: null, eventOpen: new Set(),
  eventCols: [], eventTags: true, eventSort: { col: "time", dir: "desc" },
  mutes: [], acks: new Set(), sigOff: [], sigOpen: new Map(), hideSystem: true,
};

const root = document.documentElement;

const THEME_FAMILIES = {
  solarized: { label: "Solarized", light: "light", dark: "dark" },
};

const MODES = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["system", "System"],
];

function resolvedMode() {
  if (state.mode !== "system") return state.mode;
  return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme() {
  const family = THEME_FAMILIES[state.theme] ? state.theme : "solarized";
  root.dataset.theme = THEME_FAMILIES[family][resolvedMode()];
  showModeBadge();
}

function setMode(pick) {
  state.mode = MODES.some(([k]) => k === pick) ? pick : "system";
  remember("mess-mode", state.mode);
  applyTheme();
}

const MODE_GLYPHS = {
  light: `<circle cx="8" cy="8" r="3.1"/><path d="M8 1.6v1.6M8 12.8v1.6M14.4 8h-1.6M3.2 8H1.6M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1M12.5 12.5l-1.1-1.1M4.6 4.6 3.5 3.5"/>`,
  dark: `<path d="M13.2 9.6A5.8 5.8 0 0 1 6.4 2.8a5.8 5.8 0 1 0 6.8 6.8Z"/>`,
  system: `<rect x="2" y="3.4" width="12" height="8" rx="1.2"/><path d="M5.6 13.6h4.8"/><path d="M8 3.4v8"/>`,
};

function showModeBadge() {
  const el = document.getElementById("modeBadge");
  if (!el) return;
  const label = `Theme: ${state.mode}`;
  el.dataset.mode = state.mode;
  el.title = state.mode === "system" ? `${label} (${resolvedMode()})` : label;
  el.setAttribute("aria-label", label);
  el.innerHTML = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"
    fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"
    >${MODE_GLYPHS[state.mode] || MODE_GLYPHS.system}</svg>`;
}

function cycleMode() {
  const i = MODES.findIndex(([k]) => k === state.mode);
  setMode(MODES[(i + 1) % MODES.length][0]);
}

matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
  if (state.mode === "system") applyTheme();
});

const SETTINGS = [
  "mess-since", "mess-auto", "mess-mode", "mess-nav", "mess-nav-folded",
  "mess-ov-order", "mess-ov-shut", "mess-ov-hide", "mess-mask",
  "mess-event-cols", "mess-event-sort", "mess-event-tags",
  "mess-mutes", "mess-acks", "mess-signals-off", "mess-hide-system", "mess-tune-",
];

function remember(key, value) {
  if (!SETTINGS.includes(key) && !SETTINGS.some((s) => s.endsWith("-") && key.startsWith(s))) {
    console.warn(`mess: ${key} is missing from SETTINGS`);
  }
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
}

function recall(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function recallList(key) {
  try {
    return JSON.parse(recall(key, "[]"));
  } catch (e) {
    return [];
  }
}

function escapeHTML(s) {
  return String(s).replace(/[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

const num = (n) => (state.grouping === false
  ? String(Number(n))
  : Number(n).toLocaleString());

const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;

function api(path) {
  if (!state.since) return path;
  return path + (path.includes("?") ? "&" : "?") + "since=" + encodeURIComponent(state.since);
}

const MINUTE = 60, HOUR = 3600, DAY = 86400;

const JUST_NOW = 90;

const trimZeroTail = (text) => text.replace(/( 0[hm])+$/, "");

function duration(seconds, form) {
  const s = Math.max(0, Number(seconds) || 0);
  switch (form) {
    case "length":
      return s < MINUTE ? `${Math.round(s)}s` : duration(s, "clock");
    case "short":
      if (s < MINUTE) return `${Math.round(s)}s`;
      if (s < HOUR) return `${Math.floor(s / MINUTE)}m`;
      if (s < DAY) return `${Math.floor(s / HOUR)}h`;
      return `${Math.floor(s / DAY)}d`;
    case "words": {
      const say = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"}`;
      if (s < HOUR) return say(Math.round(s / MINUTE), "minute");
      if (s < DAY) return say(Math.round(s / HOUR), "hour");
      return say(Math.round(s / DAY), "day");
    }
    case "units": {
      if (s >= HOUR) {
        const h = (s / HOUR).toFixed(1);
        return `${h} hour${h === "1.0" ? "" : "s"}`;
      }
      const m = Math.max(1, Math.round(s / MINUTE));
      return `${m} minute${m === 1 ? "" : "s"}`;
    }
    case "precise":
      if (s < 1) return `${Math.round(s * 1000)}ms`;
      if (s < 90) return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;
      if (s < 5400) return `${(s / MINUTE).toFixed(s < 600 ? 1 : 0)}m`;
      return `${(s / HOUR).toFixed(1)}h`;
    default: {
      const d = Math.floor(s / DAY);
      const h = Math.floor((s % DAY) / HOUR);
      const m = Math.floor((s % HOUR) / MINUTE);
      if (d) return trimZeroTail(`${d}d ${h}h ${m}m`);
      if (h) return trimZeroTail(`${h}h ${m}m`);
      return `${m}m`;
    }
  }
}

const spanUp = (seconds) => duration(Math.ceil(seconds / MINUTE) * MINUTE, "clock");

function typedSpan(seconds) {
  let left = Math.max(0, Math.round(seconds || 0));
  const parts = [];
  for (const [u, size] of [["d", 86400], ["h", 3600], ["m", 60], ["s", 1]]) {
    const n = Math.floor(left / size);
    if (n) parts.push(`${n}${u}`);
    left -= n * size;
  }
  return parts.join("") || "0s";
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const DEFAULT_TIME = "%A %b %e %H:%M:%S";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");

const part = (d, unit) => (state.utc ? d[`getUTC${unit}`]() : d[`get${unit}`]());

const USERS = new Map();

const NOT_PEOPLE = new Set(["shared", "guest", "deleted users", ".localized"]);

function shortHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(6, "0").slice(-6);
}

function maskLabel(name) {
  if (NOT_PEOPLE.has(name.toLowerCase())) return name;
  if (!USERS.has(name)) USERS.set(name, "user" + (USERS.size + 1));
  return state.mask === "hashed" ? "user-" + shortHash(name) : USERS.get(name);
}

const NAME_RES = new Map();
function nameRe(name) {
  let re = NAME_RES.get(name);
  if (!re) {
    const quoted = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    re = new RegExp(`(^|[\\s=,:'"])${quoted}(?=$|[\\s,:'"])`, "g");
    NAME_RES.set(name, re);
  }
  return re;
}

function uidKind(uid) {
  const n = Number(uid);
  if (n === 0) return "root";
  return n >= 501 && n < 2 ** 31 ? "person" : "service"; // nobody is uid -2, logged unsigned
}

const who = (uid) => (Number(uid) === 0 ? "root" : String(uid));

function seedUsers(nodes) {
  const names = new Set();
  for (const n of nodes) {
    for (const c of [...(n.callerPaths || []), ...(n.imageArgs || [])]) {
      const m = /\/Users\/([^/\s"']+)/.exec(c.key);
      if (m && !NOT_PEOPLE.has(m[1].toLowerCase())) names.add(m[1]);
    }
  }
  USERS.clear();
  for (const name of [...names].sort()) USERS.set(name, "user" + (USERS.size + 1));
}

function mask(text) {
  if (state.mask === "off") return text;
  let out = text
    .replace(/\/Users\/([^/\s"']+)/g, (_, name) => "/Users/" + maskLabel(name))
    .replace(/(\/private)?\/var\/folders\/[A-Za-z0-9_]{2}\/[A-Za-z0-9_]+/g, "$1/var/folders/<tmp>");
  for (const name of USERS.keys()) {
    if (name.length < 3 || !out.includes(name)) continue;
    out = out.replace(nameRe(name), (_, lead) => lead + maskLabel(name));
  }
  return out;
}

const STRF = {
  Y: (d) => part(d, "FullYear"),
  y: (d) => pad(part(d, "FullYear") % 100),
  m: (d) => pad(part(d, "Month") + 1),
  d: (d) => pad(part(d, "Date")),
  e: (d) => String(part(d, "Date")),
  j: (d) => String(Math.floor((d - new Date(part(d, "FullYear"), 0, 0)) / 86400000)),
  H: (d) => pad(part(d, "Hours")),
  I: (d) => pad(part(d, "Hours") % 12 || 12),
  M: (d) => pad(part(d, "Minutes")),
  S: (d) => pad(part(d, "Seconds")),
  p: (d) => (part(d, "Hours") < 12 ? "AM" : "PM"),
  a: (d) => DAYS[part(d, "Day")].slice(0, 3),
  A: (d) => DAYS[part(d, "Day")],
  b: (d) => MONTHS[part(d, "Month")],
  B: (d) => FULL_MONTHS[part(d, "Month")],
  Z: () => (state.utc ? "UTC" : "local"),
  s: (d) => String(Math.floor(d.getTime() / 1000)),
  F: (d) => `${STRF.Y(d)}-${STRF.m(d)}-${STRF.d(d)}`,
  T: (d) => `${STRF.H(d)}:${STRF.M(d)}:${STRF.S(d)}`,
  "%": () => "%",
};

const FULL_MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

function strftime(d, format) {
  return format.replace(/%(.)/g, (whole, code) =>
    STRF[code] ? String(STRF[code](d)) : whole);
}

const asDate = (at) => (at instanceof Date ? at : new Date(at));

function stamp(at) {
  const d = asDate(at);
  return strftime(d, state.timeFormat || DEFAULT_TIME);
}

const clock = (at) => strftime(asDate(at), "%H:%M:%S");

function stampAxis(at) {
  const d = asDate(at);
  return `${DAYS[part(d, "Day")].slice(0, 3)} ${MONTHS[part(d, "Month")]} ${part(d, "Date")} ` +
    `${pad(part(d, "Hours"))}:${pad(part(d, "Minutes"))}`;
}

function commandName(s) {
  const base = s.slice(s.lastIndexOf("/") + 1);
  return base.startsWith("-") ? base.slice(1) : base;
}

function short(s, n = 62) {
  s = mask(s);
  return s.length <= n ? s : "..." + s.slice(3 - n);
}

const searchTerm = (field, value) => `${field}:${/\s/.test(value) ? `"${value}"` : value}`;

const startedPath = (e) => (e.tgt ? e.tgt.path : (e.cmd || [])[0] || e.path);

const signingOf = (e) => e.tgt || e;

const binaryNamed = (name) => state.byName.get(name) || {};

const catTag = (cat) => (cat ? ` <span class="cat">${escapeHTML(cat)}</span>` : "");

const roleTag = (role) => (role ? ` <span class="role" data-role="${role}">${role}</span>` : "");

const archName = (cpu) => state.labels.bits.arch[cpu] || `cpu ${cpu}`;

const bitNames = (value, table) => table.filter((b) => value & b.bit).map((b) => b.name);

const SIGNING_LABELS = {
  adhoc: "ad-hoc", hardened: "hardened runtime", libraryValid: "library validation",
  debuggable: "debuggable", linkerSigned: "linker-signed", platform: "platform",
};

function signingStates({ cs, sys }) {
  return Object.entries(state.labels.bits.signing)
    .filter(([k, bit]) => cs & bit && !(sys && k === "platform"))
    .map(([k]) => SIGNING_LABELS[k] || k);
}

function bytesText(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

const octalMode = (mode) => (mode & 0o7777).toString(8).padStart(4, "0");

const bundleName = (id) => (id ? id.split(".").pop() : "");

function since(when, ref) {
  const then = new Date(when).getTime();
  if (!Number.isFinite(then)) return null;
  return Math.max(0, (ref - then) / 1000);
}

function agoWords(when, ref = Date.now()) {
  const s = since(when, ref);
  if (s === null) return "";
  return s < JUST_NOW ? "just now" : `${duration(s, "words")} ago`;
}

function agoShort(when) {
  const s = since(when, Date.now());
  if (s === null) return "";
  return s < JUST_NOW ? "just now" : `${duration(s, "short")} ago`;
}

const MASK_LEVELS = ["off", "numbered", "hashed"];

const MASK_GLYPHS = [
  `<circle cx="8" cy="5.4" r="2.6"/><path d="M2.9 13.6c0-2.6 2.3-4.2 5.1-4.2s5.1 1.6 5.1 4.2"/>`,
  `<circle cx="8" cy="5.4" r="2.6"/><path d="M2.9 13.6c0-2.6 2.3-4.2 5.1-4.2s5.1 1.6 5.1 4.2"/><path d="M5.4 5.4h5.2"/>`,
  `<circle cx="8" cy="5.4" r="2.6"/><path d="M2.9 13.6c0-2.6 2.3-4.2 5.1-4.2s5.1 1.6 5.1 4.2"/><path d="M5.6 3.4l4.8 4"/><path d="M10.4 3.4l-4.8 4"/>`,
];

function showMaskBadge() {
  const note = document.getElementById("maskNote");
  const level = MASK_LEVELS.indexOf(state.mask);
  const label = `Name mask: ${state.mask}`;
  note.dataset.level = level;
  note.title = label;
  note.setAttribute("aria-label", label);
  note.innerHTML = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"
    fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"
    >${MASK_GLYPHS[level]}</svg>`;
}

function cycleMask() {
  const i = MASK_LEVELS.indexOf(state.mask);
  state.mask = MASK_LEVELS[(i + 1) % MASK_LEVELS.length];
  remember("mess-mask", state.mask);
  showMaskBadge();
  reshow();
}
