"use strict";

const state = {
  capture: null, report: null, overview: null,
  nodes: [], users: [], origins: {}, window: null,
  labels: { roles: {}, categories: {}, vocabulary: [], system: [], bits: null, bundles: {}, notes: {} },
  since: "", view: "overview", home: "overview", folded: new Set(), grouping: true,
};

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
