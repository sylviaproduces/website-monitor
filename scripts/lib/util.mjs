export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 SiteChecker/1.0';

/** Run `fn` over `items` with at most `n` in flight. */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

export function normalizeUrl(href, base) {
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}

/** Keyed collector: the same issue on many pages becomes one entry with a page list. */
export class IssueBag {
  constructor(maxPagesPerIssue = 25) {
    this.map = new Map();
    this.max = maxPagesPerIssue;
  }
  add(key, data, page) {
    let e = this.map.get(key);
    if (!e) {
      e = { ...data, foundOn: [], occurrences: 0 };
      this.map.set(key, e);
    }
    e.occurrences++;
    if (page && !e.foundOn.includes(page) && e.foundOn.length < this.max) e.foundOn.push(page);
    return e;
  }
  list() {
    return [...this.map.values()];
  }
}

export const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

/** Stable short file key for a page URL, e.g. "/blog/post-1?x=2" -> "blog-post-1-x-2". */
export function pageKey(url) {
  const u = new URL(url);
  const k = (u.pathname + u.search).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);
  return k || 'home';
}
