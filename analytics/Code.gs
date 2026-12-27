/** Private analytics dashboard for Sylvia's sites. Deploy as a web app: access "Only myself". */
const SITES = [
  { slug: 'bloom-visuals', name: 'Bloom Visuals', host: 'bloomvisuals.tv' },
  { slug: 'bloom-shop', name: 'Bloom Shop', host: 'shop.bloomvisuals.tv', store: true },
  { slug: 'watch-the-score', name: 'Watch The Score', host: 'watchthescoremovie.com' },
  { slug: 'sylvia-produces', name: 'Sylvia Produces', host: 'sylviaproduces.github.io' }
];
const ALIASES = { 'bloom-visually': 'bloom-visuals' }; // bloomvisually.com redirects to bloomvisuals.tv
const WINS = ['sign_up', 'watch_click', 'generate_lead', 'purchase'];
const MONITOR = 'https://sylviaproduces.github.io/website-monitor/';

function doGet(e) {
  const t = HtmlService.createTemplateFromFile('Dashboard');
  const s = (e && e.parameter && e.parameter.s) || '';
  const slug = ALIASES[s] || s;
  t.boot = JSON.stringify({ slug: SITES.some(x => x.slug === slug) ? slug : SITES[0].slug, sites: SITES }).replace(/</g, '\\u003c');
  return t.evaluate().setTitle('Site analytics').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Run once from the editor. Safe to run again: it reuses properties that already exist. */
function setup() {
  const accounts = AnalyticsAdmin.Accounts.list().accounts || [];
  if (!accounts.length) throw new Error('No Google Analytics account yet. Create one at analytics.google.com first.');
  const streams = [];
  accounts.forEach(a => {
    let token;
    do {
      const page = AnalyticsAdmin.Properties.list({ filter: 'parent:' + a.name, pageSize: 200, pageToken: token });
      (page.properties || []).forEach(p => {
        (AnalyticsAdmin.Properties.DataStreams.list(p.name).dataStreams || []).forEach(d => {
          if (d.webStreamData) streams.push({ property: p.name, uri: d.webStreamData.defaultUri || '', id: d.webStreamData.measurementId });
        });
      });
      token = page.nextPageToken;
    } while (token);
  });
  const ids = {};
  SITES.forEach(site => {
    let found = streams.filter(s => s.uri.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] === site.host)[0];
    if (!found) {
      const p = AnalyticsAdmin.Properties.create({ parent: accounts[0].name, displayName: site.name, timeZone: 'America/Los_Angeles', currencyCode: 'USD' });
      const d = AnalyticsAdmin.Properties.DataStreams.create({ type: 'WEB_DATA_STREAM', displayName: site.name, webStreamData: { defaultUri: 'https://' + site.host } }, p.name);
      found = { property: p.name, id: d.webStreamData.measurementId };
    }
    WINS.forEach(name => {
      try { AnalyticsAdmin.Properties.KeyEvents.create({ eventName: name, countingMethod: 'ONCE_PER_EVENT' }, found.property); }
      catch (err) { Logger.log(site.name + ' key event ' + name + ': ' + err.message); }
    });
    try { AnalyticsAdmin.Properties.updateDataRetentionSettings({ eventDataRetention: 'FOURTEEN_MONTHS' }, found.property + '/dataRetentionSettings', { updateMask: 'eventDataRetention' }); }
    catch (err) { Logger.log(site.name + ' retention: ' + err.message); }
    PropertiesService.getScriptProperties().setProperty(site.slug, found.property);
    ids[site.host] = found.id;
  });
  Logger.log('Paste these into track.js:\n' + JSON.stringify(ids, null, 2));
}

