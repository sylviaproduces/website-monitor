import { readFile } from 'node:fs/promises';

export const DEFAULTS = {
  maxPages: 300,              // hard cap on pages crawled per site
  maxDepth: 10,               // link depth from the homepage
  crawlConcurrency: 4,        // pages audited in parallel during the crawl
  checkExternalLinks: true,   // HEAD/GET every outbound link
  linkConcurrency: 8,
  respectRobotsTxt: true,
  useSitemap: true,           // seed the crawl from /sitemap.xml too
  exclude: [],                // substrings or /regex/ — matching URLs are skipped
  keyPages: [],               // paths always audited by Lighthouse + screenshotted
  lighthousePages: 6,         // pages per site run through Lighthouse (x2: mobile + desktop)
  screenshotPages: 3,         // pages per site screenshotted (x2: mobile + desktop)
  accessibilityScan: true,    // run axe-core on every crawled page
  oversizedImageKB: 300,      // images heavier than this are flagged
  pageTimeoutMs: 30000,
  alerts: {
    scoreDrop: 10,            // Lighthouse category drop (points) vs median of last 7 runs
    newBrokenLinks: 1,
    newConsoleErrors: 1,
    newA11yViolations: 1,     // new axe rule ids failing
    sslDaysWarning: 14,
    visualChangePercent: 15,  // % of pixels changed on a screenshot vs previous run
    lcpIncreaseMs: 1000       // mobile LCP increase vs median of last 7 runs
  }
};

export function slugify(s) {
  return s.toLowerCase().replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export async function loadConfig(path = 'sites.json') {
  const raw = JSON.parse(await readFile(path, 'utf8'));
  const defaults = { ...DEFAULTS, ...(raw.defaults || {}), alerts: { ...DEFAULTS.alerts, ...(raw.defaults?.alerts || {}) } };
  const sites = (raw.sites || []).map((s) => {
    const url = new URL(s.url).href;
    return {
      ...defaults,
      ...s,
      alerts: { ...defaults.alerts, ...(s.alerts || {}) },
      url,
      name: s.name || new URL(url).hostname,
      slug: s.slug || slugify(s.name || new URL(url).hostname)
    };
  });
  return { title: raw.title || 'Website Health', analyticsUrl: raw.analyticsUrl || '', defaults, sites };
}
