import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import type { InstallPlatform } from '../types';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<(ev: BeforeInstallPromptEvent | null) => void>();

function notifyPromptListeners(ev: BeforeInstallPromptEvent | null) {
  sharedDeferredPrompt = ev;
  promptListeners.forEach((cb) => cb(ev));
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    notifyPromptListeners(e as BeforeInstallPromptEvent);
  });

  window.addEventListener('appinstalled', () => {
    notifyPromptListeners(null);
    const role: 'admin' | 'player' = window.location.pathname.startsWith('/admin')
      ? 'admin'
      : 'player';
    markAppInstalled(role);
  });
}

export function registerPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (swRegistrationPromise) return swRegistrationPromise;

  swRegistrationPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (reg: ServiceWorkerRegistration | null) => {
      if (!settled) {
        settled = true;
        resolve(reg);
      }
    };

    try {
      registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
          if (registration) {
            finish(registration);
          }
        },
        onRegisterError() {
          finish(null);
        },
      });
    } catch {
      finish(null);
    }

    navigator.serviceWorker.ready
      .then((reg) => finish(reg))
      .catch(() => finish(null));

    window.setTimeout(() => {
      navigator.serviceWorker
        .getRegistration('/')
        .then((reg) => finish(reg || null))
        .catch(() => finish(null));
    }, 4500);
  });

  return swRegistrationPromise;
}

export async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  const reg = await registerPwaServiceWorker();
  if (reg) return reg;
  try {
    return await navigator.serviceWorker.ready;
  } catch {
    return (await navigator.serviceWorker.getRegistration('/')) || null;
  }
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIOSDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isAppleMobile = /iphone|ipad|ipod/.test(ua);
  const isIPadOSDesktopUA =
    window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  return isAppleMobile || isIPadOSDesktopUA;
}

export function detectInstallPlatform(): InstallPlatform {
  if (typeof window === 'undefined') return 'other';
  if (isIOSDevice()) return 'ios';
  const ua = window.navigator.userAgent.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('windows') || ua.includes('win32') || ua.includes('win64')) return 'windows';
  if (ua.includes('macintosh') || ua.includes('mac os x')) return 'mac';
  return 'other';
}

export function detectBrowserName(): string {
  if (typeof window === 'undefined') return 'Browser';
  const ua = window.navigator.userAgent;
  if (/Edg\//i.test(ua)) return 'Microsoft Edge';
  if (/SamsungBrowser\//i.test(ua)) return 'Samsung Internet';
  if (/OPR\//i.test(ua) || /Opera/i.test(ua)) return 'Opera';
  if (/CriOS\//i.test(ua)) return 'Chrome iOS';
  if (/FxiOS\//i.test(ua)) return 'Firefox iOS';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua)) return 'Safari';
  return 'Web Browser';
}

export function getOrCreateInstallDeviceId(role: 'player' | 'admin' = 'player'): string {
  const storageKey =
    role === 'admin' ? 'milon_install_dev_admin_v1' : 'milon_install_dev_player_v1';
  if (typeof window === 'undefined') return `${role}_ssr_dev`;
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const created = `dev_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    window.localStorage.setItem(storageKey, created);
    return created;
  } catch {
    return `dev_mem_${role}_${Date.now().toString(36)}`;
  }
}

export function syncManifestForRoute(isAdminRoute: boolean): void {
  if (typeof document === 'undefined') return;
  const manifestLink = document.getElementById('milon-web-manifest') as HTMLLinkElement | null;
  const appleIcon = document.getElementById('milon-apple-touch-icon') as HTMLLinkElement | null;
  const appleTitle = document.querySelector<HTMLMetaElement>(
    'meta[name="apple-mobile-web-app-title"]',
  );

  const desiredManifest = isAdminRoute ? '/admin-manifest.webmanifest' : '/manifest.webmanifest';
  const desiredAppleIcon = isAdminRoute ? '/admin-apple-touch-icon.png' : '/apple-touch-icon.png';
  const desiredAppleTitle = isAdminRoute ? 'MILON Admin' : 'MILON';

  if (manifestLink && manifestLink.getAttribute('href') !== desiredManifest) {
    manifestLink.setAttribute('href', desiredManifest);
  }
  if (appleIcon && appleIcon.getAttribute('href') !== desiredAppleIcon) {
    appleIcon.setAttribute('href', desiredAppleIcon);
  }
  if (appleTitle && appleTitle.content !== desiredAppleTitle) {
    appleTitle.content = desiredAppleTitle;
  }
}

const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function dismissKey(role: 'player' | 'admin'): string {
  return role === 'admin' ? 'milon_admin_install_dismissed_at' : 'milon_player_install_dismissed_at';
}

function installedKey(role: 'player' | 'admin'): string {
  return role === 'admin' ? 'milon_admin_pwa_installed' : 'milon_player_pwa_installed';
}

export function hasDismissedInstallPopup(role: 'player' | 'admin'): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(dismissKey(role));
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export function dismissInstallPopup(role: 'player' | 'admin'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(dismissKey(role), String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

export function hasMarkedAppInstalled(role: 'player' | 'admin'): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(installedKey(role)) === '1';
  } catch {
    return false;
  }
}

export function markAppInstalled(role: 'player' | 'admin'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(installedKey(role), '1');
  } catch {
    // ignore storage errors
  }
}

export function usePWAInstall(role: 'player' | 'admin' = 'player') {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => sharedDeferredPrompt,
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(
    () => isStandaloneMode() || hasMarkedAppInstalled(role),
  );
  const [isIOS, setIsIOS] = useState<boolean>(() => isIOSDevice());
  const [platform, setPlatform] = useState<InstallPlatform>(() => detectInstallPlatform());

  useEffect(() => {
    setIsInstalled(isStandaloneMode() || hasMarkedAppInstalled(role));
    setIsIOS(isIOSDevice());
    setPlatform(detectInstallPlatform());
    setDeferredPrompt(sharedDeferredPrompt);

    const listener = (ev: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(ev);
    };
    promptListeners.add(listener);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = () => {
      if (isStandaloneMode()) {
        markAppInstalled(role);
        setIsInstalled(true);
      }
    };

    const handleAppInstalled = () => {
      markAppInstalled(role);
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    mediaQuery.addEventListener?.('change', handleDisplayChange);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      promptListeners.delete(listener);
      mediaQuery.removeEventListener?.('change', handleDisplayChange);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [role]);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = deferredPrompt || sharedDeferredPrompt;
    if (!promptEvent) return 'unavailable';
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      markAppInstalled(role);
      setIsInstalled(true);
      notifyPromptListeners(null);
      return 'accepted';
    }
    return 'dismissed';
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isStandalone: isStandaloneMode(),
    isIOS,
    platform,
    browserName: detectBrowserName(),
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
