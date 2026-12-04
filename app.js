"use strict";

const $ = (s) => document.querySelector(s);
const nf = new Intl.NumberFormat("en");
const fmt = (n) => (n == null ? "—" : nf.format(n));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const asDate = (iso) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
const day = (iso) => asDate(iso).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });
const fullDay = (iso) => asDate(iso).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function ago(iso) {
  const s = (Date.now() - asDate(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

// Every date from the first to the last key, missing days as zero.
function fillDays(rows) {
  if (!rows.length) return [];
  const by = new Map(rows.map((r) => [r.date, r]));
  const out = [];
  for (let d = asDate(rows[0].date); d <= asDate(rows[rows.length - 1].date); d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    out.push(by.get(key) || { date: key, count: 0, uniques: 0 });
  }
  return out;
}

function niceTicks(max) {
  const raw = Math.max(max, 1) / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  const top = Math.ceil(max / step) * step || step;
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return ticks;
}

// ── tooltip ──
const tip = $("#tip");
function showTip(html, ev) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = ev.clientX + 14;
  let y = ev.clientY + 14;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - 14;
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${Math.max(8, y)}px`;
}
const hideTip = () => { tip.hidden = true; };

// ── charts ──
const redraws = [];

function empty(el, text) {
  el.innerHTML = `<div class="empty">${esc(text)}</div>`;
}

// spec: { labels, series: [{ name, values, color, type: "bar" | "line" }], xLabel(i), tip(i) }
function chart(el, spec) {
  const draw = () => {
    const n = spec.labels.length;
    if (!n) return empty(el, spec.empty || "No data yet.");
    const legend = spec.series.length > 1;
    const W = el.clientWidth;
    const H = el.clientHeight - (legend ? 24 : 0);
    const pad = { l: 38, r: 8, t: 10, b: 24 };
    const iw = Math.max(10, W - pad.l - pad.r);
    const ih = Math.max(10, H - pad.t - pad.b);
    const max = Math.max(...spec.series.flatMap((s) => s.values.filter((v) => v != null)), 1);
    const ticks = niceTicks(max);
    const top = ticks[ticks.length - 1];
    const y = (v) => pad.t + ih - (v / top) * ih;
    const step = iw / n;
    const cx = (i) => pad.l + step * i + step / 2;
    const color = (s) => css(s.color);

    let svg = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(spec.aria || "")}">`;
    for (const t of ticks) {
      svg += `<line class="gridline" x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}"/>`;
      svg += `<text x="${pad.l - 6}" y="${y(t) + 3.5}" text-anchor="end">${fmt(t)}</text>`;
    }
    svg += `<rect class="hover" id="hv" x="0" y="${pad.t}" width="${step}" height="${ih}" opacity="0"/>`;

    const bars = spec.series.filter((s) => s.type === "bar");
    const bw = Math.max(1, Math.min(26, (step * 0.72) / Math.max(bars.length, 1)));
    bars.forEach((s, k) => {
      const off = (k - (bars.length - 1) / 2) * bw;
      s.values.forEach((v, i) => {
        if (!v) return;
        const h = Math.max(1, (v / top) * ih);
        svg += `<rect x="${cx(i) + off - bw / 2}" y="${pad.t + ih - h}" width="${bw}" height="${h}" rx="${Math.min(3, bw / 3)}" fill="${color(s)}"/>`;
      });
    });
    for (const s of spec.series.filter((s) => s.type === "line")) {
      const pts = s.values.map((v, i) => (v == null ? null : `${cx(i)},${y(v)}`));
      const d = pts.reduce((acc, p, i) => (p ? `${acc}${acc && pts[i - 1] ? "L" : "M"}${p}` : acc), "");
      svg += `<path d="${d}" fill="none" stroke="${color(s)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (n <= 40) pts.forEach((p) => { if (p) { const [px, py] = p.split(","); svg += `<circle cx="${px}" cy="${py}" r="2.5" fill="${color(s)}"/>`; } });
    }

    const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 58))));
    for (let i = 0; i < n; i += every) {
      svg += `<text x="${cx(i)}" y="${H - 6}" text-anchor="middle">${esc(spec.xLabel(i))}</text>`;
    }
    svg += `<rect id="hit" x="${pad.l}" y="0" width="${iw}" height="${H}" fill="transparent"/></svg>`;

    const leg = legend
      ? `<div class="legend">${spec.series.map((s) => `<span><i style="background:${color(s)}"></i>${esc(s.name)}</span>`).join("")}</div>`
      : "";
    el.innerHTML = svg + leg;

    const hv = el.querySelector("#hv");
    const hit = el.querySelector("#hit");
    const at = (ev) => {
      const box = hit.getBoundingClientRect();
      return Math.min(n - 1, Math.max(0, Math.floor(((ev.clientX - box.left) / box.width) * n)));
    };
    hit.addEventListener("pointermove", (ev) => {
      const i = at(ev);
      hv.setAttribute("x", pad.l + step * i);
      hv.setAttribute("opacity", "1");
      const rows = spec.series.map((s) => `<div class="k"><span><i style="background:${color(s)}"></i>${esc(s.name)}</span><span>${fmt(s.values[i])}</span></div>`).join("");
      showTip(spec.tip ? spec.tip(i, rows) : `<b>${esc(spec.labels[i])}</b>${rows}`, ev);
    });
    hit.addEventListener("pointerleave", () => { hv.setAttribute("opacity", "0"); hideTip(); });
  };
  redraws.push(draw);
  new ResizeObserver(draw).observe(el);
}

// ── sections ──
function tiles(latest, history, releases) {
  const d = latest.downloads;
  const since = d.last_7d != null ? `<b>+${fmt(d.last_7d)}</b> in the last 7 days`
    : d.last_1d != null ? `<b>+${fmt(d.last_1d)}</b> in the last day`
    : `daily counts start ${day(new Date(asDate(latest.collecting_since).getTime() + 864e5).toISOString())}`;
  const tap = latest.homebrew_tap.clones_14d;
  const rel = latest.latest_release;
  const first = releases.releases[releases.releases.length - 1];
  const items = [
    ["Downloads, all time", fmt(d.total), since],
    ["Homebrew tap, 14 days", fmt(tap && tap.uniques), tap ? `unique cloners · ${fmt(tap.count)} clones` : "needs TRAFFIC_TOKEN"],
    ["Latest release", rel ? esc(rel.tag) : "—", rel ? `${fmt(rel.downloads)} downloads · ${day(rel.published_at)}` : ""],
    ["Releases", fmt(latest.releases), first ? `since ${fullDay(first.published_at)}` : ""],
    ["Stars", fmt(latest.repo_stats.stars), `${fmt(latest.repo_stats.forks)} fork${latest.repo_stats.forks === 1 ? "" : "s"}`],
  ];
  $("#tiles").innerHTML = items.map(([label, value, sub]) =>
    `<div class="tile"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`).join("");
}

function releaseChart(releases) {
  const rows = releases.releases.slice().reverse();
  const names = releases.platforms;
  chart($("#chart-releases"), {
    aria: "Downloads per release",
    labels: rows.map((r) => r.tag),
    series: [{ name: "Downloads", values: rows.map((r) => r.downloads), color: "--accent", type: "bar" }],
    xLabel: (i) => rows[i].tag,
    tip: (i) => {
      const r = rows[i];
      const parts = Object.entries(r.by_platform).filter(([, v]) => v).sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<div class="k"><span>${esc(names[k] || k)}</span><span>${fmt(v)}</span></div>`).join("");
      return `<b>${esc(r.tag)}</b> · ${fullDay(r.published_at)}<div class="k"><span>Downloads</span><span><b>${fmt(r.downloads)}</b></span></div>${parts}`;
    },
  });
}

