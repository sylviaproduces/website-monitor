// Local test site with deliberately seeded problems.
// node test/fixture-server.mjs [--day2]   → site on :8080, "external" site on :8081
// --day2 introduces regressions (new broken link, JS error, slow render, layout change).
import http from 'node:http';
import zlib from 'node:zlib';
import { PNG } from 'pngjs';

const day2 = process.argv.includes('--day2');

function png(w, h, seed) {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < p.data.length; i += 4) {
    p.data[i] = (i * seed) % 255; p.data[i + 1] = (i >> 7) % 255; p.data[i + 2] = (i * 7) % 255; p.data[i + 3] = 255;
  }
  return PNG.sync.write(p, { deflateLevel: 1 });
}
const smallPng = png(200, 120, 3);
const hugePng = png(2400, 1600, 13); // noisy → very heavy file, rendered at 300px

const layout = (title, body, { desc = 'A perfectly reasonable description of this page for search engines to show.', extraHead = '' } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>${desc ? `<meta name="description" content="${desc}">` : ''}
<link rel="canonical" href="http://localhost:8080/">${extraHead}
<style>body{font-family:sans-serif;margin:0;padding:16px;max-width:900px} nav a{margin-right:12px;padding:12px 4px;display:inline-block}
.hero{background:${day2 ? '#0a3d62' : '#f3f3f3'};color:${day2 ? '#fff' : '#222'};padding:${day2 ? '120px' : '40px'} 20px;}</style></head>
<body><nav><a href="/">Home</a><a href="/about">About</a><a href="/pricing">Pricing</a><a href="/blog/">Blog</a></nav>${body}
<footer><p>© Fixture Co · <a href="http://127.0.0.1:8081/partner">Partner</a></p></footer></body></html>`;

const pages = {
  '/': () => layout('Fixture Co — Home', `<section class="hero"><h1>Welcome to Fixture Co</h1><p>We make test sites.</p></section>
    <img src="/img/team.png" alt="Our team" width="200" height="120">
    <img src="/img/missing-logo.png" alt="Logo">
    <p>Read our <a href="/blog/post-1">latest post</a> or the <a href="/docs/guide.pdf">PDF guide</a>.</p>
    ${day2 ? '<p><a href="/new-landing">New landing page</a></p><script>for(const t=Date.now();Date.now()-t<1800;);</script>' : ''}`),
  '/about': () => layout('About', `<h1>About us</h1><p style="color:#bbb;background:#fff">Low contrast text is hard to read.</p>
    <img src="/img/hero-huge.png" style="width:300px" alt="">
    <img src="/img/team.png">
    <a href="http://127.0.0.1:8081/gone">Our old partner</a>`, { desc: null }),
  '/pricing': () => layout('Pricing', `<h1>Pricing</h1><div style="width:700px;background:#eef">This wide table overflows on phones.</div>
    <div><button style="width:18px;height:18px">a</button><button style="width:18px;height:18px">b</button><button style="width:18px;height:18px">c</button></div>
    <script>window.analytics.track('pricing')</script>`),
  '/blog/': () => layout('Blog', `<h1>Blog</h1><ul><li><a href="/blog/post-1">Post one</a></li><li><a href="/blog/post-2">Post two (removed)</a></li></ul>`),
  '/blog/post-1': () => layout('Post one', `<h1>Post one</h1><h1>Second h1</h1><p>Content. <a href="/old-page">Old link</a></p>
    ${day2 ? '<script>undefinedFunctionCall()</script>' : ''}`),
  '/orphan': () => layout('Blog', `<h1>Only in the sitemap</h1>`),
  '/private/secret': () => layout('Secret', '<h1>Should not be crawled</h1>')
};
// day 2 links to /new-landing, which doesn't exist → new broken link

http.createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/robots.txt') return res.end('User-agent: *\nDisallow: /private/\nSitemap: http://localhost:8080/sitemap.xml\n');
  if (path === '/sitemap.xml') {
    res.setHeader('content-type', 'application/xml');
    return res.end(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/about', '/orphan'].map((p) => `<url><loc>http://localhost:8080${p}</loc></url>`).join('')}</urlset>`);
  }
  if (path === '/img/team.png') { res.setHeader('content-type', 'image/png'); return res.end(smallPng); }
  if (path === '/img/hero-huge.png') { res.setHeader('content-type', 'image/png'); return res.end(hugePng); }
  if (path === '/docs/guide.pdf') { res.setHeader('content-type', 'application/pdf'); return res.end('%PDF-1.4'); }
  if (pages[path]) {
    const html = pages[path]();
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (/gzip/.test(req.headers['accept-encoding'] || '')) { res.setHeader('content-encoding', 'gzip'); return res.end(zlib.gzipSync(html)); }
    return res.end(html);
  }
  res.statusCode = 404; res.setHeader('content-type', 'text/html'); res.end('<h1>Not found</h1>');
}).listen(8080);

http.createServer((req, res) => {
  if (req.url === '/partner') return res.end('ok');
  res.statusCode = 404; res.end('gone');
}).listen(8081, '127.0.0.1');
console.log(`fixture up (${day2 ? 'day 2' : 'day 1'})`);
