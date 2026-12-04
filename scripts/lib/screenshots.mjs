import { readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { log, pageKey } from './util.mjs';

const DEVICES = {
  desktop: { viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
};
const MAX_HEIGHT = 3200;
const THUMB_SCALE = 4; // thumbnails used for day-over-day visual diffs

function downscale(png, f) {
  const w = Math.floor(png.width / f), h = Math.floor(png.height / f);
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const acc = [0, 0, 0, 0];
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
      const i = ((y * f + dy) * png.width + (x * f + dx)) << 2;
      for (let c = 0; c < 4; c++) acc[c] += png.data[i + c];
    }
    const o = (y * w + x) << 2;
    for (let c = 0; c < 4; c++) out.data[o + c] = acc[c] / (f * f);
  }
  return out;
}

/** Compares two thumbnails. Height changes count as changed rows. Returns {percent, diffPng}. */
function compare(prev, cur) {
  const w = Math.min(prev.width, cur.width);
  const h = Math.max(prev.height, cur.height);
  const pad = (img) => {
    const o = new PNG({ width: w, height: h });
    o.data.fill(255);
    for (let y = 0; y < Math.min(img.height, h); y++) img.data.copy(o.data, y * w * 4, y * img.width * 4, y * img.width * 4 + w * 4);
    return o;
  };
  const a = pad(prev), b = pad(cur);
  const diff = new PNG({ width: w, height: h });
  const n = pixelmatch(a.data, b.data, diff.data, w, h, { threshold: 0.15, alpha: 0.3 });
  return { percent: +((n / (w * h)) * 100).toFixed(2), diffPng: diff };
}

export async function takeScreenshots(browser, urls, outDir, prevDir) {
  const shots = [];
  for (const [device, opts] of Object.entries(DEVICES)) {
    const ctx = await browser.newContext(opts);
    for (const url of urls) {
      const page = await ctx.newPage();
      const base = `screenshots/${pageKey(url)}-${device}`;
      const shot = { url, device, image: `${base}.jpg`, thumb: `${base}.thumb.png`, changePercent: null, diff: null };
      try {
        await page.goto(url, { waitUntil: 'load', timeout: 30000 });
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
        const height = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), MAX_HEIGHT);
        const clip = { x: 0, y: 0, width: opts.viewport.width, height };
        const common = { fullPage: true, clip, animations: 'disabled', caret: 'hide' };
        await page.screenshot({ ...common, path: `${outDir}/${shot.image}`, type: 'jpeg', quality: 72 });
        const png = PNG.sync.read(await page.screenshot({ ...common, type: 'png' }));
        const thumb = downscale(png, THUMB_SCALE);
        await writeFile(`${outDir}/${shot.thumb}`, PNG.sync.write(thumb));
        if (prevDir) {
          try {
            const prev = PNG.sync.read(await readFile(`${prevDir}/${shot.thumb}`));
            const { percent, diffPng } = compare(prev, thumb);
            shot.changePercent = percent;
            if (percent > 0.5) {
              shot.diff = `${base}.diff.png`;
              await writeFile(`${outDir}/${shot.diff}`, PNG.sync.write(diffPng));
            }
          } catch {} // no previous screenshot (first run, or page list changed)
        }
      } catch (e) {
        shot.error = String(e.message).split('\n')[0].slice(0, 200);
        log(`  screenshot failed ${device} ${url}: ${shot.error}`);
      }
      shots.push(shot);
      await page.close();
    }
    await ctx.close();
  }
  return shots;
}
