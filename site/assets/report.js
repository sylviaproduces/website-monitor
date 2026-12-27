import { h, ext, loadJSON, ring, scoreStatus, statusTag, CATS, VITALS, vitalStatus, fmtBytes, fmtDate, ago, lineChart, legend, LOGO } from './common.js';

const app = document.getElementById('app');
const slug = new URLSearchParams(location.search).get('s');
const base = `data/sites/${encodeURIComponent(slug || '')}`;

try {
  if (!slug) throw new Error('No site selected');
  const [index, report, history, alerts] = await Promise.all([
    loadJSON('data/index.json'),
    loadJSON(`${base}/report.json`),
    loadJSON(`${base}/history.json`).catch(() => []),
    loadJSON('data/alerts.json').catch(() => ({ sites: [] }))
  ]);
  document.getElementById('brand').replaceChildren(LOGO(), index.title);
  render(report, history, alerts.sites.find((s) => s.slug === slug)?.alerts || []);
  if (index.analyticsUrl) app.prepend(h('p', {}, ext(`${index.analyticsUrl}?s=${slug}`, 'Visitor analytics (private) ↗')));
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
} catch (e) {
  app.replaceChildren(h('div', { class: 'card empty' }, h('h2', {}, 'Report not found'), h('p', {}, String(e.message)), h('a', { href: './' }, '← Back to all sites')));
}

