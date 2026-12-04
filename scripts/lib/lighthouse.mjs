import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import * as chromeLauncher from 'chrome-launcher';
import { writeFile } from 'node:fs/promises';
import { log, pageKey } from './util.mjs';

const METRICS = {
  fcp: 'first-contentful-paint',
  lcp: 'largest-contentful-paint',
  tbt: 'total-blocking-time',
  cls: 'cumulative-layout-shift',
  si: 'speed-index',
  ttfb: 'server-response-time'
};

function summarize(lhr) {
  const scores = {};
  for (const [id, c] of Object.entries(lhr.categories)) scores[id] = c.score == null ? null : Math.round(c.score * 100);
  const metrics = {};
  for (const [k, id] of Object.entries(METRICS)) metrics[k] = lhr.audits[id]?.numericValue ?? null;
  metrics.bytes = lhr.audits['total-byte-weight']?.numericValue ?? null;
  metrics.requests = lhr.audits['network-requests']?.details?.items?.length ?? null;

  // Biggest wins: audits with estimated time savings, plus failing insight audits.
  const opportunities = Object.values(lhr.audits)
    .filter((a) => a.score !== null && a.score < 0.9 && (a.metricSavings?.LCP || a.metricSavings?.FCP || a.metricSavings?.TBT || a.details?.overallSavingsMs))
    .map((a) => ({
      id: a.id,
      title: a.title,
      savingsMs: Math.round(a.details?.overallSavingsMs || Math.max(a.metricSavings?.LCP || 0, a.metricSavings?.FCP || 0, a.metricSavings?.TBT || 0)),
      savingsBytes: a.details?.overallSavingsBytes ? Math.round(a.details.overallSavingsBytes) : null,
      display: a.displayValue || null
    }))
    .sort((a, b) => b.savingsMs - a.savingsMs)
    .slice(0, 6);
  return { scores, metrics, opportunities, finalUrl: lhr.finalDisplayedUrl, warnings: lhr.runWarnings?.slice(0, 3) || [] };
}

/** Runs Lighthouse on each URL for mobile and desktop, sequentially (parallel runs skew performance scores). */
export async function runLighthouse(urls, outDir, chromePath) {
  const chrome = await chromeLauncher.launch({
    chromePath: chromePath || undefined,
    chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
  });
  const results = [];
  try {
    for (const url of urls) {
      const entry = { url };
      for (const device of ['mobile', 'desktop']) {
        try {
          const t0 = Date.now();
          const r = await lighthouse(
            url,
            { port: chrome.port, output: 'html', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] },
            device === 'desktop' ? desktopConfig : undefined
          );
          const file = `lighthouse/${pageKey(url)}-${device}.html`;
          await writeFile(`${outDir}/${file}`, r.report);
          entry[device] = { ...summarize(r.lhr), report: file };
          log(`  lighthouse ${device.padEnd(7)} ${url} → perf ${entry[device].scores.performance} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
        } catch (e) {
          entry[device] = { error: String(e.message).slice(0, 200) };
          log(`  lighthouse ${device} failed on ${url}: ${e.message}`);
        }
      }
      results.push(entry);
    }
  } finally {
    await chrome.kill();
  }
  return results;
}
