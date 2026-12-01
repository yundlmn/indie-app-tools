// Anonymous site stats (see functions/api/stats.js): one visit per tab
// session, a check-in every minute while the tab is visible (for "online
// now"), and trackEvent() when a tool finishes something. The only id is a
// random one in sessionStorage, gone when the tab closes; no cookies.
// Fails silently, e.g. in local development where /api/stats doesn't exist.
const ENDPOINT = '/api/stats';
const PING_EVERY = 60_000;

function sessionId() {
  try {
    let id = sessionStorage.getItem('iat:sid');
    if (!id) sessionStorage.setItem('iat:sid', (id = crypto.randomUUID()));
    return id;
  } catch {
    return null;
  }
}
const sid = sessionId();

// Browsers driven by automation (tests, scrapers) say so; they aren't counted.
const automated = navigator.webdriver === true;

function send(body) {
  if (automated) return;
  fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

export function trackEvent(name, n = 1) {
  send({ type: 'event', name, n });
}

export async function fetchStats() {
  try {
    const res = await fetch(ENDPOINT);
    if (!res.ok) return null;
    const data = await res.json();
    return data.enabled ? data : null;
  } catch {
    return null;
  }
}

// One visit per tab session.
try {
  if (!sessionStorage.getItem('iat:visited')) {
    sessionStorage.setItem('iat:visited', '1');
    send({ type: 'visit', sid });
  } else if (sid) send({ type: 'ping', sid });
} catch {
  send({ type: 'visit' });
}

// Online now: check in while the tab is visible.
if (sid) {
  setInterval(() => document.visibilityState === 'visible' && send({ type: 'ping', sid }), PING_EVERY);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && send({ type: 'ping', sid }));
}