function getReport(slug, days) {
  const site = SITES.filter(s => s.slug === slug)[0];
  days = [7, 28, 90].indexOf(days) >= 0 ? days : 28;
  if (!site) throw new Error('Unknown site');
  const property = PropertiesService.getScriptProperties().getProperty(slug);
  if (!property) throw new Error('Run setup() in the Apps Script editor first.');
  const cache = CacheService.getUserCache();
  const key = slug + ':' + days;
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);

  const cur = { startDate: days + 'daysAgo', endDate: 'yesterday' };
  const prev = { startDate: (days * 2) + 'daysAgo', endDate: (days + 1) + 'daysAgo' };
  const inList = names => ({ filter: { fieldName: 'eventName', inListFilter: { values: names } } });

  // Rows come back as [dimension..., metric as number...].
  const q = (dims, mets, opt) => {
    opt = opt || {};
    const req = {
      dateRanges: [opt.range || cur],
      dimensions: dims.map(name => ({ name: name })),
      metrics: mets.map(name => ({ name: name })),
      limit: opt.limit || 500
    };
    if (opt.events) req.dimensionFilter = inList(opt.events);
    if (dims.length && dims[0] !== 'date') req.orderBys = [{ metric: { metricName: mets[0] }, desc: true }];
    return (AnalyticsData.Properties.runReport(req, property).rows || []).map(r =>
      (r.dimensionValues || []).map(v => v.value).concat(r.metricValues.map(v => Number(v.value))));
  };

  const totals = range => {
    const m = q([], ['activeUsers', 'newUsers', 'sessions', 'engagementRate', 'userEngagementDuration', 'screenPageViews'], { range: range })[0] || [0, 0, 0, 0, 0, 0];
    const wins = (q([], ['eventCount'], { range: range, events: WINS })[0] || [0])[0];
    const winSessions = (q([], ['sessions'], { range: range, events: WINS })[0] || [0])[0];
    return { users: m[0], newUsers: m[1], sessions: m[2], engagementRate: m[3], avgTime: m[0] ? m[4] / m[0] : 0, views: m[5], wins: wins, winSessions: winSessions };
  };

  // Sessions per value of a dimension, joined with the sessions that had a win.
  const withWins = (dim, limit) => {
    const won = {};
    q([dim], ['sessions'], { events: WINS }).forEach(r => { won[r[0]] = r[1]; });
    return q([dim], ['sessions', 'engagementRate'], { limit: limit || 10 }).map(r => ({ name: r[0], sessions: r[1], engRate: r[2], wins: won[r[0]] || 0 }));
  };

  const series = (range, offset) => {
    const users = {}, wins = {};
    q(['date'], ['activeUsers'], { range: range }).forEach(r => { users[r[0]] = r[1]; });
    q(['date'], ['eventCount'], { range: range, events: WINS }).forEach(r => { wins[r[0]] = r[1]; });
    const out = [];
    for (let i = days + offset; i > offset; i--) {
      const d = Utilities.formatDate(new Date(Date.now() - i * 864e5), 'America/Los_Angeles', 'yyyyMMdd');
      out.push({ date: d, users: users[d] || 0, wins: wins[d] || 0 });
    }
    return out;
  };

  // Sales figures, for online stores only.
  const storeReport = () => {
    const sales = range => q([], ['purchaseRevenue', 'ecommercePurchases'], { range: range })[0] || [0, 0];
    const now = sales(cur), before = sales(prev);
    const reached = name => (q([], ['sessions'], { events: [name] })[0] || [0])[0];
    return {
      revenue: now[0], orders: now[1], prevRevenue: before[0], prevOrders: before[1],
      steps: [['Viewed a product', 'view_item'], ['Added to cart', 'add_to_cart'], ['Started checkout', 'begin_checkout'], ['Bought', 'purchase']]
        .map(s => ({ name: s[0], v: reached(s[1]) })),
      products: q(['itemName'], ['itemsViewed', 'itemsAddedToCart', 'itemsPurchased', 'itemRevenue'], { limit: 10 })
        .map(r => ({ name: r[0], views: r[1], carts: r[2], sold: r[3], revenue: r[4] }))
    };
  };

  const byEvent = {};
  q(['eventName'], ['eventCount']).forEach(r => { byEvent[r[0]] = r[1]; });
  const scrolls = {}, plays = {};
  q(['pagePath'], ['eventCount'], { events: ['scroll'] }).forEach(r => { scrolls[r[0]] = r[1]; });
  q(['pagePath'], ['eventCount'], { events: ['video_play', 'video_start'] }).forEach(r => { plays[r[0]] = r[1]; });
  const totalNow = totals(cur);

  const report = {
    cur: totalNow,
    prev: totals(prev),
    daily: series(cur, 0),
    prevDaily: series(prev, days),
    funnel: {
      visits: totalNow.sessions,
      engaged: (q([], ['engagedSessions'])[0] || [0])[0],
      intent: (q([], ['sessions'], { events: ['video_play', 'video_start', 'social_click', 'add_to_cart'].concat(WINS) })[0] || [0])[0],
      wins: totalNow.winSessions
    },
    winTypes: WINS.filter(n => n !== 'purchase' || site.store).map(n => ({ name: n, count: byEvent[n] || 0 })),
    channels: withWins('sessionDefaultChannelGroup'),
    sources: withWins('sessionSourceMedium'),
    campaigns: withWins('sessionCampaignName').filter(c => !/^\(/.test(c.name)),
    landing: withWins('landingPage'),
    devices: withWins('deviceCategory'),
    countries: withWins('country', 8),
    cities: withWins('city', 8),
    visitorTypes: withWins('newVsReturning'),
    pages: q(['pagePath'], ['screenPageViews', 'userEngagementDuration', 'activeUsers'], { limit: 10 }).map(r =>
      ({ name: r[0], views: r[1], avgTime: r[3] ? r[2] / r[3] : 0, readRate: r[1] ? Math.min(1, (scrolls[r[0]] || 0) / r[1]) : 0, plays: plays[r[0]] || 0 })),
    heat: q(['dayOfWeek', 'hour'], ['sessions']).map(r => ({ d: Number(r[0]), h: Number(r[1]), sessions: r[2] })),
    store: site.store ? storeReport() : null,
    health: siteHealth(slug),
    updated: new Date().toISOString()
  };
  try { cache.put(key, JSON.stringify(report), 3600); } catch (err) { Logger.log(err.message); }
  return report;
}

/** Health score from the public website monitor, if available. */
function siteHealth(slug) {
  try {
    const res = UrlFetchApp.fetch(MONITOR + 'data/sites/' + slug + '/report.json', { muteHttpExceptions: true });
    return res.getResponseCode() === 200 ? JSON.parse(res.getContentText()).summary.health : null;
  } catch (err) { return null; }
}
