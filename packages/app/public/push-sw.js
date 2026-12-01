const APP_SHELL_CACHE = 'tripbox-community-shell-v9';
const APP_SHELL_ASSETS = [
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
];

async function cacheAppShellResponse(cache, request, response) {
  if (!response || !response.ok) {
    return;
  }

  await cache.put(request, response.clone());
}

async function cacheIndexHtml(cache, response) {
  const contentType = response?.headers?.get('content-type') || '';
  if (!response || !response.ok || !contentType.includes('text/html')) {
    return;
  }

  await cache.put('/index.html', response.clone());
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_SHELL_CACHE);

    await Promise.all(APP_SHELL_ASSETS.map(async (asset) => {
      try {
        await cache.add(asset);
      } catch (error) {
        console.warn('[TripBox SW] 预缓存失败:', asset, error);
      }
    }));

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('tripbox-community-shell-') && key !== APP_SHELL_CACHE)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    return;
  }

  if (request.mode === 'navigate') {
    // 导航请求 network-first：优先拿最新页面，离线时回退缓存
    event.respondWith(
      (async () => {
        const cache = await caches.open(APP_SHELL_CACHE);

        try {
          const response = await fetch(request);
          await cacheIndexHtml(cache, response);
          return response;
        } catch {
          const cachedIndex = await cache.match('/index.html');
          if (cachedIndex) {
            return cachedIndex;
          }

          return new Response(
            '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TripBox</title><body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;background:#fff;color:#111827;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;text-align:center;"><div><div style="font-size:18px;font-weight:600;margin-bottom:8px;">TripBox 正在恢复</div><div style="font-size:14px;line-height:1.6;color:#6b7280;">当前网络或缓存状态异常，请稍等片刻后重试；若仍为空白，请彻底关闭后重新打开。</div></div></body></html>',
            {
              headers: {
                'Content-Type': 'text/html; charset=utf-8',
              },
              status: 200,
            },
          );
        }
      })(),
    );
    return;
  }

  if (
    request.destination === 'script'
    || request.destination === 'style'
    || request.destination === 'image'
    || request.destination === 'font'
    || url.pathname === '/manifest.json'
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(APP_SHELL_CACHE);
        const cached = await cache.match(request);

        if (cached) {
          if (!url.pathname.startsWith('/assets/')) {
            event.waitUntil(
              fetch(request)
                .then((response) => cacheAppShellResponse(cache, request, response))
                .catch(() => undefined),
            );
          }

          return cached;
        }

        try {
          const response = await fetch(request);
          await cacheAppShellResponse(cache, request, response);
          return response;
        } catch {
          if (request.destination === 'image') {
            return new Response(null, { status: 204 });
          }

          return new Response('', {
            status: 503,
            statusText: 'Offline asset unavailable',
          });
        }
      })(),
    );
  }
});

self.addEventListener('push', (event) => {
  if (!event.data) {
    return;
  }

  let payload = {};
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      payload = parsed;
    }
  } catch {
    payload = { title: 'TripBox', body: event.data.text() };
  }

  const title = payload.title || 'TripBox 提醒';
  const options = {
    body: payload.body || '你有一条新的行程提醒',
    data: payload.data || {},
    icon: payload.icon || undefined,
    badge: payload.badge || undefined,
    tag: payload.tag || undefined,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = typeof event.notification.data?.url === 'string'
    ? event.notification.data.url
    : '/';
  let targetUrl = '/';
  try {
    const resolved = new URL(rawUrl, self.location.origin);
    if (resolved.origin === self.location.origin) {
      targetUrl = resolved.href;
    }
  } catch {
    targetUrl = '/';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      const existing = clients.find((client) => 'focus' in client);
      if (existing) {
        try {
          await existing.focus();
        } catch (error) {
          console.warn('[TripBox SW] 聚焦已有窗口失败:', error);
        }

        if (existing.url !== targetUrl && 'navigate' in existing) {
          try {
            return await existing.navigate(targetUrl);
          } catch (error) {
            console.warn('[TripBox SW] 导航失败，回退到打开新窗口:', error);
            return self.clients.openWindow(targetUrl);
          }
        }
        return undefined;
      }
      return self.clients.openWindow(targetUrl);
    }).catch((error) => {
      console.warn('[TripBox SW] 处理通知点击失败:', error);
      return self.clients.openWindow(targetUrl).catch(() => undefined);
    }),
  );
});
