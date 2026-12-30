// Service worker: makes the player page installable as an app. It caches nothing: the game needs
// the server anyway, and after an update every page must load fresh files. Without a connection,
// opening the app shows a short offline page instead of the browser's error.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>Fortyfall</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;'
    + 'background:#0d1019;color:#e4bb6c;font:1.1rem system-ui;text-align:center;padding:1rem">'
    + '<p>Fortyfall: no connection to the game server.<br>Kein Kontakt zum Spielserver.</p>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )));
});
