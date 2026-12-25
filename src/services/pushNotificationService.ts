import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type MessagePayload,
} from 'firebase/messaging';
import firebaseConfig from '../../firebase-applet-config.json';
import { app, auth, db } from '../firebase';
import {
  getReadyServiceWorkerRegistration,
  isIOSDevice,
  isStandaloneMode,
} from './pwaService';
import { playNotificationSound, writeSwRolePushPrefs } from './notificationSoundService';

export type PushRole = 'admin' | 'player';

export interface PushDeviceRecord {
  id: string;
  role: PushRole;
  ownerId: string;
  adminEmail: string;
  playerId: string;
  token: string;
  enabled: boolean;
  platform: string;
  browser: string;
  isStandalone: boolean;
  deviceLabel: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface PushEnableResult {
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  token?: string;
  subscriptionId?: string;
  error?: string;
  reason?:
    | 'UNSUPPORTED'
    | 'IOS_REQUIRES_HOME_SCREEN'
    | 'MISSING_VAPID_KEY'
    | 'PERMISSION_DENIED'
    | 'DISMISSED'
    | 'SW_UNAVAILABLE'
    | 'TOKEN_FAILED';
}

const PUSH_SUBSCRIPTIONS_COL = 'push_subscriptions';
const DEVICE_ID_STORAGE_KEY = 'milon_push_device_id';
const PREF_PREFIX = 'milon_push_pref_';

function makeDeviceId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return `dev${Array.from(bytes, (b) => chars[b % chars.length]).join('')}`;
}

export function getOrCreatePushDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9]{8,40}$/.test(existing)) {
      return existing;
    }
    const fresh = makeDeviceId();
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return makeDeviceId();
  }
}

export function buildPushSubscriptionId(
  role: PushRole,
  ownerId: string,
  deviceId = getOrCreatePushDeviceId(),
): string {
  return role === 'admin' ? `adm_${ownerId}_${deviceId}` : `plr_${ownerId}_${deviceId}`;
}

export function getLocalPushPreference(role: PushRole): 'enabled' | 'disabled' | 'unset' {
  try {
    const val = localStorage.getItem(`${PREF_PREFIX}${role}`);
    if (val === 'enabled' || val === 'disabled') return val;
  } catch {
    // Ignore storage errors
  }
  return 'unset';
}

export function setLocalPushPreference(role: PushRole, state: 'enabled' | 'disabled'): void {
  try {
    localStorage.setItem(`${PREF_PREFIX}${role}`, state);
  } catch {
    // Ignore storage errors
  }
}

const HIDE_PREVIEW_PREFIX = 'milon_notif_hide_preview_';
const privacyListeners = new Set<() => void>();

export function isMessagePreviewHidden(role: PushRole): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const val = window.localStorage.getItem(`${HIDE_PREVIEW_PREFIX}${role}`);
    return val === '1' || val === 'true';
  } catch {
    return false;
  }
}

