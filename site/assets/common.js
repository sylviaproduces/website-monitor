// Shared helpers. All crawled content (titles, URLs, error text) is untrusted: it only ever
// reaches the DOM through textContent / setAttribute via h(), never innerHTML.
import { noTrack } from './notrack.js';

export function h(tag, attrs = {}, ...kids) {
  const svg = ['svg', 'path', 'circle', 'line', 'text', 'g', 'rect', 'polyline'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'href') el.setAttribute('href', safeHref(v));
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
export function safeHref(v) {
  const s = String(v);
  if (/^(https?:|\.\/|\/|#|[\w-]+\.html)/i.test(s) && !/^javascript:/i.test(s)) return s;
  return '#';
}
export const ext = (url, text) => h('a', { href: noTrack(url), target: '_blank', rel: 'noopener noreferrer' }, text ?? url);

export async function loadJSON(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

// Lighthouse bands: 90–100 good, 50–89 needs work, 0–49 poor.
export function scoreStatus(s) {
  if (s == null) return { cls: 'neutral', label: 'No data', color: 'var(--axis)' };
  if (s >= 90) return { cls: 'good', label: 'Good', color: 'var(--good)' };
  if (s >= 50) return { cls: 'warning', label: 'Needs work', color: 'var(--warning)' };
  return { cls: 'critical', label: 'Poor', color: 'var(--critical)' };
}
export const statusTag = (cls, label) => h('span', { class: `status ${cls}` }, label);

// Core Web Vitals thresholds (good / poor), per web.dev.
export const VITALS = {
  lcp: { name: 'Largest Contentful Paint', short: 'LCP', good: 2500, poor: 4000, fmt: (v) => `${(v / 1000).toFixed(1)} s` },
  cls: { name: 'Cumulative Layout Shift', short: 'CLS', good: 0.1, poor: 0.25, fmt: (v) => v.toFixed(3) },
  tbt: { name: 'Total Blocking Time', short: 'TBT', good: 200, poor: 600, fmt: (v) => `${Math.round(v)} ms` },
  fcp: { name: 'First Contentful Paint', short: 'FCP', good: 1800, poor: 3000, fmt: (v) => `${(v / 1000).toFixed(1)} s` },
  ttfb: { name: 'Server response (TTFB)', short: 'TTFB', good: 800, poor: 1800, fmt: (v) => `${Math.round(v)} ms` },
  bytes: { name: 'Page weight', short: 'Weight', good: 1600 * 1024, poor: 4000 * 1024, fmt: fmtBytes }
};
export function vitalStatus(key, v) {
  const t = VITALS[key];
  if (v == null) return { cls: 'neutral', label: 'No data' };
  if (v <= t.good) return { cls: 'good', label: 'Good' };
  if (v <= t.poor) return { cls: 'warning', label: 'Needs work' };
  return { cls: 'critical', label: 'Poor' };
}
export function fmtBytes(b) {
  if (b == null) return '–';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}
export function fmtDate(iso, withTime = true) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, withTime ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' });
}
export function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}

export function ring(score, label, size = 64) {
  const st = scoreStatus(score);
  const r = size / 2 - 5, c = 2 * Math.PI * r;
  const pct = score == null ? 0 : score / 100;
  return h('div', { class: 'score', title: `${label}: ${score ?? 'n/a'} — ${st.label}` },
    h('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': `${label} ${score ?? 'no data'} out of 100, ${st.label}` },
      h('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': 5, class: 'ring-track' }),
      h('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: st.color, 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-dasharray': `${c * pct} ${c}`, transform: `rotate(-90 ${size / 2} ${size / 2})` }),
      h('text', { x: '50%', y: '50%', 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'ring-text' }, score ?? '–')
    ),
    h('span', { class: 'lbl' }, label)
  );
}

export const CATS = [['performance', 'Performance'], ['accessibility', 'Accessibility'], ['best-practices', 'Best practices'], ['seo', 'SEO']];

