import { type BannerTexts, type ConsentRegion, STRICT_REGIONS } from './shared.js'

/** What `/analytics.js` is built from: the settings, as the page needs them. */
export interface ScriptSettings {
  /** The container, or none: consent and `dataLayer` still work. */
  readonly gtm: string | null
  readonly banner: boolean
  readonly record: boolean
  readonly region: ConsentRegion
  /** Changes with the texts: a choice made for an older banner is asked again. */
  readonly version: string
  /** Per language (`en`, `th`, …), picked by `<html lang>`. */
  readonly texts: Readonly<Record<string, BannerTexts>>
  /** Where the API is, e.g. `/api/cms`, for recording choices. */
  readonly api: string
  /** GA4 is connected: the server sends purchases, so the shop's page doesn't. */
  readonly serverPurchase?: boolean
  /** Views are counted (ADR-0079): elements with `data-easy-view` send a beacon. */
  readonly views?: boolean
  /**
   * Reading time (ADR-0080), with views: idle after `idle` seconds without a scroll, mouse move,
   * key or touch; at most `max` seconds an opening.
   */
  readonly time?: { readonly idle: number; readonly max: number }
  /**
   * Who reads (ADR-0081), with views: the page's first view says where the visitor came from,
   * the referrer's host or the link's `utm_source`, unless they came from this site.
   */
  readonly entry?: boolean
  /**
   * Pages that aren't content are counted too (ADR-0081): a page with no `data-easy-view` a
   * second after it loads, or after the URL changes, sends a beacon without its path.
   */
  readonly pages?: boolean
}

/** JSON inside a <script>: `<` can't end the element. */
const embed = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

/**
 * The page's script: Consent Mode defaults first, the stored choice or the banner, then Google
 * Tag Manager. In the admin's preview frame or a `?preview=` page it only defines no-op helpers,
 * so editors' visits never reach the site's analytics.
 */