function render(r, history, alerts) {
  document.title = `${r.site.name} — Site report`;
  const s = r.summary;
  const i = r.issues || {};
  const st = scoreStatus(s.health);
  const sections = [];
  const nav = [];
  const add = (id, label, count, el, bad = count > 0) => { nav.push([id, label, count, bad]); sections.push(h('section', { class: 'block', id }, el)); };

  // ---- Header ---------------------------------------------------------------
  const head = h('div', { class: 'spread', style: 'flex-wrap:wrap' },
    h('div', {},
      h('h1', {}, r.site.name),
      h('div', { class: 'muted small' }, ext(r.site.url), ` · checked ${fmtDate(r.checkedAt)} (${ago(r.checkedAt)}) · ${r.crawl?.pagesCrawled ?? 0} pages in ${Math.round(r.durationSec / 60)} min`),
      h('div', { class: 'row', style: 'margin-top:10px' },
        s.up ? statusTag('good', `Up · ${r.uptime.responseMs} ms`) : statusTag('critical', `Down · ${r.uptime.status ? 'HTTP ' + r.uptime.status : r.uptime.error}`),
        r.ssl?.applicable ? (r.ssl.valid ? h('span', { class: 'pill' }, (r.ssl.daysRemaining <= 14 ? statusTag('warning', '') : ''), `SSL valid · ${r.ssl.daysRemaining} days left`) : h('span', { class: 'pill' }, statusTag('critical', `SSL: ${r.ssl.error}`))) : h('span', { class: 'pill' }, statusTag('warning', 'Not HTTPS')),
        r.uptime?.httpsRedirect === false ? h('span', { class: 'pill' }, statusTag('warning', 'HTTP doesn’t redirect to HTTPS')) : null,
        r.crawl ? h('span', { class: 'pill' }, r.crawl.robotsFound ? 'robots.txt ✓' : statusTag('warning', 'No robots.txt')) : null,
        r.crawl ? h('span', { class: 'pill' }, r.crawl.sitemapFound ? `sitemap ✓ (${r.crawl.sitemapUrls} URLs)` : statusTag('warning', 'No sitemap.xml')) : null,
        r.crawl?.limitHit ? h('span', { class: 'pill', title: 'Raise maxPages in sites.json to crawl more' }, statusTag('neutral', `Stopped at ${r.crawl.maxPages}-page limit`)) : null)),
    h('div', { style: 'text-align:right' }, h('div', { class: 'health' }, h('span', { class: 'num' }, s.health), h('span', { class: 'of' }, '/100')), statusTag(st.cls, `Health: ${st.label}`),
      h('div', { class: 'tiny muted', style: 'margin-top:4px;max-width:220px' }, '60% Lighthouse scores, 40% crawl findings')));
  const top = [head];
  if (r.fatal) top.push(h('div', { class: 'banner crit', style: 'margin-top:16px' }, statusTag('critical', 'Check failed'), h('pre', { class: 'mono', style: 'white-space:pre-wrap;margin:0' }, r.fatal)));

  // ---- Alerts ---------------------------------------------------------------
  const sev = { critical: 'critical', warning: 'warning', info: 'neutral' };
  add('alerts', 'Changes', alerts.length,
    alerts.length
      ? h('div', { class: 'card' }, h('h2', {}, 'What got worse since the last run'),
        alerts.map((a) => h('div', { style: 'margin:10px 0' }, statusTag(sev[a.severity], a.title),
          a.items.length ? h('ul', { class: 'small', style: 'margin:4px 0 0' }, a.items.map((t) => h('li', { style: 'word-break:break-all' }, t)), a.more ? h('li', { class: 'muted' }, `…and ${a.more} more`) : null) : null)))
      : h('div', { class: 'banner ok', style: 'margin:0' }, statusTag('good', 'No regressions'), h('div', {}, 'Nothing got worse since the previous run.')));

  // ---- Performance ----------------------------------------------------------
  const perf = h('div', { class: 'card' });
  let device = 'mobile';
  const drawPerf = () => {
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Device' }, ['mobile', 'desktop'].map((d) => h('button', { 'aria-pressed': String(d === device), onclick: () => { device = d; drawPerf(); } }, d === 'mobile' ? 'Mobile' : 'Desktop')));
    const lh = (r.lighthouse || []).filter((l) => l[device] && !l[device].error);
    const first = lh[0]?.[device];
    perf.replaceChildren(
      h('div', { class: 'spread' }, h('div', {}, h('h2', {}, 'Performance & Lighthouse'), h('div', { class: 'small muted' }, `Average of ${lh.length} key page${lh.length === 1 ? '' : 's'} · ${device}`)), seg),
      h('div', { class: 'scores', style: 'max-width:520px;margin:16px 0 20px' }, CATS.map(([k, label]) => ring(s.scores?.[device]?.[k], label, 76))),
      h('h3', {}, 'Core Web Vitals (lab)'),
      h('div', { class: 'vitals' }, Object.entries(VITALS).map(([k, t]) => {
        const v = s.metrics?.[device]?.[k];
        const vs = vitalStatus(k, v);
        return h('div', { class: 'vital', title: `${t.name}. Good ≤ ${t.fmt(t.good)}, poor > ${t.fmt(t.poor)}` }, h('div', { class: 'k' }, t.name), h('div', { class: 'v' }, v == null ? '–' : t.fmt(v)), statusTag(vs.cls, vs.label));
      })),
      first?.opportunities?.length ? h('div', { style: 'margin-top:20px' }, h('h3', {}, `Biggest opportunities on ${new URL(lh[0].url).pathname}`),
        h('ul', { class: 'opps' }, first.opportunities.map((o) => h('li', {}, h('span', {}, o.title), h('span', { class: 'muted small', style: 'white-space:nowrap' }, [o.savingsMs ? `~${(o.savingsMs / 1000).toFixed(1)} s` : null, o.display].filter(Boolean).join(' · ')))))) : null,
      h('h3', { style: 'margin-top:22px' }, 'Per page'),
      table(r.lighthouse || [], [
        { label: 'Page', cls: 'url', render: (l) => ext(l.url, new URL(l.url).pathname || '/') },
        ...CATS.map(([k, label]) => ({ label: label.replace('Best practices', 'Best pr.'), cls: 'num', render: (l) => scoreCell(l[device]?.scores?.[k]) })),
        { label: 'LCP', cls: 'num', render: (l) => (l[device]?.metrics?.lcp != null ? VITALS.lcp.fmt(l[device].metrics.lcp) : '–') },
        { label: 'CLS', cls: 'num', render: (l) => (l[device]?.metrics?.cls != null ? VITALS.cls.fmt(l[device].metrics.cls) : '–') },
        { label: 'Weight', cls: 'num', render: (l) => fmtBytes(l[device]?.metrics?.bytes) },
        { label: 'Report', render: (l) => (l[device]?.report ? h('a', { href: `${base}/${l[device].report}`, target: '_blank' }, 'Full report ↗') : h('span', { class: 'muted small' }, l[device]?.error || '–')) }
      ])
    );
  };
  drawPerf();
  add('performance', 'Performance', null, perf, false);

  // ---- Trends ---------------------------------------------------------------
  const trends = h('div', { class: 'card' });
  let range = 90;
  const drawTrends = () => {
    const cutoff = new Date(Date.now() - range * 86400000).toISOString().slice(0, 10);
    const hs = history.filter((x) => x.date >= cutoff); // calendar days, not run count
    const dates = hs.map((x) => x.date);
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Date range' }, [7, 30, 90].map((d) => h('button', { 'aria-pressed': String(d === range), onclick: () => { range = d; drawTrends(); } }, `${d} days`)));
    const scoreSeries = [
      { name: 'Health', color: 'var(--series-1)', values: hs.map((x) => x.health) },
      { name: 'Perf · mobile', color: 'var(--series-2)', values: hs.map((x) => x.scores?.mobile?.performance ?? null) },
      { name: 'Perf · desktop', color: 'var(--series-3)', values: hs.map((x) => x.scores?.desktop?.performance ?? null) }
    ];
    const issueSeries = [
      { name: 'Broken links', color: 'var(--series-1)', values: hs.map((x) => x.counts?.brokenLinks ?? null) },
      { name: 'JS errors', color: 'var(--series-2)', values: hs.map((x) => x.counts?.consoleErrors ?? null) },
      { name: 'Accessibility issues', color: 'var(--series-3)', values: hs.map((x) => x.counts?.a11yRules ?? null) }
    ];
    const lcpSeries = [{ name: 'LCP · mobile', color: 'var(--series-1)', values: hs.map((x) => x.metrics?.mobile?.lcp ?? null) }];
    const c1 = h('div'), c2 = h('div'), c3 = h('div');
    trends.replaceChildren(
      h('div', { class: 'spread' }, h('div', {}, h('h2', {}, 'Trends'), h('div', { class: 'small muted' }, `${history.length} run${history.length === 1 ? '' : 's'} recorded · kept for 90 days`)), seg),
      h('h3', { style: 'margin-top:12px' }, 'Scores'), legend(scoreSeries), c1,
      h('div', { class: 'grid cols-2', style: 'margin-top:20px' },
        h('div', {}, h('h3', {}, 'Mobile Largest Contentful Paint'), h('div', { class: 'legend' }, h('span', {}, 'Good ≤ 2.5 s · Poor > 4 s')), c2),
        h('div', {}, h('h3', {}, 'Issue counts'), legend(issueSeries), c3))
    );
    requestAnimationFrame(() => {
      lineChart(c1, { dates, series: scoreSeries, yMax: 100, label: 'Scores' });
      lineChart(c2, { dates, series: lcpSeries, fmt: (v) => `${(v / 1000).toFixed(1)}s`, height: 180, label: 'Mobile LCP' });
      lineChart(c3, { dates, series: issueSeries, fmt: (v) => Math.round(v), height: 180, label: 'Issue counts' });
    });
  };
  drawTrends();
  addEventListener('resize', debounce(drawTrends, 200));
  add('trends', 'Trends', null, trends, false);

  // ---- Issues ---------------------------------------------------------------
  const bl = i.brokenLinks || [];
  add('links', 'Broken links', bl.length, issueCard('Broken links', `${s.counts.brokenLinksInternal} internal · ${s.counts.brokenLinksExternal} external`, bl, [
    { label: 'Link', cls: 'url', render: (l) => ext(l.url) },
    { label: 'Type', render: (l) => (l.internal ? 'Internal' : 'External') },
    { label: 'Result', render: (l) => statusTag('critical', l.status ? `HTTP ${l.status}` : l.error || 'Failed') },
    { label: 'Found on', render: (l) => foundOn(l.foundOn) }
  ], 'No broken links found.', (i.unverifiedLinks || []).length ? h('details', { style: 'margin-top:12px' }, h('summary', {}, `${i.unverifiedLinks.length} link(s) couldn’t be verified (blocked bots, login walls or rate limits) — check by hand`),
    h('ul', {}, i.unverifiedLinks.map((l) => h('li', {}, ext(l.url), ` — HTTP ${l.status}`)))) : null));

  const imgs = i.brokenImages || [];
  const big = i.oversizedImages || [];
  add('images', 'Images', imgs.length + big.length, h('div', { class: 'grid' },
    issueCard('Broken or missing images', null, imgs, [
      { label: 'Image', cls: 'url', render: (x) => ext(x.url) },
      { label: 'Problem', render: (x) => statusTag('critical', x.reason) },
      { label: 'Found on', render: (x) => foundOn(x.foundOn) }
    ], 'All images loaded.'),
    issueCard('Oversized images', 'Heavier than the limit, or far wider than they’re displayed — resize/compress or use srcset', big, [
      { label: 'Image', cls: 'url', render: (x) => ext(x.url) },
      { label: 'Size', cls: 'num', render: (x) => fmtBytes(x.bytes) },
      { label: 'Pixels (file → shown)', cls: 'num', render: (x) => `${x.naturalWidth}px → ${x.renderedWidth}px` },
      { label: 'Found on', render: (x) => foundOn(x.foundOn) }
    ], 'No oversized images.', null, 'warning')), imgs.length > 0);

  const errs = i.consoleErrors || [];
  const failed = (i.failedRequests || []).filter((f) => f.resourceType !== 'image');
  add('errors', 'JS errors', errs.length, h('div', { class: 'grid' },
    issueCard('JavaScript errors', null, errs, [
      { label: 'Message', render: (x) => h('span', { class: 'mono' }, x.message) },
      { label: 'Pages', cls: 'num', render: (x) => x.foundOn.length },
      { label: 'Found on', render: (x) => foundOn(x.foundOn) }
    ], 'No JavaScript errors.'),
    failed.length ? issueCard('Failed requests (scripts, styles, fonts, API calls)', null, failed, [
      { label: 'Request', cls: 'url', render: (x) => ext(x.url) },
      { label: 'Type', render: (x) => x.resourceType },
      { label: 'Result', render: (x) => statusTag('critical', x.status ? `HTTP ${x.status}` : x.error) },
      { label: 'Found on', render: (x) => foundOn(x.foundOn) }
    ], '') : null));

  const order = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  const a11y = (i.a11y || []).slice().sort((a, b) => order[a.impact] - order[b.impact]);
  const impact = { critical: 'critical', serious: 'serious', moderate: 'warning', minor: 'neutral' };
  add('a11y', 'Accessibility', a11y.length, issueCard('Accessibility (WCAG 2.2 A/AA, axe-core)', `${s.counts.a11yNodes} failing elements across ${r.crawl?.pagesCrawled ?? 0} pages`, a11y, [
    { label: 'Impact', render: (x) => statusTag(impact[x.impact] || 'neutral', cap(x.impact)) },
    { label: 'Rule', render: (x) => [h('a', { href: x.helpUrl, target: '_blank', rel: 'noopener noreferrer' }, x.help), x.example ? h('div', { class: 'mono muted', style: 'margin-top:2px' }, x.example) : null] },
    { label: 'Elements', cls: 'num', render: (x) => x.nodes },
    { label: 'Found on', render: (x) => foundOn(x.foundOn) }
  ], 'No automated accessibility violations found.'), s.counts.a11ySerious > 0);

  const seo = i.seo || [];
  add('seo', 'SEO', seo.length, issueCard('SEO basics', null, seo, [
    { label: 'Issue', render: (x) => x.message },
    { label: 'Page(s)', cls: 'url', render: (x) => (x.foundOn.length > 1 ? foundOn(x.foundOn) : ext(x.url, pathOf(x.url))) }
  ], 'No SEO problems found.', null, 'warning'), false);

  const mob = i.mobile || [];
  add('mobile', 'Mobile', mob.length, issueCard('Mobile layout (390px wide phone)', null, mob, [
    { label: 'Problem', render: (x) => statusTag('warning', x.message) },
    { label: 'Page', cls: 'url', render: (x) => ext(x.url, pathOf(x.url)) },
    { label: 'Elements', render: (x) => h('span', { class: 'mono muted' }, x.detail || '') }
  ], 'No mobile layout problems found.', null, 'warning'));

  // ---- Screenshots ----------------------------------------------------------
  const shots = r.screenshots || [];
  add('screenshots', 'Screenshots', null, h('div', { class: 'card' },
    h('h2', {}, 'Screenshots'), h('p', { class: 'small muted', style: 'margin-top:-6px' }, 'Compared with the previous run. “Show changes” highlights changed pixels in red.'),
    shots.length ? h('div', { class: 'shots' }, shots.map(shotCard)) : h('div', { class: 'empty' }, 'No screenshots.')), false);

  // ---- Pages ----------------------------------------------------------------
  const pages = (r.pages || []).slice().sort((a, b) => (b.status >= 400) - (a.status >= 400) || a.depth - b.depth);
  const tbody = h('tbody');
  const drawPages = (q = '') => tbody.replaceChildren(...pages.filter((p) => !q || p.url.toLowerCase().includes(q) || (p.title || '').toLowerCase().includes(q)).slice(0, 500).map((p) => h('tr', {},
    h('td', { class: 'url' }, ext(p.url, pathOf(p.url)), p.title ? h('div', { class: 'tiny muted' }, p.title) : null),
    h('td', {}, p.status >= 400 || p.error ? statusTag('critical', p.status ? String(p.status) : 'Error') : p.redirectedTo ? statusTag('neutral', `${p.status} → redirect`) : statusTag('good', String(p.status))),
    h('td', { class: 'num' }, p.loadMs != null ? `${(p.loadMs / 1000).toFixed(1)} s` : '–'),
    h('td', { class: 'num' }, p.depth))));
  drawPages();
  add('pages', 'Pages', pages.length, h('div', { class: 'card' },
    h('div', { class: 'spread', style: 'margin-bottom:12px;flex-wrap:wrap' }, h('h2', { style: 'margin:0' }, `Crawled pages (${pages.length})`),
      h('input', { class: 'filter', type: 'search', placeholder: 'Filter by URL or title…', 'aria-label': 'Filter pages', oninput: (e) => drawPages(e.target.value.toLowerCase()) })),
    h('div', { class: 'table-wrap', style: 'max-height:560px;overflow:auto' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Page'), h('th', {}, 'Status'), h('th', { class: 'num' }, 'Load (mobile)'), h('th', { class: 'num' }, 'Depth'))), tbody))), false);

  const navEl = document.getElementById('subnav');
  navEl.querySelector('.wrap').replaceChildren(...nav.map(([id, label, count, bad]) => h('a', { href: `#${id}` }, label, count != null ? h('span', { class: `c${bad ? ' bad' : ''}` }, count) : null)));
  navEl.hidden = false;
  app.replaceChildren(...top, ...sections);
}

function issueCard(title, subtitle, rows, cols, emptyText, extra, tone = 'critical') {
  return h('div', { class: 'card' },
    h('div', { class: 'spread' }, h('h2', { style: 'margin-bottom:4px' }, title), rows.length ? statusTag(tone, `${rows.length} found`) : statusTag('good', 'None')),
    subtitle ? h('div', { class: 'small muted', style: 'margin-bottom:12px' }, subtitle) : h('div', { style: 'height:8px' }),
    rows.length ? table(rows, cols) : h('div', { class: 'small muted' }, emptyText), extra || null);
}
function table(rows, cols) {
  if (!rows.length) return h('div', { class: 'small muted' }, 'No data.');
  return h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, cols.map((c) => h('th', { class: c.cls === 'num' ? 'num' : null }, c.label)))),
    h('tbody', {}, rows.map((r) => h('tr', {}, cols.map((c) => h('td', { class: c.cls || null }, c.render(r))))))));
}
function scoreCell(v) {
  const st = scoreStatus(v);
  return h('span', { class: `status ${st.cls}`, title: st.label }, v ?? '–');
}
function foundOn(list = []) {
  if (!list.length) return h('span', { class: 'muted small' }, 'Sitemap / site-wide');
  if (list.length === 1) return ext(list[0], pathOf(list[0]));
  return h('details', {}, h('summary', {}, `${list.length}${list.length >= 25 ? '+' : ''} pages`), h('ul', {}, list.map((u) => h('li', {}, ext(u, pathOf(u))))));
}
function shotCard(x) {
  const card = h('div', { class: `shot ${x.device}` });
  const frame = h('a', { class: 'frame', href: `${base}/${x.image}`, target: '_blank', title: 'Open full screenshot' },
    x.error ? h('div', { class: 'empty small' }, x.error) : h('img', { src: `${base}/${x.image}`, alt: `${x.device} screenshot of ${x.url}`, loading: 'lazy' }),
    x.diff ? h('img', { class: 'diff', src: `${base}/${x.diff}`, alt: '' }) : null);
  const changed = x.changePercent == null ? h('span', { class: 'muted' }, 'First capture') : x.changePercent >= 15 ? statusTag('warning', `${x.changePercent}% changed`) : x.changePercent > 0.5 ? statusTag('neutral', `${x.changePercent}% changed`) : statusTag('good', 'No change');
  card.append(frame, h('div', { class: 'meta' },
    h('div', { style: 'min-width:0' }, h('div', { class: 'u' }, `${cap(x.device)} · ${pathOf(x.url)}`), changed),
    x.diff ? h('button', { class: 'link small', 'aria-pressed': 'false', onclick: (e) => { const on = card.classList.toggle('show-diff'); e.target.setAttribute('aria-pressed', String(on)); e.target.textContent = on ? 'Hide changes' : 'Show changes'; } }, 'Show changes') : null));
  return card;
}
function pathOf(u) { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return u; } }
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : ''; }
function debounce(fn, ms) { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }
