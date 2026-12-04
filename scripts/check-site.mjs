#!/usr/bin/env node
// Audits one site and writes results/<slug>/report.json (+ screenshots and Lighthouse HTML reports).
// Usage: node scripts/check-site.mjs --site <slug> [--out results] [--prev data/sites/<slug>]
import { chromium } from 'playwright';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { loadConfig } from './lib/config.mjs';
import { checkUptime, checkSsl, loadRobots, loadSitemap, checkLinks } from './lib/net.mjs';
import { crawlSite } from './lib/crawl.mjs';
import { runLighthouse } from './lib/lighthouse.mjs';
import { takeScreenshots } from './lib/screenshots.mjs';
import { normalizeUrl, log } from './lib/util.mjs';

const { values: args } = parseArgs({
  options: { site: { type: 'string' }, out: { type: 'string', default: 'results' }, prev: { type: 'string' }, config: { type: 'string', default: 'sites.json' } }
});
const cfg = await loadConfig(args.config);
const site = cfg.sites.find((s) => s.slug === args.site) || (cfg.sites.length === 1 && !args.site ? cfg.sites[0] : null);
if (!site) {
  console.error(`Unknown site "${args.site}". Known: ${cfg.sites.map((s) => s.slug).join(', ')}`);
  process.exit(1);
}
const outDir = `${args.out}/${site.slug}`;
await rm(outDir, { recursive: true, force: true });
await mkdir(`${outDir}/screenshots`, { recursive: true });
await mkdir(`${outDir}/lighthouse`, { recursive: true });

const chromePath = process.env.CHROME_PATH || undefined;
const started = Date.now();
const origin = new URL(site.url).origin;
log(`▶ ${site.name} (${site.url})`);

const [uptime, ssl, robots] = await Promise.all([checkUptime(site.url), checkSsl(site.url), loadRobots(origin)]);
log(`  uptime ${uptime.status ?? uptime.error} in ${uptime.responseMs}ms · ssl ${ssl.applicable ? (ssl.valid ? `${ssl.daysRemaining}d left` : ssl.error) : 'n/a'}`);
if (!uptime.ok) {
  // Don't burn runner minutes crawling a site that isn't serving its homepage.
  const report = { version: 1, site: { name: site.name, url: site.url, slug: site.slug }, checkedAt: new Date().toISOString(), durationSec: Math.round((Date.now() - started) / 1000), uptime, ssl, pages: [], issues: {}, lighthouse: [], screenshots: [] };
  report.summary = summarize(report, site);
  await writeFile(`${outDir}/report.json`, JSON.stringify(report, null, 1));
  log(`✖ ${site.name} is down (${uptime.status ? 'HTTP ' + uptime.status : uptime.error}) — skipped crawl`);
  process.exit(0);
}
const sitemap = site.useSitemap ? await loadSitemap(origin, robots.sitemaps) : { found: false, urls: [] };

