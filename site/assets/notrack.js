// Adds ?notrack=1 to links to our own sites, so clicking through from the monitor
// doesn't count as a visitor (see track.js). The Shopify store is left alone.
const TRACKED = ['bloomvisuals.tv', 'bloomvisually.com', 'watchthescoremovie.com', 'sylviaproduces.github.io'];

export function noTrack(href) {
  let u;
  try { u = new URL(href); } catch { return href; }
  const host = u.hostname.replace(/^www\./, '');
  if (!/^https?:$/.test(u.protocol) || !TRACKED.includes(host) || u.searchParams.has('notrack')) return href;
  if (u.pathname.startsWith('/website-monitor')) return href;
  u.search += (u.search ? '&' : '?') + 'notrack=1';
  return u.href;
}
