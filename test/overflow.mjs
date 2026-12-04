import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
for (const u of ['http://localhost:8090/', 'http://localhost:8090/site.html?s=fixture-co']) {
  const p = await ctx.newPage(); await p.goto(u, { waitUntil: 'networkidle' });
  const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    worst: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !e.closest('.table-wrap,nav.sub')).slice(0,5).map(e => e.tagName + '.' + e.className) }));
  console.log(u, r);
}
await b.close();
