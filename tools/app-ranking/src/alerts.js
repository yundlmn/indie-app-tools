// Rank alerts: browser push notifications when the app's rank changes, sent by
// the site (functions/api/alerts/) even with the page closed. The push
// subscription is the only identity: no account, no email.
import { lang, t } from '../../shared/i18n.js';
import { countryName, flag } from '../../shared/appstore/countries.js';

const $ = (s) => document.querySelector(s);
const API = '/api/alerts';
const SW = '/app-ranking/alerts-sw.js';

let key = null; // VAPID public key; null = alerts aren't available on this site
let watches = [];
let current = null; // () => what the page shows: { app, country, genre, chart, genreName }
let open = null; // (watch) => opens that chart in the page

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// iPhone and iPad only get push in a web app added to the home screen.
const needsHomeScreen = () =>
  !supported() && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

async function post(action, body) {
  const res = await fetch(`${API}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { code: data.error });
  return data;
}

async function subscription() {
  const reg = await navigator.serviceWorker.getRegistration(SW);
  return reg ? reg.pushManager.getSubscription() : null;
}

const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function initAlerts(opts) {
  ({ current, open } = opts);
  $('#alert-btn').addEventListener('click', onButton);
  $('#alerts-stop-all').addEventListener('click', () => stop(null));
  if (!supported() && !needsHomeScreen()) return;
  try {
    const res = await fetch(`${API}/key`);
    if (!res.ok) return; // not set up on this deployment
    key = (await res.json()).key;
  } catch {
    return;
  }
  if (supported()) {
    // Registered ahead of the click, so subscribing happens right in the click.
    navigator.serviceWorker.register(SW, { scope: '/app-ranking/' }).catch(() => {});
    const sub = await subscription().catch(() => null);
    if (sub) {
      try {
        watches = (await post('list', { endpoint: sub.endpoint })).watches;
      } catch {}
    }
  }
  renderList();
  refreshAlerts();
}

const sameChart = (w, c) => w.country === c.country && w.genre === c.genre && w.chart === c.chart;
const describe = (w) =>
  t('rank.where', { genre: w.genre === 'all' ? t('rank.allAppsTitle') : w.genreName, chart: t(`rank.chart.${w.chart}`), country: `${flag(w.country)} ${countryName(w.country)}` });

// Updates the button for the chart on screen; called whenever it changes.
export function refreshAlerts(note = '') {
  const btn = $('#alert-btn');
  const c = current?.();
  if (!key || !c?.app) {
    btn.hidden = true;
    $('#alert-note').hidden = true;
    return;
  }
  const w = watches.find((x) => x.app === c.app);
  btn.hidden = false;
  btn.textContent = !w ? t('alerts.notify') : sameChart(w, c) ? t('alerts.stop') : t('alerts.move');
  btn.classList.toggle('is-on', !!w && sameChart(w, c));
  const text = note || (w ? t('alerts.on', { where: describe(w) }) : t('alerts.hint', { n: c.store === 'play' ? 200 : 100 }));
  $('#alert-note').textContent = text;
  $('#alert-note').hidden = false;
}

async function onButton() {
  const c = current();
  const w = watches.find((x) => x.app === c.app);
  if (w && sameChart(w, c)) return stop(c.app);
  if (needsHomeScreen()) return refreshAlerts(t('alerts.ios'));
  if (Notification.permission === 'denied') return refreshAlerts(t('alerts.denied'));
  const btn = $('#alert-btn');
  btn.disabled = true;
  btn.textContent = t('alerts.working'); // subscribing can take a few seconds
  try {
    const reg = await navigator.serviceWorker.register(SW, { scope: '/app-ranking/' });
    // Asks for permission the first time.
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(key) }));
    const watch = { ...c, name: c.name.slice(0, 120) };
    watches = (await post('watch', { subscription: sub.toJSON(), lang, watch })).watches;
    renderList();
    refreshAlerts();
  } catch (err) {
    if (Notification.permission === 'denied') refreshAlerts(t('alerts.denied'));
    else if (err.code === 'limit') refreshAlerts(t('alerts.limit', { n: 5 }));
    else if (err.code === 'full') refreshAlerts(t('alerts.full'));
    else if (Notification.permission === 'default') refreshAlerts();
    else refreshAlerts(t('alerts.failed', { error: err.message }));
  } finally {
    btn.disabled = false;
  }
}

// Stops one app's alerts, or all of them (app = null).
async function stop(app) {
  const sub = await subscription().catch(() => null);
  if (!sub) {
    watches = [];
  } else {
    try {
      watches = (await post('unwatch', { endpoint: sub.endpoint, app })).watches;
      if (!watches.length) await sub.unsubscribe();
    } catch {
      return refreshAlerts(t('alerts.failed', { error: 'network' }));
    }
  }
  renderList();
  refreshAlerts();
}

function renderList() {
  $('#alerts').hidden = !watches.length;
  $('#alerts-list').replaceChildren(
    ...watches.map((w) => {
      const li = document.createElement('li');
      li.innerHTML = '<img alt="" width="28" height="28" /><button class="link alert-open"><strong></strong> <span></span></button><button class="link alert-stop"></button>';
      li.querySelector('img').src = w.icon;
      li.querySelector('strong').textContent = w.name;
      li.querySelector('span').textContent = describe(w);
      li.querySelector('.alert-open').addEventListener('click', () => open(w));
      li.querySelector('.alert-stop').textContent = t('alerts.stopOne');
      li.querySelector('.alert-stop').addEventListener('click', () => stop(w.app));
      return li;
    }),
  );
}
