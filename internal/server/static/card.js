"use strict";

function facts(pairs) {
  const rows = pairs.filter(([, v]) => v).map(([k, v]) =>
    `<dt>${k}</dt><dd>${v}</dd>`).join("");
  return rows ? `<dl>${rows}</dl>` : "";
}

const partNote = (part) => (state.failed[part]
  ? `<span class="warn">Read failed: ${escapeHTML(state.failed[part])}</span>` : "Loading");

function eventsLink(query, label) {
  return `<button type="button" class="link" data-events="${escapeHTML(query)}">${escapeHTML(String(label))}</button>`;
}

const uidLink = (uid) => eventsLink(`uid:${uid}`, who(uid));
