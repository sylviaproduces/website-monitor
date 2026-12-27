import { noTrack } from './notrack.js';
import { h, loadJSON, ring, sparkline, scoreStatus, statusTag, CATS, ago, fmtDate, LOGO, lineChart, legend } from './common.js';

const app = document.getElementById('app');

try {
  const index = await loadJSON('data/index.json');
  render(index);
} catch (e) {
  app.replaceChildren(h('div', { class: 'card empty' },
    h('h2', {}, 'No results yet'),
    h('p', {}, 'The first check hasn’t finished. Run the “Site checks” workflow from the Actions tab, then reload.'),
    h('p', { class: 'tiny muted' }, String(e.message))));
}

function render(index) {
  document.title = index.title;
  const brand = document.getElementById('brand');
  brand.replaceChildren(LOGO(), index.title);
  document.getElementById('updated').textContent = `Last run ${fmtDate(index.generatedAt)} (${ago(index.generatedAt)})`;

  const sites = index.sites;
  const down = sites.filter((s) => !s.summary.up);
  const alerting = sites.filter((s) => s.alerts > 0);
  const parts = [];

  if (down.length) {
    parts.push(h('div', { class: 'banner crit', role: 'alert' }, statusTag('critical', 'Down'),
      h('div', {}, h('b', {}, `${down.length} site${down.length > 1 ? 's are' : ' is'} not responding: `), down.map((s, i) => [i ? ', ' : '', h('a', { href: `site.html?s=${s.slug}` }, s.name)]))));
  }
  if (alerting.length) {
    parts.push(h('div', { class: 'banner warn' }, statusTag('warning', 'Regressions'),
      h('div', {}, h('b', {}, 'Things got worse since the last run on '), alerting.map((s, i) => [i ? ', ' : '', h('a', { href: `site.html?s=${s.slug}#alerts` }, `${s.name} (${s.alerts})`)]), '. A GitHub issue was opened for each.')));
  } else if (!down.length && sites.length) {
    parts.push(h('div', { class: 'banner ok' }, statusTag('good', 'Stable'), h('div', {}, 'No regressions since the last run.')));
  }

  const avg = Math.round(sites.reduce((a, s) => a + s.summary.health, 0) / (sites.length || 1));
  const totalBroken = sites.reduce((a, s) => a + (s.summary.counts?.brokenLinks || 0), 0);
  const totalPages = sites.reduce((a, s) => a + (s.pagesCrawled || 0), 0);
  parts.push(h('div', { class: 'spread', style: 'margin-bottom:16px;align-items:flex-end' },
    h('div', {}, h('h1', {}, 'All sites'), h('div', { class: 'muted small' }, `${sites.length} sites · ${totalPages.toLocaleString()} pages crawled · ${totalBroken} broken links · average health ${avg}`)),
  ));

  parts.push(h('div', { class: 'grid sites' }, sites.map((s) => siteCard(s, index.analyticsUrl))));

  // Portfolio trend: health per site
  if (sites.some((s) => s.trend.length > 1)) {
    const dates = [...new Set(sites.flatMap((s) => s.trend.map((t) => t.date)))].sort();
    const colors = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
    const series = sites.slice(0, 8).map((s, i) => ({ name: s.name, color: colors[i], values: dates.map((d) => s.trend.find((t) => t.date === d)?.health ?? null) }));
    const box = h('div');
    parts.push(h('section', { class: 'block card' }, h('h2', {}, `Health score, last ${index.historyDays} days`), legend(series), box));
    requestAnimationFrame(() => lineChart(box, { dates, series, yMax: 100, label: 'Health score per site' }));
  }

  app.replaceChildren(...parts);
}

function siteCard(s, analyticsUrl) {
  const sum = s.summary;
  const st = scoreStatus(sum.health);
  const c = sum.counts || {};
  const sslWarn = sum.sslDays != null && sum.sslDays <= 14;
  const count = (v, k, bad = v > 0) => h('div', {}, h('div', { class: `v${bad ? ' bad' : ''}` }, v ?? '–'), h('div', { class: 'k' }, k));
  return h('article', { class: 'card site-card' },
    h('div', { class: 'spread' },
      h('div', { style: 'min-width:0' },
        h('a', { class: 'name', href: `site.html?s=${s.slug}` }, s.name),
        h('a', { class: 'url', href: noTrack(s.url), target: '_blank', rel: 'noopener noreferrer' }, s.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))),
      h('div', { style: 'text-align:right' },
        h('div', { class: 'health' }, h('span', { class: 'num' }, sum.health), h('span', { class: 'of' }, '/100')),
        statusTag(st.cls, `Health: ${st.label}`))),
    h('div', { class: 'row' },
      sum.up ? statusTag('good', 'Up') : statusTag('critical', 'Down'),
      sum.sslDays != null ? h('span', { class: 'pill' }, sslWarn ? statusTag('warning', `SSL ${sum.sslDays}d`) : `SSL ${sum.sslDays} days`) : null,
      s.alerts ? h('a', { class: 'pill', href: `site.html?s=${s.slug}#alerts` }, statusTag('warning', `${s.alerts} regression${s.alerts > 1 ? 's' : ''}`)) : null,
      s.stale ? h('span', { class: 'pill' }, statusTag('serious', 'Stale data')) : null),
    h('div', {}, h('div', { class: 'tiny muted', style: 'margin-bottom:6px' }, 'Lighthouse · mobile'),
      h('div', { class: 'scores' }, CATS.map(([k, label]) => ring(sum.scores?.mobile?.[k], label, 56)))),
    h('div', { class: 'counts' },
      count(c.brokenLinks, 'Broken links'),
      count(c.brokenImages, 'Broken images'),
      count(c.consoleErrors, 'JS errors'),
      count(c.a11yRules, 'A11y issues', c.a11ySerious > 0)),
    h('footer', {},
      h('div', { class: 'row' }, sparkline(s.trend.map((t) => t.health)), h('span', { class: 'tiny muted' }, `${s.pagesCrawled} pages · ${ago(s.checkedAt)}`)),
      h('div', { class: 'row' },
        analyticsUrl ? h('a', { href: `${analyticsUrl}?s=${s.slug}`, class: 'small', target: '_blank', rel: 'noopener noreferrer' }, 'Analytics ↗') : null,
        h('a', { href: `site.html?s=${s.slug}`, class: 'small' }, 'Full report →')))
  );
}