function dailyChart(latest, history) {
  const rows = history.daily_downloads;
  $("#daily-hint").textContent = `From one snapshot a day, since ${fullDay(latest.collecting_since)}.`;
  chart($("#chart-daily"), {
    aria: "Downloads per day",
    empty: `Daily counts start after the second daily snapshot. Collecting since ${fullDay(latest.collecting_since)}.`,
    labels: rows.map((r) => r.date),
    series: [{ name: "Downloads", values: rows.map((r) => r.downloads), color: "--accent", type: "bar" }],
    xLabel: (i) => day(rows[i].date),
    tip: (i, body) => `<b>${fullDay(rows[i].date)}</b>${rows[i].days > 1 ? ` <span>(${rows[i].days} days)</span>` : ""}${body}`,
  });
}

function platforms(latest) {
  const d = latest.downloads;
  const rows = d.by_platform.slice().sort((a, b) => b.count - a.count);
  const max = Math.max(...rows.map((r) => r.count), 1);
  $("#platforms").innerHTML = rows.map((r) => {
    const pct = d.total ? Math.round((r.count / d.total) * 100) : 0;
    return `<div class="hbar"><div class="row"><span>${esc(r.label)}</span><span>${fmt(r.count)} · ${pct}%</span></div>` +
      `<div class="track"><div class="fill" style="width:${(r.count / max) * 100}%"></div></div></div>`;
  }).join("") + `<p class="hint">Not counted above: ${fmt(d.pkgbuild)} PKGBUILD and ${fmt(d.checksums)} checksum-file downloads.</p>`;
}