/** Small trend line for site cards. */
export function sparkline(values, { width = 120, height = 32 } = {}) {
  const v = values.filter((x) => x != null);
  if (v.length < 2) return h('span', { class: 'tiny muted' }, 'Trend appears after 2 runs');
  const pts = values.map((y, i) => (y == null ? null : [(i / (values.length - 1)) * width, height - 3 - (y / 100) * (height - 6)])).filter(Boolean);
  const last = pts[pts.length - 1];
  return h('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' },
    h('polyline', { points: pts.map((p) => p.join(',')).join(' '), fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
    h('circle', { cx: last[0], cy: last[1], r: 3, fill: 'var(--series-1)' })
  );
}

/**
 * Line chart with crosshair tooltip. series: [{name, color, values:[...]}], dates: [...]
 * opts: {yMin, yMax, fmt, height}
 */
export function lineChart(container, { dates, series, yMin = 0, yMax, fmt = (v) => v, height = 220, label = 'Trend' }) {
  container.replaceChildren();
  container.classList.add('chart');
  if (dates.length < 2) {
    container.append(h('div', { class: 'empty small' }, dates.length ? 'One data point so far — the trend line appears after the next scheduled run.' : 'No history yet.'));
    return;
  }
  const W = Math.max(320, container.clientWidth || 640), H = height;
  const m = { t: 10, r: 12, b: 26, l: 40 };
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const dataMax = Math.max(...all, 1);
  const step = yMax ? (yMax - yMin) / 4 : niceStep((dataMax - yMin) / 4);
  const top = yMax ?? yMin + Math.max(1, Math.ceil((dataMax - yMin) / step)) * step;
  const nTicks = Math.round((top - yMin) / step);
  const x = (i) => m.l + (i / (dates.length - 1)) * (W - m.l - m.r);
  const y = (v) => m.t + (1 - (v - yMin) / (top - yMin || 1)) * (H - m.t - m.b);
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${label} chart, ${dates[0]} to ${dates[dates.length - 1]}` });

  for (let k = 0; k <= nTicks; k++) {
    const v = yMin + step * k;
    svg.append(h('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: k === 0 ? 'axis' : 'gridline' }));
    svg.append(h('text', { x: m.l - 8, y: y(v), 'text-anchor': 'end', 'dominant-baseline': 'central', class: 'tick' }, fmt(v)));
  }
  const ticks = Math.min(6, dates.length);
  for (let k = 0; k < ticks; k++) {
    const i = Math.round((k / (ticks - 1)) * (dates.length - 1));
    svg.append(h('text', { x: x(i), y: H - 6, 'text-anchor': k === 0 ? 'start' : k === ticks - 1 ? 'end' : 'middle', class: 'tick' }, fmtDate(dates[i] + 'T12:00:00', false)));
  }
  for (const s of series) {
    let d = '', pen = false;
    s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
    svg.append(h('path', { d, class: 'series', stroke: s.color }));
    s.values.forEach((v, i) => { // isolated points (gaps on both sides) would otherwise be invisible
      if (v != null && s.values[i - 1] == null && s.values[i + 1] == null) svg.append(h('circle', { cx: x(i), cy: y(v), r: 3, fill: s.color }));
    });
  }
  const cross = h('line', { y1: m.t, y2: H - m.b, class: 'crosshair', visibility: 'hidden' });
  const dots = series.map((s) => h('circle', { r: 4.5, fill: s.color, class: 'dot', visibility: 'hidden' }));
  svg.append(cross, ...dots);
  const hit = h('rect', { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: 'transparent', tabindex: 0 });
  svg.append(hit);
  const tip = h('div', { class: 'tooltip', hidden: true });
  container.append(svg, tip);

  let idx = dates.length - 1;
  const show = (i) => {
    idx = Math.max(0, Math.min(dates.length - 1, i));
    const px = x(idx);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    series.forEach((s, k) => {
      const v = s.values[idx];
      dots[k].setAttribute('visibility', v == null ? 'hidden' : 'visible');
      if (v != null) { dots[k].setAttribute('cx', px); dots[k].setAttribute('cy', y(v)); }
    });
    tip.replaceChildren(
      h('div', { class: 'd' }, fmtDate(dates[idx] + 'T12:00:00', false)),
      ...series.map((s) => h('div', { class: 'r' }, h('span', { class: 'key', style: `background:${s.color}` }), h('b', {}, s.values[idx] == null ? '–' : fmt(s.values[idx])), h('span', { class: 'muted' }, s.name)))
    );
    tip.hidden = false;
    const scale = container.clientWidth / W;
    const left = px * scale;
    tip.style.top = '4px';
    tip.style.left = left > container.clientWidth / 2 ? `${left - tip.offsetWidth - 12}px` : `${left + 12}px`;
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); };
  svg.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    show(Math.round(((px - m.l) / (W - m.l - m.r)) * (dates.length - 1)));
  });
  svg.addEventListener('pointerleave', hide);
  hit.addEventListener('focus', () => show(idx));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(idx - 1); if (e.key === 'ArrowRight') show(idx + 1); });
}
function niceStep(raw) {
  if (raw <= 1) return 1; // counts and scores: whole-number ticks
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((f) => f * p).find((n) => n >= raw);
}

export function legend(series) {
  return h('div', { class: 'legend' }, series.map((s) => h('span', {}, h('span', { class: 'key', style: `background:${s.color}` }), s.name)));
}

export const LOGO = () => h('svg', { width: 26, height: 26, viewBox: '0 0 24 24', 'aria-hidden': 'true' },
  h('circle', { cx: 12, cy: 12, r: 10, fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2 }),
  h('path', { d: 'M7 13.5l3 3 7-8', fill: 'none', stroke: 'var(--good)', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
