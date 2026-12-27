"use strict";

function facts(pairs) {
  const rows = pairs.filter(([, v]) => v).map(([k, v]) =>
    `<dt>${k}</dt><dd>${v}</dd>`).join("");
  return rows ? `<dl>${rows}</dl>` : "";
}

function uidLink(key) {
  const uid = key.replace(/^uid\s+/, "");
  return `<button class="link" data-uid="${escapeHTML(uid)}" title="uid ${escapeHTML(uid)}, ${uidKind(uid)}">${
    escapeHTML(who(uid))}</button>`;
}