function trafficChart(el, sets, aria) {
  const filled = sets.map((s) => fillDays(s.rows));
  const dates = [...new Set(filled.flatMap((r) => r.map((x) => x.date)))].sort();
  const pick = (rows, key) => { const m = new Map(rows.map((r) => [r.date, r[key]])); return dates.map((d) => (m.has(d) ? m.get(d) : null)); };
  chart(el, {
    aria,
    empty: "No traffic yet. The daily job needs TRAFFIC_TOKEN to read it.",
    labels: dates,
    series: sets.map((s, k) => ({ name: s.name, values: pick(filled[k], s.key), color: s.color, type: s.type })),
    xLabel: (i) => day(dates[i]),
    tip: (i, body) => `<b>${fullDay(dates[i])}</b>${body}`,
  });
}

function api() {
  const base = new URL("api/", location.href).href;
  const list = [
    ["latest.json", "Current totals: downloads (all time, last 1, 7 and 30 days), by platform, latest release, stars, 14-day traffic."],
    ["history.json", "One snapshot a day, downloads per day, and per-day clones and views for trix and its Homebrew tap."],
    ["releases.json", "Downloads per release and platform."],
    ["badge.json", "A shields.io endpoint badge for a README."],
    ["index.json", "This list, as JSON."],
  ];
  $("#endpoints").innerHTML = list.map(([name, about]) =>
    `<div class="endpoint"><a href="${esc(base + name)}">${esc(base + name)}</a><button type="button" data-copy="${esc(base + name)}">Copy</button><p>${esc(about)}</p></div>`).join("");
  $("#endpoints").addEventListener("click", async (ev) => {
    const b = ev.target.closest("button[data-copy]");
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied"; } catch { b.textContent = "Copy failed"; }
    setTimeout(() => { b.textContent = "Copy"; }, 1500);
  });
  const badge = `https://img.shields.io/endpoint?url=${encodeURIComponent(base + "badge.json")}`;
  $("#curl").textContent =
    `# total downloads\ncurl -s ${base}latest.json | jq .downloads.total\n\n` +
    `# in JavaScript, from any page\nconst stats = await (await fetch("${base}latest.json")).json();\n\n` +
    `# README badge\n![downloads](${badge})`;
}

async function main() {
  try {
    const get = (n) => fetch(`api/${n}.json`, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`api/${n}.json: HTTP ${r.status}`);
      return r.json();
    });
    const [latest, history, releases] = await Promise.all([get("latest"), get("history"), get("releases")]);
    const note = latest.traffic_note ? ` · ${esc(latest.traffic_note)}` : "";
    $("#meta").innerHTML = `<a href="https://github.com/${esc(latest.repo)}">${esc(latest.repo)}</a> · updated ${ago(latest.generated_at)} · collecting daily since ${fullDay(latest.collecting_since)}${note}`;
    tiles(latest, history, releases);
    releaseChart(releases);
    dailyChart(latest, history);
    platforms(latest);
    const t = history.traffic;
    trafficChart($("#chart-tap"), [
      { name: "Clones", rows: t["homebrew-trix"].clones, key: "count", color: "--accent", type: "bar" },
      { name: "Unique cloners", rows: t["homebrew-trix"].clones, key: "uniques", color: "--second", type: "line" },
    ], "Homebrew tap clones per day");
    trafficChart($("#chart-repo"), [
      { name: "Unique visitors", rows: t.trix.views, key: "uniques", color: "--accent", type: "line" },
      { name: "Unique cloners", rows: t.trix.clones, key: "uniques", color: "--second", type: "line" },
    ], "Repo traffic per day");
  } catch (e) {
    $("#meta").textContent = `Couldn't load the data: ${e.message}`;
  }
  api();
}

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => redraws.forEach((d) => d()));
main();
