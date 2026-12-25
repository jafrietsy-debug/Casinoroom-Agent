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

// Never cache API endpoints or Vite dev module URLs
registerRoute(
  ({ url }) =>
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/@vite/') ||
    url.pathname.startsWith('/@fs/') ||
    url.pathname.startsWith('/src/'),
  new NetworkOnly(),
);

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
  timestamp?: string;
}

interface SwRolePushPrefs {
  hidePreview: boolean;
  soundEnabled: boolean;
}

const PREFS_CACHE_NAME = 'milon-prefs-v1';

async function readRolePushPrefs(role: 'admin' | 'player'): Promise<SwRolePushPrefs> {
  try {
    const cache = await caches.open(PREFS_CACHE_NAME);
    const res = await cache.match(`/__milon_push_prefs_${role}`);
    if (!res) return { hidePreview: false, soundEnabled: true };
    const json = (await res.json()) as Partial<SwRolePushPrefs>;
    return {
      hidePreview: Boolean(json.hidePreview),
      soundEnabled: json.soundEnabled !== false,
    };
  } catch {
    return { hidePreview: false, soundEnabled: true };
  }
}

function isAppleMobileWorker(): boolean {
  const ua = typeof self.navigator?.userAgent === 'string' ? self.navigator.userAgent : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

async function showMilonNotification(
  data: PushDataPayload,
  fallbackNotification?: { title?: string; body?: string },
): Promise<void> {
  const role: 'admin' | 'player' = data.role === 'admin' ? 'admin' : 'player';
  const prefs = await readRolePushPrefs(role);
  const defaultTitle =
    role === 'admin'
      ? 'MILON Gaming Hub Admin – You have received a new player message.'
      : 'MILON Gaming Hub';
  const title = data.title || fallbackNotification?.title || defaultTitle;
  const rawBody = data.body || fallbackNotification?.body || 'You have a new Live Chat message.';
  const body = prefs.hidePreview
    ? role === 'admin'
      ? 'New player message received. Tap to open Admin Panel.'
      : 'New message from Admin. Tap to open Live Chat.'
    : rawBody;
  const tag =
    data.tag || (data.messageId ? `milon-msg-${data.messageId}` : `milon-chat-${Date.now()}`);
  const targetUrl =
    data.url ||
    (role === 'admin'
      ? `/admin${data.playerId ? `?playerId=${encodeURIComponent(data.playerId)}` : ''}`
      : `/?openChat=1${data.playerId ? `&playerId=${encodeURIComponent(data.playerId)}` : ''}`);
  const defaultIcon = role === 'admin' ? '/admin-pwa-192x192.png' : '/pwa-192x192.png';
  const defaultBadge = '/milon-notif-badge.png';
  const absoluteIcon = new URL(data.icon || defaultIcon, self.location.origin).href;
  const absoluteBadge = new URL(data.badge || defaultBadge, self.location.origin).href;
  const parsedTs = Number(data.timestamp);
  const timestamp = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();

  const options: NotificationOptions & {
    renotify?: boolean;
    timestamp?: number;
    vibrate?: number[];
    actions?: Array<{ action: string; title: string }>;
  } = {
    body,
    icon: absoluteIcon,
    badge: absoluteBadge,
    tag,
    renotify: true,
    requireInteraction: role === 'admin',
    timestamp,
    actions: [{ action: 'open_chat', title: 'Open Chat' }],
    data: {
      url: targetUrl,
      role,
      playerId: data.playerId || '',
      messageId: data.messageId || '',
    },
  };

  if (prefs.soundEnabled) {
    options.vibrate = [200, 100, 200];
  } else {
    options.silent = true;
  }

  try {
    return await self.registration.showNotification(title, options);
  } catch {
    return self.registration.showNotification(title, {
      body,
      icon: absoluteIcon,
      badge: absoluteBadge,
      tag,
      silent: !prefs.soundEnabled,
      data: options.data,
    });
  }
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
  if (!data.role && !data.messageId && !data.title && !parsed?.notification?.title) {
    return;
  }

  event.stopImmediatePropagation();

  const role: 'admin' | 'player' = data.role === 'admin' ? 'admin' : 'player';
  const defaultTitle =
    role === 'admin'
      ? 'MILON Gaming Hub Admin – You have received a new player message.'
      : 'MILON Gaming Hub';
  const defaultIcon = role === 'admin' ? '/admin-pwa-192x192.png' : '/pwa-192x192.png';
  const defaultBadge = '/milon-notif-badge.png';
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

      const isIosWorker = isAppleMobileWorker();
      if (focusedMatchingClient) {
        focusedMatchingClient.postMessage({
          type: 'MILON_FOREGROUND_PUSH',
          data: {
            ...data,
            title,
            body,
            icon: data.icon || defaultIcon,
            badge: data.badge || defaultBadge,
            url: targetUrl,
            role,
            tag,
            swAlreadyNotified: isIosWorker ? 'true' : 'false',
          },
        });
        // Apple Safari iOS/iPadOS revokes push subscriptions if push events skip showNotification
        if (!isIosWorker) {
          return;
        }
      }

      const eventKey = data.messageId ? `msg:${data.messageId}` : `push:${tag}`;
      if (!focusedMatchingClient) {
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
      }

      await showMilonNotification(
        {
          ...data,
          title,
          body,
          icon: data.icon || defaultIcon,
          badge: data.badge || defaultBadge,
          url: targetUrl,
          role,
          tag,
        },
        parsed?.notification,
      );
    })(),
  );
});

// Automatically refresh rotated browser push subscriptions when possible and notify active windows
self.addEventListener('pushsubscriptionchange', (event) => {
  const subEvent = event as ExtendableEvent & {
    oldSubscription?: PushSubscription;
  };
  subEvent.waitUntil(
    (async () => {
      try {
        const appKey = subEvent.oldSubscription?.options?.applicationServerKey;
        if (appKey) {
          await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appKey,
          });
        }
      } catch {
        // Active client sync will re-acquire the FCM token on next open
      }
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        client.postMessage({ type: 'MILON_PUSH_SUB_CHANGED' });
      }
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