export function setMessagePreviewHidden(role: PushRole, hidden: boolean): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${HIDE_PREVIEW_PREFIX}${role}`, hidden ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    void writeSwRolePushPrefs(role, { hidePreview: hidden });
  }
  privacyListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener error
    }
  });
}

export function usePushPrivacyState(role: PushRole) {
  const [hidePreview, setHideState] = useState<boolean>(() => isMessagePreviewHidden(role));

  useEffect(() => {
    const sync = () => setHideState(isMessagePreviewHidden(role));
    sync();
    void writeSwRolePushPrefs(role);
    privacyListeners.add(sync);

    const onStorage = (e: StorageEvent) => {
      if (e.key === `${HIDE_PREVIEW_PREFIX}${role}`) sync();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      privacyListeners.delete(sync);
      window.removeEventListener('storage', onStorage);
    };
  }, [role]);

  const toggleHidePreview = (next?: boolean) => {
    const target = typeof next === 'boolean' ? next : !isMessagePreviewHidden(role);
    setMessagePreviewHidden(role, target);
  };

  return { hidePreview, toggleHidePreview };
}

const VAPID_USED_STORAGE_KEY = 'milon_push_vapid_used';

export function getVapidKey(): string {
  const fromConfig = String(
    (firebaseConfig as { webPushVapidKey?: string }).webPushVapidKey || '',
  ).trim();
  const fromEnv = String(import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
  return fromConfig || fromEnv;
}

async function acquireFcmToken(
  swReg: ServiceWorkerRegistration,
  vapidKey: string,
): Promise<string> {
  const messaging = getMessaging(app);
  let previousVapid = '';
  try {
    previousVapid = localStorage.getItem(VAPID_USED_STORAGE_KEY) || '';
  } catch {
    previousVapid = '';
  }

  // If the Web Push certificate VAPID key changed (or browser holds a mismatched PushSubscription),
  // unsubscribe the stale PushSubscription cleanly before requesting a fresh FCM token.
  if (previousVapid && previousVapid !== vapidKey) {
    try {
      await deleteToken(messaging);
    } catch {
      // Ignore if no token existed
    }
    try {
      const existingSub = await swReg.pushManager?.getSubscription();
      if (existingSub) {
        await existingSub.unsubscribe();
      }
    } catch {
      // Non-fatal
    }
  }

  let token = '';
  try {
    token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });
  } catch {
    try {
      const existingSub = await swReg.pushManager?.getSubscription();
      if (existingSub) {
        await existingSub.unsubscribe();
      }
      await deleteToken(messaging).catch(() => {});
    } catch {
      // Ignore cleanup errors
    }
    token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });
  }

  if (token && token.length >= 20) {
    try {
      localStorage.setItem(VAPID_USED_STORAGE_KEY, vapidKey);
    } catch {
      // Ignore storage errors
    }
  }
  return token;
}

export function getBrowserPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function detectDeviceMetadata(): {
  platform: string;
  browser: string;
  isStandalone: boolean;
  deviceLabel: string;
} {
  if (typeof navigator === 'undefined') {
    return {
      platform: 'web',
      browser: 'Browser',
      isStandalone: false,
      deviceLabel: 'Web Browser',
    };
  }

  const ua = navigator.userAgent;
  const standalone = isStandaloneMode();

  let platform = 'Web';
  if (isIOSDevice()) platform = 'iOS';
  else if (/Android/i.test(ua)) platform = 'Android';
  else if (/Windows/i.test(ua)) platform = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) platform = 'macOS';
  else if (/Linux/i.test(ua)) platform = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  const modeLabel = standalone ? 'Installed App' : browser;
  return {
    platform: platform.toLowerCase(),
    browser,
    isStandalone: standalone,
    deviceLabel: `${platform} · ${modeLabel}`.slice(0, 120),
  };
}

export async function checkPushCapability(): Promise<{
  supported: boolean;
  requiresIosHomeScreen: boolean;
  permission: NotificationPermission | 'unsupported';
  hasVapidKey: boolean;
}> {
  const permission = getBrowserPermissionState();
  const iosNeedsHomeScreen = isIOSDevice() && !isStandaloneMode();
  const hasVapidKey = Boolean(getVapidKey());

  if (iosNeedsHomeScreen) {
    return {
      supported: false,
      requiresIosHomeScreen: true,
      permission,
      hasVapidKey,
    };
  }

  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return {
      supported: false,
      requiresIosHomeScreen: false,
      permission,
      hasVapidKey,
    };
  }

  const fcmSupported = await isSupported().catch(() => false);
  return {
    supported: fcmSupported,
    requiresIosHomeScreen: false,
    permission,
    hasVapidKey,
  };
}

async function upsertSubscriptionDoc(params: {
  subscriptionId: string;
  role: PushRole;
  ownerId: string;
  adminEmail: string;
  playerId: string;
  token: string;
  enabled: boolean;
}): Promise<void> {
  const meta = detectDeviceMetadata();
  const ref = doc(db, PUSH_SUBSCRIPTIONS_COL, params.subscriptionId);
  const existing = await getDoc(ref);

  if (existing.exists()) {
    await updateDoc(ref, {
      token: params.token,
      enabled: params.enabled,
      platform: meta.platform,
      browser: meta.browser,
      isStandalone: meta.isStandalone,
      deviceLabel: meta.deviceLabel,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      id: params.subscriptionId,
      role: params.role,
      ownerId: params.ownerId,
      adminEmail: params.adminEmail,
      playerId: params.playerId,
      token: params.token,
      enabled: params.enabled,
      platform: meta.platform,
      browser: meta.browser,
      isStandalone: meta.isStandalone,
      deviceLabel: meta.deviceLabel,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export async function enablePushNotifications(params: {
  role: PushRole;
  playerId?: string;
  adminUid?: string;
  adminEmail?: string;
}): Promise<PushEnableResult> {
  const capability = await checkPushCapability();
  if (capability.requiresIosHomeScreen) {
    return {
      ok: false,
      permission: capability.permission,
      reason: 'IOS_REQUIRES_HOME_SCREEN',
      error:
        'On iPhone or iPad, tap Share → Add to Home Screen first, then open MILON Hub from your Home Screen to enable notifications.',
    };
  }

  if (!capability.supported) {
    return {
      ok: false,
      permission: capability.permission,
      reason: 'UNSUPPORTED',
      error: 'Push notifications are not supported in this browser or context.',
    };
  }

  const vapidKey = getVapidKey();
  if (!vapidKey) {
    return {
      ok: false,
      permission: capability.permission,
      reason: 'MISSING_VAPID_KEY',
      error:
        'Missing VITE_FIREBASE_VAPID_KEY. Add your Firebase Web Push Certificate key to enable browser push registration.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    return {
      ok: false,
      permission: 'denied',
      reason: 'PERMISSION_DENIED',
      error: 'Notification permission was denied in your browser.',
    };
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      reason: 'DISMISSED',
      error: 'Notification permission prompt was dismissed.',
    };
  }

  const swReg = await getReadyServiceWorkerRegistration();
  if (!swReg) {
    return {
      ok: false,
      permission,
      reason: 'SW_UNAVAILABLE',
      error: 'Service worker is not ready yet. Reload the page and try again.',
    };
  }

  try {
    const token = await acquireFcmToken(swReg, vapidKey);
    if (!token || token.length < 20) {
      return {
        ok: false,
        permission,
        reason: 'TOKEN_FAILED',
        error: 'Could not obtain a push notification token from Firebase Cloud Messaging.',
      };
    }

    const ownerId =
      params.role === 'admin' ? params.adminUid || '' : params.playerId || '';
    if (!ownerId) {
      return {
        ok: false,
        permission,
        reason: 'TOKEN_FAILED',
        error: 'Missing user session identifier for push registration.',
      };
    }

    const subscriptionId = buildPushSubscriptionId(params.role, ownerId);
    await upsertSubscriptionDoc({
      subscriptionId,
      role: params.role,
      ownerId,
      adminEmail: params.role === 'admin' ? (params.adminEmail || '').toLowerCase() : '',
      playerId: params.role === 'player' ? ownerId : '',
      token,
      enabled: true,
    });
    setLocalPushPreference(params.role, 'enabled');
    void writeSwRolePushPrefs(params.role);

    return {
      ok: true,
      permission,
      token,
      subscriptionId,
    };
  } catch (err) {
    return {
      ok: false,
      permission,
      reason: 'TOKEN_FAILED',
      error: err instanceof Error ? err.message : 'Failed to register device for push alerts.',
    };
  }
}

const TOKEN_REFRESH_AGE_MS = 6 * 60 * 60 * 1000;

export async function syncPushTokenIfGranted(params: {
  role: PushRole;
  playerId?: string;
  adminUid?: string;
  adminEmail?: string;
}): Promise<{ enabled: boolean; subscriptionId?: string }> {
  void writeSwRolePushPrefs(params.role);

  if (getLocalPushPreference(params.role) === 'disabled') {
    return { enabled: false };
  }
  if (getBrowserPermissionState() !== 'granted') {
    return { enabled: false };
  }
  const vapidKey = getVapidKey();
  if (!vapidKey) return { enabled: false };

  const capability = await checkPushCapability();
  if (!capability.supported) return { enabled: false };

  const ownerId = params.role === 'admin' ? params.adminUid || '' : params.playerId || '';
  if (!ownerId) return { enabled: false };

  const subscriptionId = buildPushSubscriptionId(params.role, ownerId);
  try {
    const existing = await getDoc(doc(db, PUSH_SUBSCRIPTIONS_COL, subscriptionId));
    if (existing.exists() && existing.data()?.enabled === false) {
      setLocalPushPreference(params.role, 'disabled');
      return { enabled: false, subscriptionId };
    }

    const swReg = await getReadyServiceWorkerRegistration();
    if (!swReg) return { enabled: false };

    const token = await acquireFcmToken(swReg, vapidKey);
    if (!token || token.length < 20) return { enabled: false };

    const storedToken = existing.exists() ? String(existing.data()?.token || '') : '';
    const updatedAtRaw = existing.exists() ? existing.data()?.updatedAt : null;
    const updatedAtMs =
      updatedAtRaw instanceof Timestamp ? updatedAtRaw.toMillis() : 0;
    const isStale = !updatedAtMs || Date.now() - updatedAtMs > TOKEN_REFRESH_AGE_MS;

    if (!existing.exists() || storedToken !== token || existing.data()?.enabled !== true || isStale) {
      await upsertSubscriptionDoc({
        subscriptionId,
        role: params.role,
        ownerId,
        adminEmail: params.role === 'admin' ? (params.adminEmail || '').toLowerCase() : '',
        playerId: params.role === 'player' ? ownerId : '',
        token,
        enabled: true,
      });
    }
    setLocalPushPreference(params.role, 'enabled');
    return { enabled: true, subscriptionId };
  } catch {
    return { enabled: false };
  }
}

export async function disablePushNotifications(params: {
  role: PushRole;
  playerId?: string;
  adminUid?: string;
}): Promise<void> {
  setLocalPushPreference(params.role, 'disabled');
  const ownerId = params.role === 'admin' ? params.adminUid || '' : params.playerId || '';
  if (!ownerId) return;

  const subscriptionId = buildPushSubscriptionId(params.role, ownerId);
  try {
    const ref = doc(db, PUSH_SUBSCRIPTIONS_COL, subscriptionId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        enabled: false,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if offline
  }
}

export async function markPushPermissionRevokedInFirestore(params: {
  role: PushRole;
  playerId?: string;
  adminUid?: string;
}): Promise<void> {
  const ownerId = params.role === 'admin' ? params.adminUid || '' : params.playerId || '';
  if (!ownerId) return;

  const subscriptionId = buildPushSubscriptionId(params.role, ownerId);
  try {
    const ref = doc(db, PUSH_SUBSCRIPTIONS_COL, subscriptionId);
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()?.enabled === true) {
      await updateDoc(ref, {
        enabled: false,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if offline
  }
}

function toDate(val: unknown): Date | null {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  return null;
}

export function subscribeAdminPushDevices(
  adminUid: string,
  onData: (devices: PushDeviceRecord[]) => void,
): () => void {
  const q = query(
    collection(db, PUSH_SUBSCRIPTIONS_COL),
    where('role', '==', 'admin'),
    where('ownerId', '==', adminUid),
  );
  return onSnapshot(
    q,
    (snap) => {
      const devices: PushDeviceRecord[] = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          role: 'admin',
          ownerId: String(raw.ownerId || ''),
          adminEmail: String(raw.adminEmail || ''),
          playerId: String(raw.playerId || ''),
          token: String(raw.token || ''),
          enabled: Boolean(raw.enabled),
          platform: String(raw.platform || 'web'),
          browser: String(raw.browser || 'Browser'),
          isStandalone: Boolean(raw.isStandalone),
          deviceLabel: String(raw.deviceLabel || 'Web Device'),
          createdAt: toDate(raw.createdAt),
          updatedAt: toDate(raw.updatedAt),
        };
      });
      onData(
        devices.sort(
          (a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0),
        ),
      );
    },
    () => {
      onData([]);
    },
  );
}

export async function removeAdminPushDevice(subscriptionId: string): Promise<void> {
  await deleteDoc(doc(db, PUSH_SUBSCRIPTIONS_COL, subscriptionId));
}

export function subscribeForegroundPushMessages(params: {
  role: PushRole;
  shouldSuppressNotification: (data: Record<string, string>) => boolean;
  onSubscriptionChanged?: () => void;
}): () => void {
  let unsubFcm: (() => void) | null = null;
  let active = true;
  const recentTags = new Map<string, number>();

  const handleIncoming = async (
    data: Record<string, string>,
    fallbackTitle?: string,
    fallbackBody?: string,
  ) => {
    if (!active) return;
    if (data.role && data.role !== params.role) return;

    const tag =
      data.tag ||
      (data.messageId ? `milon-msg-${data.messageId}` : `milon-fg-${Date.now()}`);
    const eventKey = data.messageId ? `msg:${data.messageId}` : `push:${tag}`;
    const scopeKey =
      params.role === 'admin' && data.playerId ? `adm_chat:${data.playerId}` : undefined;

    void playNotificationSound({
      role: params.role,
      eventKey,
      scopeKey,
      scopeCooldownMs: 3500,
    });

    if (data.swAlreadyNotified === 'true') return;
    if (getBrowserPermissionState() !== 'granted') return;
    if (getLocalPushPreference(params.role) === 'disabled') return;
    if (params.shouldSuppressNotification(data)) return;

    const now = Date.now();
    const prevAt = recentTags.get(tag);
    if (prevAt && now - prevAt < 10_000) return;
    recentTags.set(tag, now);

    const swReg = await getReadyServiceWorkerRegistration();
    if (!swReg) return;

    const defaultIcon =
      params.role === 'admin' ? '/admin-pwa-192x192.png' : '/pwa-192x192.png';
    const defaultBadge = '/milon-notif-badge.png';
    const title =
      data.title ||
      fallbackTitle ||
      (params.role === 'admin'
        ? 'MILON Gaming Hub Admin – You have received a new player message.'
        : 'MILON Gaming Hub');
    const rawBody =
      data.body || fallbackBody || 'You have a new Live Chat message.';
    const body = isMessagePreviewHidden(params.role)
      ? params.role === 'admin'
        ? 'New player message received. Tap to open Admin Panel.'
        : 'New message from Admin. Tap to open Live Chat.'
      : rawBody;
    const parsedTs = Number(data.timestamp);
    const timestamp = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();

    const options: NotificationOptions & {
      timestamp?: number;
      renotify?: boolean;
      vibrate?: number[];
    } = {
      body,
      icon: data.icon || defaultIcon,
      badge: data.badge || defaultBadge,
      tag,
      renotify: true,
      requireInteraction: params.role === 'admin',
      vibrate: [200, 100, 200],
      timestamp,
      data: {
        url: data.url || (params.role === 'admin' ? '/admin' : '/?openChat=1'),
        role: params.role,
        playerId: data.playerId || '',
        messageId: data.messageId || '',
      },
    };

    try {
      await swReg.showNotification(title, options);
    } catch {
      await swReg.showNotification(title, {
        body,
        icon: data.icon || defaultIcon,
        badge: data.badge || defaultIcon,
        tag,
        data: options.data,
      });
    }
  };

  isSupported()
    .then((supported) => {
      if (!active || !supported) return;
      const messaging = getMessaging(app);
      unsubFcm = onMessage(messaging, (payload: MessagePayload) => {
        const data = (payload.data || {}) as Record<string, string>;
        void handleIncoming(
          data,
          payload.notification?.title,
          payload.notification?.body,
        );
      });
    })
    .catch(() => {});

  const onSwMessage = (event: MessageEvent) => {
    const msg = event.data;
    if (!msg) return;
    if (msg.type === 'MILON_PUSH_SUB_CHANGED') {
      params.onSubscriptionChanged?.();
      return;
    }
    if (msg.type === 'MILON_PLAY_SOUND') {
      if (msg.role && msg.role !== params.role) return;
      const evKey = typeof msg.eventKey === 'string' && msg.eventKey ? msg.eventKey : `sw:${Date.now()}`;
      const scKey =
        params.role === 'admin' && typeof msg.playerId === 'string' && msg.playerId
          ? `adm_chat:${msg.playerId}`
          : undefined;
      void playNotificationSound({
        role: params.role,
        eventKey: evKey,
        scopeKey: scKey,
        scopeCooldownMs: 3500,
      });
      return;
    }
    if (msg.type !== 'MILON_FOREGROUND_PUSH' || !msg.data) return;
    void handleIncoming(msg.data as Record<string, string>);
  };

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', onSwMessage);
  }

  return () => {
    active = false;
    unsubFcm?.();
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
  };
}

async function postPushWithKeepaliveAndRetry(
  url: string,
  headers: Record<string, string>,
  body: string,
): Promise<void> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      keepalive: true,
      headers,
      body,
    });
    if (res.ok || res.status < 500) return;
  } catch {
    // Retry once below if page remains open
  }
  await new Promise((resolve) => setTimeout(resolve, 1200));
  try {
    await fetch(url, {
      method: 'POST',
      keepalive: true,
      headers,
      body,
    });
  } catch {
    // Non-fatal: Firestore chat message is already saved
  }
}

export async function triggerAdminPushForPlayerMessage(
  playerId: string,
  messageId: string,
): Promise<void> {
  await postPushWithKeepaliveAndRetry(
    '/api/push/notify-admin',
    { 'Content-Type': 'application/json' },
    JSON.stringify({ playerId, messageId }),
  );
}

export async function triggerPlayerPushForAdminReply(
  playerId: string,
  messageId: string,
): Promise<void> {
  try {
    const user = auth.currentUser;
    if (!user) return;
    const idToken = await user.getIdToken();
    await postPushWithKeepaliveAndRetry(
      '/api/push/notify-player',
      {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      JSON.stringify({ playerId, messageId }),
    );
  } catch {
    // Non-fatal: Firestore reply is already saved
  }
}

export interface PushServerStatusResponse {
  configured: boolean;
  mode: string;
  credentialsPresent?: boolean;
  firestoreReachable?: boolean;
  vapidConfigured?: boolean;
  saProjectMatches?: boolean | null;
  diagnosticCode?: string;
  diagnosticDetail?: string;
}

export async function fetchPushServerStatus(): Promise<PushServerStatusResponse | null> {
  try {
    const res = await fetch('/api/push/status', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as PushServerStatusResponse;
  } catch {
    return null;
  }
}

export async function triggerAdminTestPush(): Promise<{
  ok: boolean;
  sentCount?: number;
  failedCount?: number;
  error?: string;
}> {
  try {
    const user = auth.currentUser;
    if (!user) {
      return { ok: false, error: 'Please sign in as Admin first.' };
    }
    const idToken = await user.getIdToken();
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({}),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      sentCount?: number;
      failedCount?: number;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        sentCount: data.sentCount || 0,
        failedCount: data.failedCount || 0,
        error: data.error || `Server returned ${res.status}`,
      };
    }
    return {
      ok: true,
      sentCount: data.sentCount || 0,
      failedCount: data.failedCount || 0,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Test notification request failed.',
    };
  }
}
