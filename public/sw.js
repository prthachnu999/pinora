const CACHE_NAME = 'pinora-shell-v2';
const SHARE_CACHE_NAME = 'pinora-share-target-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['./', './manifest.webmanifest', './icon.svg']).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Handle Android PWA Web Share Target POST (files + links + text)
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    event.respondWith(
      (async () => {
        try {
          const formData = await req.formData();
          const title = String(formData.get('share_title') || '');
          const text = String(formData.get('share_text') || '');
          const sharedUrl = String(formData.get('share_url') || '');
          const files = formData.getAll('shared_files').filter((f) => f && typeof f !== 'string');

          const cache = await caches.open(SHARE_CACHE_NAME);
          const existingKeys = await cache.keys();
          await Promise.all(existingKeys.map((k) => cache.delete(k)));

          const fileMeta = [];
          for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const key = `./__shared_file_${i}`;
            fileMeta.push({
              key,
              name: file.name || `shared-file-${i + 1}`,
              type: file.type || 'application/octet-stream',
            });
            await cache.put(
              key,
              new Response(file, {
                headers: { 'Content-Type': file.type || 'application/octet-stream' },
              })
            );
          }

          await cache.put(
            './__shared_meta',
            new Response(JSON.stringify({ title, text, url: sharedUrl, files: fileMeta }), {
              headers: { 'Content-Type': 'application/json' },
            })
          );
        } catch {
          // Ignore malformed share payloads gracefully
        }
        return Response.redirect('./?shared_target=1', 303);
      })()
    );
    return;
  }

  if (req.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
