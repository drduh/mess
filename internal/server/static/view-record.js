"use strict";

const NO_LOGIN = 2 ** 32 - 1;

function signingText(b) {
  const id = b.sign ? eventsLink(searchTerm("sign", b.sign), b.sign) : "no signing id";
  const team = b.team ? `team ${eventsLink(`team:${b.team}`, b.team)}` : b.sys ? "Apple" : "no team";
  return [id, team, ...signingStates(b)].join(" &middot; ");
}

function fileText(t) {
  if (!t.cdhash && !t.size) return "";
  const { mode, fileFlags } = state.labels.bits;
  const special = bitNames(t.mode, mode).join(", ");
  return [
    t.cdhash && `cdhash ${eventsLink(`cdhash:${t.cdhash}`, t.cdhash)}`,
    t.size && bytesText(t.size),
    `owned by ${uidLink(t.owner || 0)}`,
    t.mode && `mode ${octalMode(t.mode)}${special ? ` (${special})` : ""}`,
    t.flags && `flags ${bitNames(t.flags, fileFlags).join(", ")}`,
    t.mtime && `modified ${stamp(t.mtime)}`,
    t.birth && `created ${stamp(t.birth)}`,
  ].filter(Boolean).join("<br>");
}

function record(e) {
  const t = e.tgt;
  const text = (s) => escapeHTML(mask(s));
  const pid = (n) => eventsLink(`pid:${n}`, n);
  return `<div class="record">${facts([
    ["pid", pid(e.pid)],
    ["ppid", pid(e.ppid) + (e.oppid ? ` (originally ${pid(e.oppid)})` : "")],
    ["responsible", e.rpid && eventsLink(`rpid:${e.rpid}`, e.rpid)],
    ["session", e.sid && eventsLink(`sid:${e.sid}`, e.sid)],
    ["uid", uidLink(e.uid)],
    ["login uid", e.auid !== undefined && (e.auid === NO_LOGIN ? "none" : uidLink(e.auid))],
    ["caller", text(e.path)],
    ["caller signing", signingText(e)],
    ["started", t && text(t.path)],
    ["started signing", t && signingText(t)],
    ["started as", t && t.uid !== e.uid && uidLink(t.uid)],
    ["file", t && fileText(t)],
    ["script", e.script && text(e.script)],
    ["arguments", e.cmd && text(e.cmd.join(" "))],
    ["working dir", e.cwd && text(e.cwd)],
    ["terminal", e.tty && escapeHTML(e.tty)],
    ["arch", e.cpu && escapeHTML(archName(e.cpu))],
    ["environment", e.env && e.env.map(text).join("<br>")],
    ["sequence", e.seq && eventsLink(`seq:${e.seq}`, e.seq)],
  ])}</div>`;
}
