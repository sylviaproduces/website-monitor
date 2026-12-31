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

  const STORE = 'shop.bloomvisuals.tv';
  const BOOKING = /(^|\.)(calendly\.com|cal\.com)$/;
  const WATCH = /(^|\.)(tv\.apple\.com|primevideo\.com|amazon\.com|tubitv\.com|eventbrite\.com|gumroad\.com)$/;
  const SOCIAL = /(^|\.)(instagram\.com|tiktok\.com|facebook\.com|youtube\.com|youtu\.be|vimeo\.com|linkedin\.com|imdb\.com)$/;

  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('a[href], #play-trigger, [data-ga]');
    if (!el) return;
    if (el.id === 'play-trigger') reached.clear();
    if (el.id === 'play-trigger' || el.dataset.ga === 'video') return gtag('event', 'video_play');
    if (el.dataset.ga === 'watch') return gtag('event', 'watch_click');
    if (el.dataset.ga === 'inquiry') return gtag('event', 'generate_lead');
    if (!el.href) return;
    let u;
    try { u = new URL(el.href, location.href); } catch { return; }
    if (u.hostname === STORE) {
      // Tag the link so the store's analytics can tell which site the shopper came from.
      if (!u.searchParams.has('utm_source')) {
        u.searchParams.set('utm_source', host);
        u.searchParams.set('utm_medium', 'referral');
        u.searchParams.set('utm_campaign', 'store-link');
        el.href = u.href;
      }
      gtag('event', 'store_click', { link_url: u.origin + u.pathname, link_domain: u.hostname });
    }
    else if (u.protocol === 'mailto:' || u.protocol === 'tel:' || BOOKING.test(u.hostname)) gtag('event', 'generate_lead');
    else if (WATCH.test(u.hostname)) gtag('event', 'watch_click', { link_url: u.href });
    else if (SOCIAL.test(u.hostname)) gtag('event', 'social_click', { link_url: u.origin, link_domain: u.hostname.replace(/^www\./, '') });
  }, true);

  // A valid form with an email box: with a message box it is an inquiry, otherwise a signup.
  // The movie's signup form (#subscription-form) reports success itself, so it is counted below.
  const sent = new WeakMap();
  document.addEventListener('submit', (e) => {
    const f = e.target;
    const email = f.querySelector('input[type=email]');
    if (!email || !f.checkValidity() || f.querySelector('input[name=website]')?.value) return;
    if (Date.now() - (sent.get(f) || 0) < 5000) return;
    sent.set(f, Date.now());
    if (f.id === 'subscription-form') return gtag('event', 'signup_submit');
    gtag('event', f.querySelector('textarea') ? 'generate_lead' : 'sign_up');
  }, true);

  // Movie signup: count it only when the page shows success, and note failures.
  const watchSignup = () => {
    const form = document.getElementById('subscription-form');
    const note = document.getElementById('subscription-feedback');
    if (!form || !note) return;
    // The form can open from the button, the end of the trailer or a /#join link, so watch the pop-up itself.
    const modal = document.getElementById('subscription-modal');
    if (modal) {
      let open = false;
      const check = () => { if (!modal.hidden && !open) gtag('event', 'signup_open'); open = !modal.hidden; };
      new MutationObserver(check).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
      check();
    }
    let done = false;
    new MutationObserver(() => {
      const now = form.classList.contains('is-submitted');
      if (now && !done && !form.querySelector('input[name=website]')?.value) gtag('event', 'sign_up');
      done = now;
    }).observe(form, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(() => {
      if (!note.hidden && note.classList.contains('is-error')) gtag('event', 'signup_error');
    }).observe(note, { attributes: true, attributeFilter: ['class', 'hidden'] });
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', watchSignup);
  else watchSignup();

  // How far into a YouTube trailer people get, read from the player's own progress messages.
  const reached = new Set();
  let duration = 0;
  const mark = (name) => { if (!reached.has(name)) { reached.add(name); gtag('event', name); } };
  addEventListener('message', (e) => {
    if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin) || !document.getElementById('play-trigger')) return;
    let info;
    try { info = (typeof e.data === 'string' ? JSON.parse(e.data) : e.data).info; } catch { return; }
    if (!info || typeof info !== 'object') return;
    if (info.duration) duration = info.duration;
    if (info.currentTime && duration) {
      for (const p of [25, 50, 75]) if (info.currentTime / duration >= p / 100) mark(`trailer_${p}`);
    }
    if (info.playerState === 0) mark('trailer_complete');
  });

  // Embedded players are cross-origin; a click inside one shows up as the window losing focus.
  const played = new WeakSet();
  addEventListener('blur', () => setTimeout(() => {
    const f = document.activeElement;
    if (document.getElementById('play-trigger')) return; // counted on the play button
    if (f?.tagName === 'IFRAME' && /youtube|vimeo/.test(f.src) && !played.has(f)) {
      played.add(f);
      gtag('event', 'video_play');
    }
  }, 0));
})();
