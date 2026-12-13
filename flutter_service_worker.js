// The Flutter dashboard that used to live here registered a service worker
// at this path. Browsers that still have it fetch this file on their next
// visit; this version deletes its caches, removes itself and reloads open
// tabs, so they get the HTML site instead of a cached Flutter app.
'use strict';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.registration.unregister();
      const tabs = await self.clients.matchAll({ type: 'window' });
      for (const tab of tabs) tab.navigate(tab.url);
    })(),
  );
});
