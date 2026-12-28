"use strict";

const spanMs = (start, end) => new Date(end) - new Date(start) || 1000;

function columnSpan(start, end, buckets, i) {
  const from = new Date(start).getTime(), width = spanMs(start, end) / buckets;
  const includeEnd = i === buckets - 1 ? 1 : 0;
  return { from: new Date(from + i * width), to: new Date(from + (i + 1) * width + includeEnd) };
}

function spanText(span) {
  const a = stampAxis(span.from), b = stampAxis(span.to);
  const cut = b.lastIndexOf(" ");
  return a.slice(0, a.lastIndexOf(" ")) === b.slice(0, cut)
    ? `${a} to ${b.slice(cut + 1)}` : `${a} to ${b}`;
}

function hitColumns(buckets, x0, cw, height) {
  const bw = cw / buckets;
  let out = "";
  for (let i = 0; i < buckets; i++) {
    out += `<rect class="hit" data-col="${i}" x="${(x0 + i * bw).toFixed(2)}" y="0"
      width="${bw.toFixed(2)}" height="${height}"></rect>`;
  }
  return out;
}

function spark(counts) {
  const peak = Math.max(...counts);
  const bars = counts.map((n, i) => {
    const h = Math.max(0.12, n / peak);
    return n ? `<rect x="${i}" y="${(1 - h).toFixed(2)}" width="0.8" height="${h.toFixed(2)}"></rect>` : "";
  }).join("");
  return `<svg class="spark" viewBox="0 0 ${counts.length} 1" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>`;
}

function timeAxis(start, end, x0, cw, plot, y) {
  const from = new Date(start).getTime(), span = new Date(end).getTime() - from;
  let axis = "";
  for (let i = 0; i <= 4; i++) {
    const x = x0 + (cw / 4) * i;
    axis += `<line x1="${x}" y1="0" x2="${x}" y2="${plot}" class="grid"></line>
      <text x="${x}" y="${y}" class="axis"
      text-anchor="${i === 0 ? "start" : i === 4 ? "end" : "middle"}">${stampAxis(new Date(from + (span / 4) * i))}</text>`;
  }
  return axis;
}

function wireColumns(svg, { start, end, buckets, counts, note, detail, onPick }) {
  const caption = note.innerHTML;
  svg.addEventListener("mousemove", (ev) => {
    const hit = ev.target.closest(".hit");
    if (!hit) return;
    const i = Number(hit.dataset.col);
    const more = detail ? detail(i) : "";
    note.innerHTML = `<b>${spanText(columnSpan(start, end, buckets, i))}</b>
      &middot; ${plural(counts[i], "event")}${more ? " &middot; " + more : ""}`;
  });
  svg.addEventListener("mouseleave", () => { note.innerHTML = caption; });
  svg.addEventListener("click", (ev) => {
    const hit = ev.target.closest(".hit");
    if (hit) onPick(columnSpan(start, end, buckets, Number(hit.dataset.col)));
  });
}

function chartWidth(host) {
  return Math.max(760, Math.min(2400, host.clientWidth || 1000));
}
