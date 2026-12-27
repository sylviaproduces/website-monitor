/* One Google Analytics 4 tag for all sites. Add to each page:
 * <script async src="https://sylviaproduces.github.io/website-monitor/assets/track.js"></script> */
(() => {
  // Google Analytics measurement IDs. They are public by design.
  const IDS = {
    'bloomvisuals.tv': 'G-F9CH5N5S2J',
    'watchthescoremovie.com': 'G-DKYT8E7T4W',
    'sylviaproduces.github.io': 'G-XNXNLBKQ5C'
  };
  const host = location.hostname.replace(/^www\./, '');
  const id = IDS[host];

  // Visit any page with ?notrack=1 once to stop counting your own browser (?notrack=0 undoes it).
  let mine = false;
  try {
    const q = new URLSearchParams(location.search).get('notrack');
    if (q === '1') localStorage.setItem('notrack', '1');
    if (q === '0') localStorage.removeItem('notrack');
    mine = localStorage.getItem('notrack') === '1';
  } catch {}
  // Skip the website monitor's own automated checks, so they don't count as visitors.
  const bot = navigator.webdriver || /Headless|Lighthouse/i.test(navigator.userAgent);
  if (!id || mine || bot || location.pathname.startsWith('/website-monitor')) return;

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('js', new Date());
  gtag('config', id, { allow_google_signals: false });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.append(s);

  const BOOKING = /(^|\.)(calendly\.com|cal\.com)$/;
  const WATCH = /(^|\.)(tv\.apple\.com|primevideo\.com|amazon\.com|tubitv\.com|eventbrite\.com|gumroad\.com)$/;
  const SOCIAL = /(^|\.)(instagram\.com|tiktok\.com|facebook\.com|youtube\.com|youtu\.be|vimeo\.com|linkedin\.com|imdb\.com)$/;

  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('a[href], #play-trigger, [data-ga]');
    if (!el) return;
    if (el.id === 'play-trigger' || el.dataset.ga === 'video') return gtag('event', 'video_play');
    if (el.dataset.ga === 'watch') return gtag('event', 'watch_click');
    if (el.dataset.ga === 'inquiry') return gtag('event', 'generate_lead');
    if (!el.href) return;
    let u;
    try { u = new URL(el.href, location.href); } catch { return; }
    if (u.protocol === 'mailto:' || u.protocol === 'tel:' || BOOKING.test(u.hostname)) gtag('event', 'generate_lead');
    else if (WATCH.test(u.hostname)) gtag('event', 'watch_click', { link_url: u.href });
    else if (SOCIAL.test(u.hostname)) gtag('event', 'social_click', { link_url: u.origin });
  }, true);

  // A valid form with an email box: with a message box it is an inquiry, otherwise a signup.
  const sent = new WeakMap();
  document.addEventListener('submit', (e) => {
    const f = e.target;
    const email = f.querySelector('input[type=email]');
    if (!email || !f.checkValidity() || f.querySelector('input[name=website]')?.value) return;
    if (Date.now() - (sent.get(f) || 0) < 5000) return;
    sent.set(f, Date.now());
    gtag('event', f.querySelector('textarea') ? 'generate_lead' : 'sign_up');
  }, true);

  // Embedded players are cross-origin; a click inside one shows up as the window losing focus.
  const played = new WeakSet();
  addEventListener('blur', () => setTimeout(() => {
    const f = document.activeElement;
    if (f?.tagName === 'IFRAME' && /youtube|vimeo/.test(f.src) && !played.has(f)) {
      played.add(f);
      gtag('event', 'video_play');
    }
  }, 0));
})();
