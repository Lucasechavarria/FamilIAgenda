/**
 * FamilIAgenda Web Push Extension Service Worker
 * Importado por el Service Worker de Workbox (vite-plugin-pwa) vía importScripts.
 */

self.addEventListener('push', function (event) {
  if (!(self.Notification && self.Notification.permission === 'granted')) {
    return;
  }

  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { title: 'FamilIAgenda', body: event.data.text() };
    }
  }

  const title = data.title || 'FamilIAgenda';
  const options = {
    body: data.body || 'Tienes una nueva actualización en tu agenda familiar.',
    icon: '/pwa-192x192.png',
    badge: '/favicon.ico',
    vibrate: [100, 50, 100],
    data: {
      url: data.url || '/',
    },
    actions: [{ action: 'open', title: 'Ver ahora' }],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || '/';
  let safeUrl = self.location.origin + '/';
  try {
    const resolved = new URL(rawUrl, self.location.origin);
    if (resolved.origin === self.location.origin) {
      safeUrl = resolved.href;
    }
  } catch {
    safeUrl = self.location.origin + '/';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ('focus' in client) {
          const navigatePromise =
            'navigate' in client && client.url !== safeUrl
              ? client.navigate(safeUrl).catch(function () {
                  return undefined;
                })
              : Promise.resolve();
          return navigatePromise.then(function () {
            return client.focus();
          });
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(safeUrl);
      }
      return undefined;
    })
  );
});
