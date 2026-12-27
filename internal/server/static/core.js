"use strict";

const state = {
  capture: null, report: null, overview: null,
  nodes: [], users: [], origins: {}, window: null,
  labels: { roles: {}, categories: {}, vocabulary: [], system: [], bits: null, bundles: {}, notes: {} },
  since: "", view: "overview", home: "overview", folded: new Set(), grouping: true,
  autoReload: 0, theme: "solarized", mode: "system", utc: false, timeFormat: "",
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

function escapeHTML(s) {
  return String(s).replace(/[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

const num = (n) => (state.grouping === false
  ? String(Number(n))
  : Number(n).toLocaleString());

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
