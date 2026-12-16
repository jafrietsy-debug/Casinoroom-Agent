/// <reference lib="webworker" />
import { initializeApp } from 'firebase/app';
import { getMessaging, onBackgroundMessage } from 'firebase/messaging/sw';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';
import firebaseConfig from '../firebase-applet-config.json';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
const manifestEntries = self.__WB_MANIFEST || [];
precacheAndRoute(manifestEntries);

// Never cache API endpoints
registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

// Cache Google Fonts cleanly
registerRoute(
  ({ url }) =>
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'milon-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  }),
);

// Cache brand & platform imagery
registerRoute(
  ({ url }) => url.pathname.startsWith('/assets/aistudio/'),
  new CacheFirst({
    cacheName: 'milon-media-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  }),
);

// SPA navigation fallback when offline (skip /api, /robots.txt, /sitemap.xml, and file URLs)
if (
  manifestEntries.some((entry) => {
    const entryUrl = typeof entry === 'string' ? entry : entry.url;
    return entryUrl.endsWith('index.html');
  })
) {
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('/index.html'), {
      denylist: [
        /^\/api\//,
        /^\/robots\.txt$/,
        /^\/sitemap\.xml$/,
        /^\/manifest\.webmanifest$/,
        /^\/admin-manifest\.webmanifest$/,
      ],
    }),
  );
}

interface PushDataPayload {
  title?: string;
  body?: string;
  url?: string;
  role?: 'admin' | 'player';
  playerId?: string;
  messageId?: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

function showMilonNotification(
  data: PushDataPayload,
  fallbackNotification?: { title?: string; body?: string },
): Promise<void> {
  const role: 'admin' | 'player' = data.role === 'admin' ? 'admin' : 'player';
  const defaultTitle = role === 'admin' ? 'New Player Message' : 'MILON Gaming Hub';
  const title = data.title || fallbackNotification?.title || defaultTitle;
  const body = data.body || fallbackNotification?.body || 'You have a new Live Chat message.';
  const tag =
    data.tag || (data.messageId ? `milon-msg-${data.messageId}` : `milon-chat-${Date.now()}`);
  const targetUrl =
    data.url ||
    (role === 'admin'
      ? `/admin${data.playerId ? `?playerId=${encodeURIComponent(data.playerId)}` : ''}`
      : `/?openChat=1${data.playerId ? `&playerId=${encodeURIComponent(data.playerId)}` : ''}`);

  const options: NotificationOptions & { renotify?: boolean } = {
    body,
    icon: data.icon || '/pwa-192x192.png',
    badge: data.badge || '/pwa-192x192.png',
    tag,
    renotify: true,
    data: {
      url: targetUrl,
      role,
      playerId: data.playerId || '',
      messageId: data.messageId || '',
    },
  };

  return self.registration.showNotification(title, options);
}

// Register deterministic push listener BEFORE Firebase SW messaging so notifications are
// never suppressed simply because an unrelated tab (or unfocused browser window) is open.
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let parsed: { data?: PushDataPayload; notification?: { title?: string; body?: string } } | null =
    null;
  try {
    parsed = event.data.json() as {
      data?: PushDataPayload;
      notification?: { title?: string; body?: string };
    };
  } catch {
    return;
  }

  const data = (parsed?.data || {}) as PushDataPayload;
  if (!data.role && !data.messageId && !data.title) {
    return;
  }

  event.stopImmediatePropagation();

  const role: 'admin' | 'player' = data.role === 'admin' ? 'admin' : 'player';
  const defaultTitle = role === 'admin' ? 'New Player Message' : 'MILON Gaming Hub';
  const title = data.title || parsed?.notification?.title || defaultTitle;
  const body = data.body || parsed?.notification?.body || 'You have a new Live Chat message.';
  const tag =
    data.tag || (data.messageId ? `milon-msg-${data.messageId}` : `milon-chat-${Date.now()}`);
  const targetUrl =
    data.url ||
    (role === 'admin'
      ? `/admin${data.playerId ? `?playerId=${encodeURIComponent(data.playerId)}` : ''}`
      : `/?openChat=1${data.playerId ? `&playerId=${encodeURIComponent(data.playerId)}` : ''}`);

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      const focusedMatchingClient = windowClients.find((client) => {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin !== self.location.origin) return false;
          if (client.visibilityState !== 'visible' || !client.focused) return false;
          return role === 'admin'
            ? clientUrl.pathname.startsWith('/admin')
            : !clientUrl.pathname.startsWith('/admin');
        } catch {
          return false;
        }
      });

      if (focusedMatchingClient) {
        focusedMatchingClient.postMessage({
          type: 'MILON_FOREGROUND_PUSH',
          data: {
            ...data,
            title,
            body,
            url: targetUrl,
            role,
            tag,
          },
        });
        return;
      }

      const eventKey = data.messageId ? `msg:${data.messageId}` : `push:${tag}`;
      for (const client of windowClients) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin !== self.location.origin) continue;
          const matchesRole =
            role === 'admin'
              ? clientUrl.pathname.startsWith('/admin')
              : !clientUrl.pathname.startsWith('/admin');
          if (matchesRole) {
            client.postMessage({
              type: 'MILON_PLAY_SOUND',
              role,
              eventKey,
              playerId: data.playerId || '',
            });
          }
        } catch {
          // Ignore malformed client URL
        }
      }

      await showMilonNotification(
        {
          ...data,
          title,
          body,
          url: targetUrl,
          role,
          tag,
        },
        parsed?.notification,
      );
    })(),
  );
});

// Initialize Firebase Cloud Messaging in the root Service Worker
const firebaseApp = initializeApp(firebaseConfig);
const messaging = getMessaging(firebaseApp);

onBackgroundMessage(messaging, (payload) => {
  const data = (payload.data || {}) as PushDataPayload;
  return showMilonNotification(data, payload.notification);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = (event.notification.data || {}) as PushDataPayload;
  const role = data.role === 'admin' ? 'admin' : 'player';
  const targetPath =
    data.url ||
    (role === 'admin'
      ? `/admin${data.playerId ? `?playerId=${encodeURIComponent(data.playerId)}` : ''}`
      : `/?openChat=1${data.playerId ? `&playerId=${encodeURIComponent(data.playerId)}` : ''}`);
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      const matchingClient = windowClients.find((client) => {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin !== self.location.origin) return false;
          if (role === 'admin') {
            return clientUrl.pathname.startsWith('/admin');
          }
          return !clientUrl.pathname.startsWith('/admin');
        } catch {
          return false;
        }
      });

      if (matchingClient) {
        if ('focus' in matchingClient) {
          await matchingClient.focus();
        }
        matchingClient.postMessage({
          type: 'MILON_OPEN_CHAT',
          role,
          playerId: data.playerId || '',
          messageId: data.messageId || '',
          url: targetPath,
        });
        return;
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
