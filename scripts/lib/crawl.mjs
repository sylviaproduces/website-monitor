import { AxeBuilder } from '@axe-core/playwright';
import { IssueBag, normalizeUrl, log, sleep } from './util.mjs';

const NON_HTML = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|zip|gz|rar|7z|mp4|webm|mov|mp3|wav|docx?|xlsx?|pptx?|csv|txt|xml|json|js|css|woff2?|ttf|eot|dmg|exe)$/i;
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

function matchesExclude(url, patterns) {
  return patterns.some((p) => {
    if (p.startsWith('/') && p.endsWith('/') && p.length > 2) return new RegExp(p.slice(1, -1)).test(url);
    return url.includes(p);
  });
}

/** Runs in the page: gathers links, images, SEO tags and mobile-layout signals. */
function inspectPage() {
  const vw = document.documentElement.clientWidth; // layout viewport (innerWidth grows when mobile Chrome zooms out)
  const sel = (el) => {
    if (el.id) return `#${el.id}`;
    const cls = [...el.classList].slice(0, 2).join('.');
    return el.tagName.toLowerCase() + (cls ? `.${cls}` : '');
  };
  const meta = (n) => document.querySelector(`meta[name="${n}" i]`)?.getAttribute('content') ?? null;

  const overflowPx = document.documentElement.scrollWidth - vw;
  const overflowEls = [];
  if (overflowPx > 2) {
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width > 0 && r.right > vw + 2 && cs.position !== 'fixed' && !el.closest('[style*="overflow"]')) {
        overflowEls.push(sel(el));
        if (overflowEls.length >= 5) break;
      }
    }
  }

  // WCAG 2.2 "Target Size (Minimum)": 24x24 CSS px; inline links inside text are exempt.
  const smallTargets = [];
  for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button]')) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (cs.display === 'inline' && el.closest('p, li, td, dd, blockquote, figcaption')) continue;
    if (r.width < 24 || r.height < 24) smallTargets.push(`${sel(el)} (${Math.round(r.width)}×${Math.round(r.height)})`);
  }

  return {
    links: [...document.querySelectorAll('a[href]')].map((a) => a.href),
    images: [...document.images].map((img) => ({
      src: img.currentSrc || img.src,
      complete: img.complete,
      nw: img.naturalWidth,
      rw: img.clientWidth
    })),
    title: document.title?.trim() || null,
    description: meta('description'),
    robots: meta('robots'),
    viewport: meta('viewport'),
    canonical: document.querySelector('link[rel="canonical"]')?.href ?? null,
    lang: document.documentElement.getAttribute('lang'),
    h1Count: document.querySelectorAll('h1').length,
    overflowPx: overflowPx > 2 ? overflowPx : 0,
    overflowEls,
    smallTargets: smallTargets.slice(0, 8),
    smallTargetCount: smallTargets.length
  };
}