const browser = await chromium.launch({ executablePath: chromePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
let crawl;
try {
  log(`  crawling (max ${site.maxPages} pages, ${sitemap.urls.length} URLs in sitemap)`);
  crawl = await crawlSite(browser, site, { sitemapUrls: sitemap.urls, robots });
  log(`  crawled ${crawl.pages.length} pages${crawl.limitHit ? ' (page limit reached)' : ''}`);

  // ---- Broken links --------------------------------------------------------
  const refs = (u) => [...(crawl.referrers.get(u) || [])];
  const brokenLinks = [];
  const unverifiedLinks = [];
  for (const p of crawl.pages) {
    if ((p.status && p.status >= 400) || (!p.status && p.error)) {
      brokenLinks.push({ url: p.url, status: p.status, error: p.error, internal: true, foundOn: refs(p.url) });
    }
  }
  const toCheck = [...crawl.internalAssets, ...(site.checkExternalLinks ? crawl.external : [])];
  log(`  checking ${toCheck.length} links (${crawl.internalAssets.length} internal files, ${site.checkExternalLinks ? crawl.external.length : 0} external)`);
  const linkResults = await checkLinks(toCheck, site.linkConcurrency);
  for (const [url, r] of linkResults) {
    const entry = { url, status: r.status, error: r.error, internal: new URL(url).origin === origin, foundOn: refs(url) };
    if (r.unverified) unverifiedLinks.push(entry);
    else if (!r.ok) brokenLinks.push(entry);
  }

  // ---- Lighthouse + screenshots on the most important pages ----------------
  const okPages = crawl.pages.filter((p) => p.status && p.status < 400 && !p.redirectedTo);
  const inbound = (u) => crawl.referrers.get(u)?.size || 0;
  const ranked = okPages.slice().sort((a, b) => a.depth - b.depth || inbound(b.url) - inbound(a.url)).map((p) => p.url);
  const key = site.keyPages.map((p) => normalizeUrl(p, site.url)).filter(Boolean);
  const important = [...new Set([site.url, ...key, ...ranked])];
  const lhUrls = important.slice(0, Math.max(site.lighthousePages, 1 + key.length));
  const shotUrls = important.slice(0, Math.max(site.screenshotPages, 1 + key.length));

  log(`  screenshots for ${shotUrls.length} pages`);
  const screenshots = await takeScreenshots(browser, shotUrls, outDir, args.prev);
  await browser.close();

  log(`  lighthouse for ${lhUrls.length} pages × 2 devices`);
  const lighthouse = await runLighthouse(lhUrls, outDir, chromePath);

  const issues = { ...crawl.issues, brokenLinks, unverifiedLinks };
  const report = {
    version: 1,
    site: { name: site.name, url: site.url, slug: site.slug },
    checkedAt: new Date().toISOString(),
    durationSec: Math.round((Date.now() - started) / 1000),
    uptime,
    ssl,
    crawl: {
      pagesCrawled: crawl.pages.length,
      limitHit: crawl.limitHit,
      maxPages: site.maxPages,
      skipped: crawl.skipped,
      robotsFound: robots.found,
      sitemapFound: sitemap.found,
      sitemapUrls: sitemap.urls.length,
      externalLinks: crawl.external.length,
      avgLoadMs: Math.round(okPages.reduce((s, p) => s + (p.loadMs || 0), 0) / (okPages.length || 1))
    },
    pages: crawl.pages,
    issues,
    lighthouse,
    screenshots
  };
  report.summary = summarize(report, site);
  await writeFile(`${outDir}/report.json`, JSON.stringify(report, null, 1));
  log(`✔ ${site.name}: health ${report.summary.health}, ${brokenLinks.length} broken links, ${report.durationSec}s`);
} catch (e) {
  await browser.close().catch(() => {});
  // Still write a report so the dashboard and alerts can show the failure.
  const report = { version: 1, site: { name: site.name, url: site.url, slug: site.slug }, checkedAt: new Date().toISOString(), durationSec: Math.round((Date.now() - started) / 1000), uptime, ssl, fatal: String(e.stack || e).slice(0, 1000), pages: [], issues: {}, lighthouse: [], screenshots: [] };
  report.summary = summarize(report, site);
  await writeFile(`${outDir}/report.json`, JSON.stringify(report, null, 1));
  log(`✖ ${site.name}: ${e.message}`);
  process.exitCode = 1;
}

function avg(nums) {
  const v = nums.filter((n) => typeof n === 'number');
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

function summarize(r, site) {
  const scores = {};
  const metrics = {};
  for (const device of ['mobile', 'desktop']) {
    const runs = (r.lighthouse || []).map((l) => l[device]).filter((x) => x && !x.error);
    scores[device] = {};
    for (const cat of ['performance', 'accessibility', 'best-practices', 'seo']) {
      const a = avg(runs.map((x) => x.scores[cat]));
      scores[device][cat] = a == null ? null : Math.round(a);
    }
    metrics[device] = {};
    for (const m of ['lcp', 'cls', 'tbt', 'fcp', 'ttfb', 'bytes']) {
      const a = avg(runs.map((x) => x.metrics[m]));
      metrics[device][m] = a == null ? null : m === 'cls' ? +a.toFixed(3) : Math.round(a);
    }
  }
  const i = r.issues || {};
  const a11y = i.a11y || [];
  const counts = {
    brokenLinksInternal: (i.brokenLinks || []).filter((l) => l.internal).length,
    brokenLinksExternal: (i.brokenLinks || []).filter((l) => !l.internal).length,
    unverifiedLinks: (i.unverifiedLinks || []).length,
    brokenImages: (i.brokenImages || []).length,
    oversizedImages: (i.oversizedImages || []).length,
    consoleErrors: (i.consoleErrors || []).length,
    failedRequests: (i.failedRequests || []).length,
    seo: (i.seo || []).length,
    a11yRules: a11y.length,
    a11ySerious: a11y.filter((v) => v.impact === 'critical' || v.impact === 'serious').length,
    a11yNodes: a11y.reduce((s, v) => s + (v.nodes || 0), 0),
    mobile: (i.mobile || []).length,
    visualChanges: (r.screenshots || []).filter((s) => s.changePercent >= (site?.alerts?.visualChangePercent ?? 15)).length
  };
  counts.brokenLinks = counts.brokenLinksInternal + counts.brokenLinksExternal;

  // Health: 60% Lighthouse (mobile-weighted), 40% crawl findings. Down sites score 0.
  const lh = avg([
    avg(Object.values(scores.mobile)) != null ? avg(Object.values(scores.mobile)) * 0.6 + (avg(Object.values(scores.desktop)) ?? avg(Object.values(scores.mobile))) * 0.4 : null
  ]);
  const penalty =
    Math.min(30, counts.brokenLinksInternal * 6) + Math.min(15, counts.brokenLinksExternal * 2) +
    Math.min(20, counts.brokenImages * 5) + Math.min(15, counts.consoleErrors * 3) +
    Math.min(20, counts.a11ySerious * 4 + (counts.a11yRules - counts.a11ySerious)) +
    Math.min(10, counts.mobile * 2) + Math.min(10, counts.seo * 0.5) + Math.min(5, counts.oversizedImages);
  const crawlScore = Math.max(0, 100 - penalty);
  let health = lh == null ? crawlScore : Math.round(lh * 0.6 + crawlScore * 0.4);
  if (r.fatal) health = Math.min(health, 50);
  if (r.uptime && !r.uptime.ok) health = 0;
  if (r.ssl?.applicable && !r.ssl.valid) health = Math.min(health, 40);
  return { health, scores, metrics, counts, up: !!r.uptime?.ok, sslDays: r.ssl?.daysRemaining ?? null };
}
