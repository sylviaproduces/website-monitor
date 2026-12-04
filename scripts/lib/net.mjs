import tls from 'node:tls';
import { UA, pool } from './util.mjs';

async function fetchWithTimeout(url, opts = {}, ms = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { redirect: 'follow', ...opts, signal: ctrl.signal, headers: { 'user-agent': UA, ...(opts.headers || {}) } });
  } finally {
    clearTimeout(t);
  }
}

/** Per-run availability probe of the homepage (not a substitute for minute-level uptime monitoring). */
export async function checkUptime(siteUrl) {
  const start = performance.now();
  const out = { ok: false, status: null, responseMs: null, httpsRedirect: null, error: null };
  try {
    const res = await fetchWithTimeout(siteUrl, {}, 30000);
    out.responseMs = Math.round(performance.now() - start);
    out.status = res.status;
    out.ok = res.ok;
    await res.arrayBuffer().catch(() => {});
  } catch (e) {
    out.error = e.name === 'AbortError' ? 'Timed out after 30s' : String(e.cause?.code || e.message);
  }
  const u = new URL(siteUrl);
  if (u.protocol === 'https:') {
    try {
      const res = await fetchWithTimeout(`http://${u.host}${u.pathname}`, { redirect: 'manual' }, 10000);
      const loc = res.headers.get('location') || '';
      out.httpsRedirect = res.status >= 300 && res.status < 400 && loc.startsWith('https://');
    } catch {
      out.httpsRedirect = null; // port 80 closed — not necessarily a problem
    }
  }
  return out;
}

export function checkSsl(siteUrl) {
  const u = new URL(siteUrl);
  if (u.protocol !== 'https:') return Promise.resolve({ applicable: false, valid: false, error: 'Site is not served over HTTPS' });
  return new Promise((resolve) => {
    const sock = tls.connect({ host: u.hostname, port: Number(u.port) || 443, servername: u.hostname, timeout: 15000 }, () => {
      const cert = sock.getPeerCertificate();
      const validTo = cert?.valid_to ? new Date(cert.valid_to) : null;
      resolve({
        applicable: true,
        valid: sock.authorized,
        error: sock.authorized ? null : String(sock.authorizationError),
        validTo: validTo?.toISOString() ?? null,
        daysRemaining: validTo ? Math.floor((validTo - Date.now()) / 86400000) : null,
        issuer: cert?.issuer?.O || cert?.issuer?.CN || null
      });
      sock.end();
    });
    sock.on('error', (e) => resolve({ applicable: true, valid: false, error: e.message }));
    sock.on('timeout', () => { sock.destroy(); resolve({ applicable: true, valid: false, error: 'TLS handshake timed out' }); });
  });
}

/** Minimal robots.txt parser: Disallow/Allow rules in the `User-agent: *` group. */
export async function loadRobots(origin) {
  try {
    const res = await fetchWithTimeout(`${origin}/robots.txt`, {}, 10000);
    if (!res.ok) return { found: false, allowed: () => true, sitemaps: [] };
    const text = await res.text();
    const rules = [];
    const sitemaps = [];
    let applies = false;
    for (const line of text.split(/\r?\n/)) {
      const [k, ...rest] = line.replace(/#.*/, '').split(':');
      const key = k.trim().toLowerCase();
      const val = rest.join(':').trim();
      if (key === 'user-agent') applies = val === '*';
      else if (key === 'sitemap' && val) sitemaps.push(val);
      else if (applies && (key === 'disallow' || key === 'allow') && val) rules.push({ allow: key === 'allow', path: val });
    }
    const toRe = (p) => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    const compiled = rules.map((r) => ({ ...r, re: toRe(r.path), len: r.path.length }));
    return {
      found: true,
      sitemaps,
      allowed(url) {
        const p = new URL(url).pathname + new URL(url).search;
        const hits = compiled.filter((r) => r.re.test(p)).sort((a, b) => b.len - a.len);
        return hits.length ? hits[0].allow : true;
      }
    };
  } catch {
    return { found: false, allowed: () => true, sitemaps: [] };
  }
}

/** Reads sitemap(s), following one level of sitemap indexes. */
export async function loadSitemap(origin, hinted = []) {
  const candidates = hinted.length ? hinted : [`${origin}/sitemap.xml`];
  const urls = new Set();
  let found = false;
  const read = async (url, depth) => {
    try {
      const res = await fetchWithTimeout(url, {}, 15000);
      if (!res.ok) return;
      const xml = await res.text();
      if (!/<(urlset|sitemapindex)/i.test(xml)) return;
      found = true;
      const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
      if (/<sitemapindex/i.test(xml) && depth < 1) await pool(locs.slice(0, 20), 4, (l) => read(l, depth + 1));
      else locs.forEach((l) => urls.add(l));
    } catch {}
  };
  for (const c of candidates) await read(c, 0);
  return { found, urls: [...urls] };
}

const UNKNOWN_STATUSES = new Set([401, 403, 429, 999]); // auth walls, bot blocks, rate limits — not proof a link is dead

/** Checks a list of URLs. Returns Map(url -> {status, ok, error, unverified}). */
export async function checkLinks(urls, concurrency = 8) {
  const results = new Map();
  await pool(urls, concurrency, async (url) => {
    let r = { status: null, ok: false, error: null, unverified: false };
    for (const method of ['HEAD', 'GET']) {
      try {
        const res = await fetchWithTimeout(url, { method }, 15000);
        r = { status: res.status, ok: res.ok, error: null, unverified: UNKNOWN_STATUSES.has(res.status) };
        if (method === 'GET') res.body?.cancel().catch(() => {});
        if (res.ok || ![405, 403, 404, 400, 501].includes(res.status)) break; // some servers reject HEAD
      } catch (e) {
        r = { status: null, ok: false, error: e.name === 'AbortError' ? 'Timed out' : String(e.cause?.code || e.message), unverified: false };
      }
    }
    results.set(url, r);
  });
  return results;
}