export function analyticsScript(settings: ScriptSettings): string {
  return `/* Easy CMS analytics and consent (@easy-cms/plugin-analytics) */
(function () {
  var C = ${embed(settings)};
  var REGIONS = ${embed(STRICT_REGIONS)};
  var w = window, d = document;
  var noop = function () {};
  if (w.easyConsent) return;
  if (w.parent !== w || /[?&]preview=/.test(location.search)) {
    w.easyConsent = { get: function () { return null }, set: noop, open: noop };
    w.easyAnalytics = { track: noop, view: noop };
    return;
  }
  w.dataLayer = w.dataLayer || [];
  function gtag() { w.dataLayer.push(arguments) }
  if (!w.gtag) w.gtag = gtag;

  var KEY = 'easy_consent';
  var DENY = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' };
  var GRANT = { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' };
  function extend(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o }
  if (C.region === 'eea-th') {
    gtag('consent', 'default', extend(DENY, { region: REGIONS, wait_for_update: 500 }));
    gtag('consent', 'default', GRANT);
  } else {
    gtag('consent', 'default', extend(DENY, { wait_for_update: 500 }));
  }
  gtag('set', 'ads_data_redaction', true);

  function read() {
    var m = d.cookie.match(/(?:^|; )easy_consent=([^;]*)/);
    if (!m) return null;
    try { var v = JSON.parse(decodeURIComponent(m[1])); return v && v.v === C.version ? v : null } catch (e) { return null }
  }
  function apply(c) {
    var g = function (on) { return on ? 'granted' : 'denied' };
    gtag('consent', 'update', {
      analytics_storage: g(c.a), ad_storage: g(c.m), ad_user_data: g(c.m), ad_personalization: g(c.m)
    });
    w.dataLayer.push({ event: 'easy_consent', consent: { analytics: !!c.a, marketing: !!c.m } });
  }
  function uid() {
    if (w.crypto && w.crypto.randomUUID) return w.crypto.randomUUID();
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  var stored = read();
  function set(choice) {
    var c = { v: C.version, id: (stored && stored.id) || uid(), a: choice.analytics ? 1 : 0, m: choice.marketing ? 1 : 0, t: Date.now() };
    stored = c;
    d.cookie = KEY + '=' + encodeURIComponent(JSON.stringify(c)) + '; Max-Age=' + 365 * 86400 +
      '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    apply(c);
    if (C.record && w.fetch) {
      try {
        w.fetch(C.api + '/analytics/consent', {
          // No cookies: a record names no one, and a signed-in visitor's session would need a CSRF token.
          method: 'POST', keepalive: true, credentials: 'omit', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: c.id, analytics: !!c.a, marketing: !!c.m, version: c.v })
        }).catch(noop);
      } catch (e) {}
    }
    close();
  }
  if (stored) apply(stored);

  w.easyConsent = {
    get: function () { return stored ? { analytics: !!stored.a, marketing: !!stored.m } : null },
    set: set,
    open: function () { show(true) }
  };
  w.easyAnalytics = {
    serverPurchase: !!C.serverPurchase,
    track: function (event, params) { w.dataLayer.push(extend({ event: event }, params || {})) },
    view: view
  };

  // Views (ADR-0079): no cookie and nothing that names the visitor, so no consent to wait for.
  // Not counted: automated browsers, and people signed in to the admin on this site.
  var lastView = '', lastAt = 0, entered = false;
  // The page's first view: an entry, unless the visitor came from another page of this site.
  function entry(body) {
    if (!C.entry || entered) return body;
    entered = true;
    var host = '', utm = '';
    try { host = d.referrer ? new URL(d.referrer).hostname.toLowerCase() : '' } catch (e) { return body }
    try { utm = new URLSearchParams(location.search).get('utm_source') || '' } catch (e) {}
    if (host === location.hostname.toLowerCase()) {
      if (!utm) return body;
      host = '';
    }
    body.e = 1;
    if (host) body.r = host.slice(0, 100);
    if (utm) body.u = utm.slice(0, 40);
    return body;
  }
  function view(collection, id, locale) {
    if (!C.views || !collection || id === undefined || id === null || id === '') return;
    if (w.navigator && w.navigator.webdriver) return;
    if (/(?:^|; )ecms-csrf=/.test(d.cookie)) return;
    var key = collection + ':' + id + ':' + (locale || '');
    if (key === lastView && Date.now() - lastAt < 2000) return;
    lastView = key; lastAt = Date.now();
    if (!w.fetch) return;
    startReading(collection, String(id), locale || '');
    try {
      w.fetch(C.api + '/analytics/view', {
        // text/plain: a simple request, no CORS preflight; no cookies, nothing to tie it to a person.
        method: 'POST', keepalive: true, credentials: 'omit', headers: { 'content-type': 'text/plain' },
        body: JSON.stringify(entry(locale ? { c: collection, id: String(id), l: locale } : { c: collection, id: String(id) }))
      }).catch(noop);
    } catch (e) {}
  }
  // Reading time (ADR-0080): seconds the page is shown and its reader active, sent when the page
  // is hidden or left, when another document is shown, and every two minutes.
  var T = C.time, reading = null, activeAt = 0, tickAt = 0;
  function now() { return Date.now() }
  function post(path, body) {
    try {
      w.fetch(C.api + path, {
        method: 'POST', keepalive: true, credentials: 'omit', headers: { 'content-type': 'text/plain' },
        body: JSON.stringify(body)
      }).catch(noop);
    } catch (e) {}
  }
  function startReading(c, id, l) {
    if (!T) return;
    if (reading && reading.c === c && reading.id === id && reading.l === l) return;
    send();
    reading = { c: c, id: id, l: l, ms: 0, sent: 0, first: true, at: now() };
    activeAt = tickAt = now();
  }
  // Each second, and as the page is hidden or left (\`leaving\`: the second up to then counts).
  function tick(leaving) {
    var t = now(), passed = Math.min(t - tickAt, 5000);
    tickAt = t;
    if (!reading || (!leaving && d.visibilityState === 'hidden') || t - activeAt > T.idle * 1000) return;
    reading.ms = Math.min(reading.ms + passed, (T.max - reading.sent) * 1000);
    if (t - reading.at >= 120000) send();
  }
  function send() {
    if (!reading) return;
    reading.at = now();
    var s = Math.min(Math.floor(reading.ms / 1000), 120);
    if (s < 1) return;
    reading.ms -= s * 1000;
    reading.sent += s;
    var body = { c: reading.c, id: reading.id, s: s };
    if (reading.l) body.l = reading.l;
    if (reading.first) body.f = 1;
    reading.first = false;
    post('/analytics/time', body);
  }
  if (C.views && T) {
    var active = function () {
      // Back after a pause: the pause isn't reading.
      if (now() - activeAt > T.idle * 1000) tickAt = now();
      activeAt = now();
    };
    var events = ['scroll', 'mousemove', 'keydown', 'pointerdown', 'touchstart', 'wheel'];
    for (var k = 0; k < events.length; k++) w.addEventListener(events[k], active, { passive: true, capture: true });
    d.addEventListener('visibilitychange', function () {
      if (d.visibilityState === 'hidden') { tick(true); send() }
      else { tickAt = now(); active() }
    });
    w.addEventListener('pagehide', function () { tick(true); send() });
    w.setInterval(function () { tick(false) }, 1000);
  }

  // Other pages (ADR-0081): a second after the page loads or its URL changes (a client-side
  // navigation), a page without data-easy-view is counted, its language but not its path.
  var pageUrl = null, pageTimer = 0;
  function pageView() {
    if (w.navigator && w.navigator.webdriver) return;
    if (/(?:^|; )ecms-csrf=/.test(d.cookie)) return;
    if (!w.fetch || d.querySelector('[data-easy-view]')) return;
    var body = { p: 1 }, lang = d.documentElement.lang;
    if (lang) body.l = lang.slice(0, 35);
    post('/analytics/view', entry(body));
  }
  // The URL without its #hash: a jump inside the page is the same page.
  function urlChanged() {
    var url = location.pathname + location.search;
    if (url === pageUrl) return;
    pageUrl = url;
    if (!C.pages) return;
    w.clearTimeout(pageTimer);
    pageTimer = w.setTimeout(pageView, 1000);
  }

  // <span hidden data-easy-view="posts:42" data-easy-view-locale="th">: on load, and when a
  // client-side navigation adds one or changes its document.
  function scan() {
    var els = d.querySelectorAll('[data-easy-view]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i], v = el.getAttribute('data-easy-view') || '', l = el.getAttribute('data-easy-view-locale') || '';
      if (el.__easyView === v + '|' + l) continue;
      el.__easyView = v + '|' + l;
      var at = v.indexOf(':');
      if (at > 0) view(v.slice(0, at), v.slice(at + 1), l);
    }
  }
  if (C.views || C.pages) {
    // No patching of history: a client-side navigation changes the page, which the observer sees,
    // and back and forward send popstate.
    var changed = function () { scan(); urlChanged() };
    var watch = function () {
      changed();
      if (w.MutationObserver) new MutationObserver(changed).observe(d.documentElement, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['data-easy-view', 'data-easy-view-locale']
      });
      w.addEventListener('popstate', changed);
    };
    if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', watch);
    else watch();
  }

  if (C.gtm) {
    w.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    var s = d.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(C.gtm);
    (d.head || d.documentElement).appendChild(s);
  }

  var host = null;
  function close() { if (host) { host.remove(); host = null } }
  function texts() {
    var lang = (d.documentElement.lang || 'en').toLowerCase().split('-')[0];
    return C.texts[lang] || C.texts.en;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) }
  function show(detailed) {
    if (!C.banner) return;
    close();
    var t = texts();
    host = d.createElement('div');
    host.setAttribute('data-easy-consent-banner', '');
    var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    var on = stored || { a: 0, m: 0 };
    var row = function (name, title, text, checked, disabled) {
      return '<label class="row"><input type="checkbox" name="' + name + '"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') +
        '><span><b>' + esc(title) + '</b><small>' + esc(text) + '</small></span></label>';
    };
    root.innerHTML = '<style>' + CSS + '</style>' +
      '<section role="dialog" aria-modal="false" aria-labelledby="t" lang="' + esc(d.documentElement.lang || 'en') + '">' +
      '<h2 id="t">' + esc(t.title) + '</h2><p>' + esc(t.text) +
      (t.privacy ? ' <a href="' + esc(t.privacy) + '">' + esc(t.privacyLabel) + '</a>' : '') + '</p>' +
      '<form' + (detailed ? '' : ' hidden') + '>' +
      row('necessary', t.necessary, t.necessaryText, true, true) +
      row('analytics', t.analytics, t.analyticsText, on.a, false) +
      row('marketing', t.marketing, t.marketingText, on.m, false) + '</form>' +
      '<div class="actions"><button type="button" data-a="reject">' + esc(t.reject) + '</button>' +
      '<button type="button" data-a="accept">' + esc(t.accept) + '</button>' +
      '<button type="button" data-a="' + (detailed ? 'save' : 'settings') + '" class="link">' + esc(detailed ? t.save : t.settings) + '</button></div></section>';
    root.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      var a = b.getAttribute('data-a');
      if (a === 'accept') set({ analytics: true, marketing: true });
      else if (a === 'reject') set({ analytics: false, marketing: false });
      else if (a === 'settings') show(true);
      else if (a === 'save') {
        var f = root.querySelector('form');
        set({ analytics: f.analytics.checked, marketing: f.marketing.checked });
      }
    });
    d.body.appendChild(host);
    var first = root.querySelector('button');
    if (detailed && first) first.focus();
  }
  var CSS = ':host{all:initial}section{position:fixed;z-index:2147483000;left:16px;right:16px;bottom:16px;max-width:560px;margin:0 auto;' +
    'box-sizing:border-box;padding:20px;border-radius:12px;background:var(--easy-consent-bg,#fff);color:var(--easy-consent-fg,#1a1a1a);' +
    'box-shadow:0 8px 32px rgba(0,0,0,.18);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    'h2{margin:0 0 6px;font-size:17px}p{margin:0 0 14px}a{color:inherit}form{display:grid;gap:10px;margin:0 0 14px}form[hidden]{display:none}' +
    '.row{display:flex;gap:10px;align-items:flex-start;cursor:pointer}.row input{margin-top:4px}.row span{display:grid}.row small{opacity:.75;font-size:13px}' +
    '.actions{display:flex;flex-wrap:wrap;gap:8px}button{font:inherit;min-height:44px;padding:0 16px;border-radius:8px;cursor:pointer;' +
    'border:1px solid var(--easy-consent-accent,#2f6f5e);background:var(--easy-consent-accent,#2f6f5e);color:#fff;flex:1 1 140px}' +
    'button.link{flex:0 0 auto;border-color:transparent;background:transparent;color:inherit;text-decoration:underline}' +
    'button:focus-visible{outline:3px solid var(--easy-consent-accent,#2f6f5e);outline-offset:2px}' +
    '@media (prefers-color-scheme:dark){section{background:var(--easy-consent-bg,#1f2421);color:var(--easy-consent-fg,#f1f1f1)}}';

  // A form of @easy-cms/plugin-form-builder sent: a lead, named by the form's slug.
  d.addEventListener('easy-form:submitted', function (e) {
    var form = e.target && e.target.getAttribute ? e.target.getAttribute('form') : null;
    w.dataLayer.push({ event: 'generate_lead', form_id: form || undefined });
  });
  d.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-easy-consent]') : null;
    if (!el) return;
    e.preventDefault();
    show(true);
  });
  if (!stored && C.banner) {
    if (d.body) show(false);
    else d.addEventListener('DOMContentLoaded', function () { show(false) });
  }
})();
`
}