export async function crawlSite(browser, site, { sitemapUrls = [], robots }) {
  const origin = new URL(site.url).origin;
  const queue = [{ url: site.url, depth: 0 }];
  const seen = new Set([site.url]);
  const referrers = new Map(); // url -> Set(pages linking to it)
  const external = new Set();
  const internalAssets = new Set(); // internal non-HTML links (PDFs etc.) — status-checked, not crawled
  const pages = [];
  const bag = {
    consoleErrors: new IssueBag(),
    failedRequests: new IssueBag(),
    brokenImages: new IssueBag(),
    oversizedImages: new IssueBag(),
    seo: new IssueBag(),
    mobile: new IssueBag(),
    a11y: new IssueBag(10)
  };
  const skipped = { robots: 0, excluded: 0 };

  const addRef = (url, from) => {
    if (!referrers.has(url)) referrers.set(url, new Set());
    const s = referrers.get(url);
    if (s.size < 25) s.add(from);
  };
  const enqueue = (url, depth, from) => {
    if (from) addRef(url, from);
    if (seen.has(url)) return;
    const u = new URL(url);
    if (u.origin !== origin) { external.add(url); seen.add(url); return; }
    seen.add(url);
    if (NON_HTML.test(u.pathname)) { internalAssets.add(url); return; }
    if (matchesExclude(url, site.exclude)) { skipped.excluded++; return; }
    if (site.respectRobotsTxt && robots && !robots.allowed(url)) { skipped.robots++; return; }
    if (depth > site.maxDepth) return;
    queue.push({ url, depth });
  };
  for (const u of sitemapUrls) {
    const n = normalizeUrl(u, origin);
    if (n && new URL(n).origin === origin) enqueue(n, 1, null);
  }

  const context = await browser.newContext({ ...MOBILE, userAgent: undefined, ignoreHTTPSErrors: false });
  let active = 0;

  async function auditPage({ url, depth }) {
    const page = await context.newPage();
    const imgBytes = new Map();
    const pending = [];
    page.on('console', (m) => {
      // 404/5xx resource noise is already reported precisely under failed requests / broken links.
      if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) bag.consoleErrors.add(m.text().slice(0, 300), { message: m.text().slice(0, 300), type: 'console' }, url);
    });
    page.on('pageerror', (e) => bag.consoleErrors.add(String(e.message).slice(0, 300), { message: `Uncaught: ${String(e.message).slice(0, 300)}`, type: 'exception' }, url));
    page.on('requestfailed', (req) => {
      const err = req.failure()?.errorText || 'failed';
      if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(err)) return; // navigations/cancelled lazy loads
      bag.failedRequests.add(req.url(), { url: req.url(), error: err, resourceType: req.resourceType() }, url);
      if (req.resourceType() === 'image') bag.brokenImages.add(req.url(), { url: req.url(), reason: err }, url);
    });
    page.on('response', (res) => {
      const req = res.request();
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) return;
      if (res.status() >= 400) {
        bag.failedRequests.add(res.url(), { url: res.url(), status: res.status(), resourceType: req.resourceType() }, url);
        if (req.resourceType() === 'image') bag.brokenImages.add(res.url(), { url: res.url(), reason: `HTTP ${res.status()}` }, url);
      } else if (req.resourceType() === 'image') {
        const len = Number(res.headers()['content-length']);
        if (len) imgBytes.set(res.url(), len);
        else pending.push(req.sizes().then((s) => imgBytes.set(res.url(), s.responseBodySize)).catch(() => {}));
      }
    });

    const rec = { url, depth, status: null, loadMs: null, title: null, error: null };
    try {
      const t0 = performance.now();
      const resp = await page.goto(url, { waitUntil: 'load', timeout: site.pageTimeoutMs });
      rec.loadMs = Math.round(performance.now() - t0);
      rec.status = resp?.status() ?? null;
      const finalUrl = page.url();
      if (finalUrl !== url) rec.redirectedTo = finalUrl;
      if (new URL(finalUrl).origin !== origin || !rec.status || rec.status >= 400) return rec;
      const ct = resp.headers()['content-type'] || '';
      if (!ct.includes('html')) return rec;

      // Scroll to trigger lazy-loaded images, then let the network settle briefly.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
        window.scrollTo(0, 0);
      }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

      const d = await page.evaluate(inspectPage);
      await Promise.all(pending);
      rec.title = d.title;

      for (const href of d.links) {
        const n = normalizeUrl(href, url);
        if (n) enqueue(n, depth + 1, url);
      }
      for (const img of d.images) {
        if (!img.src || img.src.startsWith('data:')) continue;
        if (img.complete && img.nw === 0) bag.brokenImages.add(img.src, { url: img.src, reason: 'Image failed to decode or load' }, url);
        const bytes = imgBytes.get(img.src);
        const dpr = MOBILE.deviceScaleFactor;
        const tooWide = img.rw > 0 && img.nw > img.rw * dpr * 1.5 && img.nw - img.rw * dpr > 400;
        const tooHeavy = bytes && bytes > site.oversizedImageKB * 1024;
        if (tooWide || tooHeavy) {
          bag.oversizedImages.add(img.src, { url: img.src, bytes: bytes || null, naturalWidth: img.nw, renderedWidth: img.rw, reason: tooHeavy ? 'heavy' : 'oversized dimensions' }, url);
        }
      }

      // SEO basics
      const seo = (type, message) => bag.seo.add(`${type}|${url}`, { type, message, url }, url);
      if (!d.title) seo('missing-title', 'Page has no <title>');
      else if (d.title.length > 65) seo('long-title', `Title is ${d.title.length} chars (aim for ≤ 60)`);
      if (!d.description) seo('missing-description', 'No meta description');
      else if (d.description.length > 160 || d.description.length < 50) seo('description-length', `Meta description is ${d.description.length} chars (aim for 50–160)`);
      if (d.h1Count === 0) seo('missing-h1', 'No <h1> heading');
      else if (d.h1Count > 1) seo('multiple-h1', `${d.h1Count} <h1> headings`);
      if (!d.canonical) seo('missing-canonical', 'No canonical link');
      if (!d.lang) seo('missing-lang', 'No lang attribute on <html>');
      if (!d.viewport) seo('missing-viewport', 'No viewport meta tag (breaks mobile layout)');
      if (d.robots && /noindex/i.test(d.robots)) seo('noindex', 'Page is set to noindex');
      rec.metaTitle = d.title;
      rec.metaDescription = d.description;

      // Mobile layout
      if (d.overflowPx) bag.mobile.add(`overflow|${url}`, { type: 'horizontal-overflow', message: `Content overflows the 390px viewport by ${d.overflowPx}px`, detail: d.overflowEls.join(', '), url }, url);
      if (d.smallTargetCount >= 3) bag.mobile.add(`tap|${url}`, { type: 'small-tap-targets', message: `${d.smallTargetCount} tap targets smaller than 24×24px`, detail: d.smallTargets.join(', '), url }, url);

      // Accessibility (axe-core, WCAG 2.x A/AA)
      if (site.accessibilityScan) {
        try {
          const ax = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
          for (const v of ax.violations) {
            const e = bag.a11y.add(v.id, { id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, nodes: 0, example: v.nodes[0]?.target?.join(' ') || null }, url);
            e.nodes += v.nodes.length;
          }
        } catch (e) {
          log(`  axe failed on ${url}: ${e.message}`);
        }
      }
    } catch (e) {
      rec.error = String(e.message).split('\n')[0].slice(0, 200);
    } finally {
      await page.close().catch(() => {});
    }
    return rec;
  }

  // Concurrent BFS: workers pull from a shared queue that grows as pages are audited.
  await new Promise((resolve) => {
    const tick = () => {
      while (active < site.crawlConcurrency && queue.length && pages.length + active < site.maxPages) {
        const item = queue.shift();
        active++;
        auditPage(item).then((rec) => {
          pages.push(rec);
          if (pages.length % 25 === 0) log(`  crawled ${pages.length} pages (${queue.length} queued)`);
        }).finally(() => { active--; tick(); });
      }
      if (active === 0) resolve();
    };
    tick();
  });
  const limitHit = queue.length > 0;
  await context.close();

  // Site-wide SEO: duplicate titles / descriptions
  const dup = (key, label) => {
    const groups = new Map();
    for (const p of pages) if (p[key]) groups.set(p[key], [...(groups.get(p[key]) || []), p.url]);
    for (const [val, urls] of groups) if (urls.length > 1) {
      bag.seo.add(`dup-${key}|${val}`, { type: `duplicate-${label}`, message: `${urls.length} pages share the ${label} "${val.slice(0, 80)}"`, url: urls[0] }, null).foundOn = urls.slice(0, 25);
    }
  };
  dup('metaTitle', 'title');
  dup('metaDescription', 'description');

  return {
    pages: pages.map(({ metaTitle, metaDescription, ...p }) => p),
    referrers,
    external: [...external],
    internalAssets: [...internalAssets],
    limitHit,
    skipped,
    issues: Object.fromEntries(Object.entries(bag).map(([k, b]) => [k, b.list()]))
  };
}
