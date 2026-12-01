// Rank alerts: shows the notifications the site sends (see
// functions/api/alerts/) and opens App Ranking when one is clicked.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data.json();
  } catch {}
  event.waitUntil(
    self.registration.showNotification(data.title ?? 'App Ranking', {
      body: data.body ?? '',
      icon: data.icon || '/logo-512.png',
      badge: '/logo-512.png',
      tag: data.tag,
      data: { url: data.url ?? '/app-ranking/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/app-ranking/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
      const tab = tabs.find((c) => new URL(c.url).pathname.startsWith('/app-ranking/'));
      return tab ? tab.navigate(url).then((c) => (c ?? tab).focus()) : self.clients.openWindow(url);
    }),
  );
});
