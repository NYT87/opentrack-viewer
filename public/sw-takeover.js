/* global self, caches */
// Imported by the service worker. Versions before this one neither ask the reader
// nor tell a waiting worker to go on, so the first worker after them takes over at once.
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (await caches.has('opentrack-viewer:asks')) return;
      await caches.open('opentrack-viewer:asks');
      await self.skipWaiting();
    })(),
  );
});
