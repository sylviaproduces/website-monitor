#!/usr/bin/env node
// Merges today's per-site results into the persistent data folder, keeps 90 days of history,
// and computes regressions (data/alerts.json) for the GitHub-issue step.
// Usage: node scripts/aggregate.mjs [--results results] [--data data] [--config sites.json]
import { readFile, writeFile, mkdir, rm, cp, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadConfig } from './lib/config.mjs';

const { values: args } = parseArgs({
  options: { results: { type: 'string', default: 'results' }, data: { type: 'string', default: 'data' }, config: { type: 'string', default: 'sites.json' }, days: { type: 'string', default: '90' } }
});
const HISTORY_DAYS = Number(args.days);
const cfg = await loadConfig(args.config);
const readJson = async (p, fallback = null) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fallback; } };
const median = (a) => { const v = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };

await mkdir(`${args.data}/sites`, { recursive: true });
const index = { title: cfg.title, analyticsUrl: cfg.analyticsUrl, generatedAt: new Date().toISOString(), historyDays: HISTORY_DAYS, sites: [] };
const alerts = { generatedAt: index.generatedAt, sites: [] };

for (const site of cfg.sites) {
  const dir = `${args.data}/sites/${site.slug}`;
  const fresh = await readJson(`${args.results}/${site.slug}/report.json`);
  const prevReport = await readJson(`${dir}/report.json`);
  let history = await readJson(`${dir}/history.json`, []);

  if (fresh) {
    // Replace the site's latest artifacts with today's (screenshots/reports are latest-only; trends live in history.json).
    for (const sub of ['screenshots', 'lighthouse']) await rm(`${dir}/${sub}`, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await cp(`${args.results}/${site.slug}`, dir, { recursive: true });

    const s = fresh.summary;
    const date = fresh.checkedAt.slice(0, 10);
    const point = { date, checkedAt: fresh.checkedAt, health: s.health, up: s.up, scores: s.scores, metrics: s.metrics, counts: s.counts, pages: fresh.crawl?.pagesCrawled ?? 0 };
    const prior = history.filter((h) => h.date !== date);
    const found = detectRegressions(site, fresh, prevReport, prior);
    if (found.length) alerts.sites.push({ slug: site.slug, name: site.name, url: site.url, health: s.health, alerts: found });
    point.alerts = found.length;
    const cutoff = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString().slice(0, 10);
    history = [...prior, point].filter((h) => h.date >= cutoff).sort((a, b) => a.date.localeCompare(b.date));
    await writeFile(`${dir}/history.json`, JSON.stringify(history));
  } else {
    console.warn(`No fresh results for ${site.slug} — keeping previous data.`);
  }

  const latest = fresh || prevReport;
  if (!latest) continue;
  index.sites.push({
    slug: site.slug,
    name: site.name,
    url: site.url,
    checkedAt: latest.checkedAt,
    stale: !fresh,
    fatal: latest.fatal ? true : undefined,
    summary: latest.summary,
    pagesCrawled: latest.crawl?.pagesCrawled ?? 0,
    alerts: alerts.sites.find((a) => a.slug === site.slug)?.alerts.length || 0,
    trend: history.map((h) => ({ date: h.date, health: h.health, perfMobile: h.scores?.mobile?.performance ?? null }))
  });
}

// Remove data for sites no longer in sites.json
for (const d of await readdir(`${args.data}/sites`).catch(() => [])) {
  if (!cfg.sites.some((s) => s.slug === d)) await rm(`${args.data}/sites/${d}`, { recursive: true, force: true });
}

await writeFile(`${args.data}/index.json`, JSON.stringify(index, null, 1));
await writeFile(`${args.data}/alerts.json`, JSON.stringify(alerts, null, 1));
console.log(`Aggregated ${index.sites.length} sites; ${alerts.sites.reduce((n, s) => n + s.alerts.length, 0)} regression(s).`);

function detectRegressions(site, cur, prev, history) {
  const A = site.alerts;
  const out = [];
  const add = (severity, kind, title, items = []) => out.push({ severity, kind, title, items: items.slice(0, 15), more: Math.max(0, items.length - 15) });
  const s = cur.summary;
  const prevS = prev?.summary;

  if (!s.up) {
    if (!prevS || prevS.up) add('critical', 'down', `Site is down: ${cur.uptime?.status ? `HTTP ${cur.uptime.status}` : cur.uptime?.error || 'no response'}`);
    return out; // nothing else is meaningful while down
  }
  if (cur.fatal && !prev?.fatal) add('critical', 'check-failed', 'The checker crashed on this site', [cur.fatal.split('\n')[0]]);

  if (cur.ssl?.applicable) {
    if (!cur.ssl.valid && (!prev || prev.ssl?.valid)) add('critical', 'ssl', `SSL certificate is invalid: ${cur.ssl.error}`);
    else if (cur.ssl.valid && cur.ssl.daysRemaining <= A.sslDaysWarning) {
      const pd = prev?.ssl?.daysRemaining;
      if (pd == null || pd > A.sslDaysWarning || [7, 3, 1, 0].includes(cur.ssl.daysRemaining)) add('warning', 'ssl', `SSL certificate expires in ${cur.ssl.daysRemaining} day(s) (${cur.ssl.validTo?.slice(0, 10)})`);
    }
  }

  // Lighthouse: compare to the median of the last 7 runs to ride out normal run-to-run noise.
  const recent = history.slice(-7);
  if (recent.length) {
    const drops = [];
    for (const device of ['mobile', 'desktop']) for (const cat of ['performance', 'accessibility', 'best-practices', 'seo']) {
      const now = s.scores?.[device]?.[cat];
      const base = median(recent.map((h) => h.scores?.[device]?.[cat]));
      if (now != null && base != null && base - now >= A.scoreDrop) drops.push(`${device} ${cat}: ${base} → ${now} (−${base - now})`);
    }
    if (drops.length) add('warning', 'score-drop', `Lighthouse scores dropped ${A.scoreDrop}+ points vs median of last 7 runs`, drops);
    const lcpBase = median(recent.map((h) => h.metrics?.mobile?.lcp));
    const lcp = s.metrics?.mobile?.lcp;
    if (lcp != null && lcpBase != null && lcp - lcpBase >= A.lcpIncreaseMs) add('warning', 'lcp', `Mobile LCP slowed from ${(lcpBase / 1000).toFixed(1)}s to ${(lcp / 1000).toFixed(1)}s`);
  }

  if (!prev) return out; // first run: everything is "new", so only absolute problems above are alerted
  const diff = (key, idFn) => {
    const before = new Set((prev.issues?.[key] || []).map(idFn));
    return (cur.issues?.[key] || []).filter((x) => !before.has(idFn(x)));
  };
  const newLinks = diff('brokenLinks', (l) => l.url);
  if (newLinks.length >= A.newBrokenLinks) add('warning', 'broken-links', `${newLinks.length} new broken link(s)`, newLinks.map((l) => `${l.url} — ${l.status ? `HTTP ${l.status}` : l.error}${l.foundOn?.[0] ? ` (on ${l.foundOn[0]})` : ''}`));
  const newImgs = diff('brokenImages', (l) => l.url);
  if (newImgs.length) add('warning', 'broken-images', `${newImgs.length} new broken image(s)`, newImgs.map((l) => `${l.url} — ${l.reason} (on ${l.foundOn?.[0]})`));
  const newErrs = diff('consoleErrors', (e) => e.message);
  if (newErrs.length >= A.newConsoleErrors) add('warning', 'console-errors', `${newErrs.length} new JavaScript error(s)`, newErrs.map((e) => `${e.message} (on ${e.foundOn?.[0]})`));
  const newA11y = diff('a11y', (v) => v.id);
  if (newA11y.length >= A.newA11yViolations) add('info', 'a11y', `${newA11y.length} new accessibility rule violation(s)`, newA11y.map((v) => `[${v.impact}] ${v.help} — ${v.nodes} element(s)`));
  const newMobile = diff('mobile', (m) => `${m.type}|${m.url}`);
  if (newMobile.length) add('info', 'mobile', `${newMobile.length} new mobile layout issue(s)`, newMobile.map((m) => `${m.message} — ${m.url}`));
  const changed = (cur.screenshots || []).filter((x) => x.changePercent >= A.visualChangePercent);
  if (changed.length) add('info', 'visual', `${changed.length} page(s) look noticeably different since the last run`, changed.map((x) => `${x.url} (${x.device}): ${x.changePercent}% of pixels changed`));
  return out;
}
