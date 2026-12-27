"use strict";

function columnSpan(start, end, buckets, i) {
  const from = new Date(start).getTime();
  const width = (new Date(end).getTime() - from) / buckets;
  return { from: new Date(from + i * width), to: new Date(from + (i + 1) * width) };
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

function wireColumns(svg, { start, end, buckets, counts, note, detail }) {
  const caption = note.innerHTML;
  svg.addEventListener("mousemove", (ev) => {
    const hit = ev.target.closest(".hit");
    if (!hit) return;
    const i = Number(hit.dataset.col);
    const more = detail(i);
    note.innerHTML = `<b>${spanText(columnSpan(start, end, buckets, i))}</b>
      &middot; ${plural(counts[i], "event")}${more ? " &middot; " + more : ""}`;
  });
  svg.addEventListener("mouseleave", () => { note.innerHTML = caption; });
}

function chartWidth(host) {
  return Math.max(760, Math.min(2400, host.clientWidth || 1000));
}
