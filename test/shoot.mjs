import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [name, url, opts] of [
  ['overview', 'http://localhost:8090/', { viewport: { width: 1280, height: 900 } }],
  ['site', 'http://localhost:8090/site.html?s=fixture-co', { viewport: { width: 1280, height: 900 } }],
  ['site-dark', 'http://localhost:8090/site.html?s=fixture-co', { viewport: { width: 1280, height: 900 }, colorScheme: 'dark' }],
  ['site-mobile', 'http://localhost:8090/site.html?s=fixture-co', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }],
]) {
  const ctx = await b.newContext(opts); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type()==='error' && errs.push(m.text()));
  await p.goto(url, { waitUntil: 'networkidle' }); await p.waitForTimeout(400);
  if (name === 'site') { await p.hover('#trends svg', { position: { x: 500, y: 100 } }).catch(()=>{}); }
  await p.screenshot({ path: `/tmp/${name}.png`, fullPage: true });
  console.log(name, errs.length ? errs : 'no errors');
  await ctx.close();
}
await b.close();
