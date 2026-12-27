import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellOff, X } from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import {
  PageView,
  PlatformItem,
  INITIAL_PLATFORMS,
  ConversationRecord,
  ChatMessageRecord,
  WelcomeMessageItem,
  HubPublicConfig,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { PlatformsPage } from './pages/PlatformsPage';
import { RulesPage } from './pages/RulesPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { LiveChatWidget } from './components/LiveChatWidget';
import { OfflineIndicator } from './components/PWAInstallButton';
import { PlayerInstallPopup } from './components/InstallPopups';
import { PlayerBenefitsDrawer } from './components/PlayerBenefitsDrawer';
import { getExistingPlayerId, getOrCreatePlayerId } from './services/playerIdentity';
import {
  hasMarkedAppInstalled,
  isStandaloneMode,
  registerPwaServiceWorker,
  syncManifestForRoute,
} from './services/pwaService';
import { playNotificationSound } from './services/notificationSoundService';
import {
  DEFAULT_HUB_PUBLIC_CONFIG,
  subscribeHubPublicConfig,
} from './services/hubFeaturesService';
import {
  checkPushCapability,
  disablePushNotifications,
  enablePushNotifications,
  getBrowserPermissionState,
  getLocalPushPreference,
  markPushPermissionRevokedInFirestore,
  subscribeForegroundPushMessages,
  syncPushTokenIfGranted,
  type PushEnableResult,
} from './services/pushNotificationService';
import { subscribePlatforms } from './services/platformService';
import {
  DEFAULT_WELCOME_MESSAGES,
  subscribeWelcomeMessages,
} from './services/welcomeMessageService';
import {
  ensurePlayerConversation,
  sendOfflinePresenceBeacon,
  subscribeMessages,
  subscribePlayerConversation,
  syncPlayerDeviceStatus,
  updatePlayerPresence,
} from './services/chatService';

function resolveInitialPage(): PageView {
  if (typeof window === 'undefined') return 'home';
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (hash === 'platforms' || hash === 'rules' || hash === 'admin') {
    return hash;
  }
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (path === '/admin') return 'admin';
  if (path === '/platforms') return 'platforms';
  if (path === '/rules') return 'rules';
  return 'home';
}

export default function App() {
  const [currentPage, setCurrentPage] = useState<PageView>(resolveInitialPage);
  const [playerId, setPlayerId] = useState<string | null>(() => getExistingPlayerId());

  const [platforms, setPlatforms] = useState<PlatformItem[]>(INITIAL_PLATFORMS);
  const [platformsLoading, setPlatformsLoading] = useState(true);
  const [isSeededInFirestore, setIsSeededInFirestore] = useState(false);

  const [welcomeMessages, setWelcomeMessages] = useState<WelcomeMessageItem[]>(
    DEFAULT_WELCOME_MESSAGES,
  );
  const [isWelcomeSeededInFirestore, setIsWelcomeSeededInFirestore] = useState(false);

  const [conversation, setConversation] = useState<ConversationRecord | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [pendingMessages, setPendingMessages] = useState<ChatMessageRecord[]>([]);
  const [chatSyncError, setChatSyncError] = useState<string | null>(null);

  const [chatOpen, setChatOpen] = useState(false);
  const [chatPlatformContext, setChatPlatformContext] = useState('');
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const playerMsgsInitForRef = useRef<string | null>(null);
  const knownPlayerMsgIdsRef = useRef<Set<string>>(new Set());

  const [playerPushEnabled, setPlayerPushEnabled] = useState(false);
  const [playerPushPermission, setPlayerPushPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserPermissionState());
  const [playerPushSupported, setPlayerPushSupported] = useState(false);
  const [playerRequiresIosHome, setPlayerRequiresIosHome] = useState(false);
  const [playerHasVapidKey, setPlayerHasVapidKey] = useState(false);
  const [playerPushBusy, setPlayerPushBusy] = useState(false);
  const [playerPushFeedback, setPlayerPushFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [hubConfig, setHubConfig] = useState<HubPublicConfig>(DEFAULT_HUB_PUBLIC_CONFIG);
  const [installPopupForceOpen, setInstallPopupForceOpen] = useState(false);
  const [benefitsOpen, setBenefitsOpen] = useState(false);
  const [benefitsTab, setBenefitsTab] = useState<'bonus' | 'cashout'>('bonus');
  const [pushPromptDismissedForView, setPushPromptDismissedForView] = useState(false);
  const lastSyncedDeviceStatusRef = useRef<{
    playerId: string;
    appInstalled: boolean;
    notificationStatus: 'on' | 'off' | 'blocked';
  } | null>(null);

  const isPlayerView = currentPage !== 'admin';

  // Sync clean canonical URLs for shareable/indexable navigation while preserving hash compatibility
  const handleNavigate = useCallback((page: PageView) => {
    setCurrentPage(page);
    const targetPath = page === 'home' ? '/' : `/${page}`;
    if (window.location.pathname !== targetPath || window.location.hash) {
      window.history.pushState(null, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onRouteChange = () => setCurrentPage(resolveInitialPage());
    window.addEventListener('hashchange', onRouteChange);
    window.addEventListener('popstate', onRouteChange);
    return () => {
      window.removeEventListener('hashchange', onRouteChange);
      window.removeEventListener('popstate', onRouteChange);
    };
  }, []);

  useEffect(() => {
    syncManifestForRoute(currentPage === 'admin');
  }, [currentPage]);

  useEffect(() => {
    return subscribeHubPublicConfig(setHubConfig);
  }, []);

  const initializePlayerIdentity = useCallback((): string => {
    const id = getOrCreatePlayerId();
    setPlayerId((prev) => (prev === id ? prev : id));
    void ensurePlayerConversation(id);
    return id;
  }, []);

  // Register unified PWA + FCM Service Worker and handle notification click deep-links
  useEffect(() => {
    void registerPwaServiceWorker();

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('openChat') === '1' && !window.location.pathname.startsWith('/admin')) {
        initializePlayerIdentity();
        setChatOpen(true);
        const cleanPath = window.location.pathname || '/';
        window.history.replaceState(null, '', cleanPath);
      }
    }

    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || msg.type !== 'MILON_OPEN_CHAT') return;
      if (msg.role === 'admin') {
        const pid = typeof msg.playerId === 'string' ? msg.playerId : '';
        const targetSearch = pid ? `?playerId=${encodeURIComponent(pid)}` : '';
        const target = `/admin${targetSearch}`;
        setCurrentPage('admin');
        if (window.location.pathname !== '/admin' || window.location.search !== targetSearch) {
          window.history.pushState(null, '', target);
        }
        window.dispatchEvent(
          new CustomEvent('milon:open-admin-player', { detail: { playerId: pid } }),
        );
      } else {
        setCurrentPage((prev) => (prev === 'admin' ? 'home' : prev));
        if (window.location.pathname.startsWith('/admin')) {
          window.history.pushState(null, '', '/');
        }
        initializePlayerIdentity();
        setChatOpen(true);
      }
    };

    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, [initializePlayerIdentity]);

  // Sync player push notification capabilities & active token when on player views
  useEffect(() => {
    if (!isPlayerView) return;
    let active = true;
    let promptAttempted = false;
    let promptInFlight = false;
    let removeGestureFallback: (() => void) | null = null;
    let permissionStatusRef: PermissionStatus | null = null;

    const cleanupGestureFallback = () => {
      if (removeGestureFallback) {
        removeGestureFallback();
        removeGestureFallback = null;
      }
    };

    const attemptAutoEnable = async (fromUserGesture: boolean) => {
      if (!active || promptInFlight) return;
      if (getLocalPushPreference('player') === 'disabled') return;
      if (getBrowserPermissionState() !== 'default') {
        cleanupGestureFallback();
        return;
      }

      promptInFlight = true;
      const startedAt = Date.now();
      try {
        const directPermission = await Notification.requestPermission();
        if (!active) return;

        setPlayerPushPermission(directPermission);
        const effectivePlayerId = playerId || getOrCreatePlayerId();

        if (directPermission === 'granted') {
          cleanupGestureFallback();
          setPushPromptDismissedForView(false);
          const res = await enablePushNotifications({
            role: 'player',
            playerId: effectivePlayerId,
          });
          if (!active) return;
          setPlayerPushPermission(res.permission);
          if (res.ok) {
            setPlayerPushEnabled(true);
            setPlayerPushFeedback(null);
          }
        } else if (directPermission === 'denied') {
          setPlayerPushEnabled(false);
          void markPushPermissionRevokedInFirestore({
            role: 'player',
            playerId: effectivePlayerId,
          });
          cleanupGestureFallback();
        } else {
          const elapsed = Date.now() - startedAt;
          // If the browser immediately suppressed an automatic prompt without a gesture,
          // retry once on the player's first click (bubble phase so Live Chat clicks finish first).
          if (!fromUserGesture && elapsed < 350 && !removeGestureFallback) {
            const onFirstGesture = () => {
              cleanupGestureFallback();
              void attemptAutoEnable(true);
            };
            window.addEventListener('click', onFirstGesture, { once: true, passive: true });
            removeGestureFallback = () => {
              window.removeEventListener('click', onFirstGesture);
            };
          } else {
            cleanupGestureFallback();
          }
        }
      } finally {
        promptInFlight = false;
      }
    };

    const refreshPushState = async () => {
      const cap = await checkPushCapability();
      if (!active) return;
      setPlayerPushSupported(cap.supported);
      setPlayerRequiresIosHome(cap.requiresIosHomeScreen);
      setPlayerPushPermission(cap.permission);
      setPlayerHasVapidKey(cap.hasVapidKey);

      if (cap.supported && cap.hasVapidKey && cap.permission === 'granted') {
        cleanupGestureFallback();
        const effectivePlayerId = playerId || getOrCreatePlayerId();
        const synced = await syncPushTokenIfGranted({
          role: 'player',
          playerId: effectivePlayerId,
        });
        if (active) setPlayerPushEnabled(synced.enabled);
      } else {
        if (playerId && cap.permission === 'denied') {
          void markPushPermissionRevokedInFirestore({ role: 'player', playerId });
        }
        if (active) setPlayerPushEnabled(false);

        if (
          cap.supported &&
          !cap.requiresIosHomeScreen &&
          cap.hasVapidKey &&
          cap.permission === 'default' &&
          getLocalPushPreference('player') !== 'disabled' &&
          !promptAttempted
        ) {
          promptAttempted = true;
          void attemptAutoEnable(false);
        }
      }
    };

    void refreshPushState();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshPushState();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Watch browser notification permission changes (e.g., Allow clicked from address bar)
    const onPermissionChange = () => {
      if (!active) return;
      void refreshPushState();
    };
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((status) => {
          if (!active) return;
          permissionStatusRef = status;
          status.addEventListener('change', onPermissionChange);
        })
        .catch(() => {
          // Ignore browsers without permissions query support for notifications
        });
    }

    const unsubForeground = subscribeForegroundPushMessages({
      role: 'player',
      shouldSuppressNotification: () =>
        chatOpenRef.current &&
        document.visibilityState === 'visible' &&
        document.hasFocus(),
      onSubscriptionChanged: () => {
        void refreshPushState();
      },
    });

    return () => {
      active = false;
      cleanupGestureFallback();
      document.removeEventListener('visibilitychange', onVisibility);
      permissionStatusRef?.removeEventListener('change', onPermissionChange);
      unsubForeground();
    };
  }, [isPlayerView, playerId]);

  const handleEnablePlayerPush = useCallback(async (): Promise<PushEnableResult> => {
    const activePlayerId = initializePlayerIdentity();
    setPlayerPushBusy(true);
    setPlayerPushFeedback(null);
    try {
      const res = await enablePushNotifications({ role: 'player', playerId: activePlayerId });
      setPlayerPushPermission(res.permission);
      if (res.ok) {
        setPlayerPushEnabled(true);
        setPlayerPushFeedback({
          type: 'success',
          text: 'Instant reply notifications enabled on this device.',
        });
      } else {
        setPlayerPushEnabled(false);
        if (res.error) {
          setPlayerPushFeedback({ type: 'error', text: res.error });
        }
      }
      return res;
    } finally {
      setPlayerPushBusy(false);
    }
  }, [initializePlayerIdentity]);

  const handleDisablePlayerPush = useCallback(async () => {
    if (!playerId) return;
    setPlayerPushBusy(true);
    setPlayerPushFeedback(null);
    try {
      await disablePushNotifications({ role: 'player', playerId });
      setPlayerPushEnabled(false);
      setPlayerPushFeedback({
        type: 'success',
        text: 'Notifications paused on this device.',
      });
    } finally {
      setPlayerPushBusy(false);
    }
  }, [playerId]);

  // Keep SEO title, meta description, canonical URL, OpenGraph, Twitter, robots, and structured data synced per route
  useEffect(() => {
    const seoByPage: Record<
      PageView,
      { title: string; description: string; robots: string }
    > = {
      home: {
        title: 'MILON Gaming Hub — Official Platforms & Live Support',
        description:
          'Explore verified MILON Gaming Hub platforms including Ultra Panda, Vblink, Game Vault, Juwa, Orion Stars, Fire Kirin, and Panda Master with 24/7 live chat.',
        robots: 'index, follow',
      },
      platforms: {
        title: 'MILON Gaming Platforms — Official Web & Download Links',
        description:
          'Browse the complete MILON Gaming Hub directory for official web portals, download links, live status, and instant player support across every game room.',
        robots: 'index, follow',
      },
      rules: {
        title: 'MILON Rules & Fair Play Guidelines — Player Support',
        description:
          'Read MILON Gaming Hub fair play policies, account security rules, file-sharing guidelines, and responsible gaming standards for safe player support.',
        robots: 'index, follow',
      },
      admin: {
        title: 'MILON Admin Panel — Private Command Center',
        description: 'Private authenticated administration console for MILON Gaming Hub.',
        robots: 'noindex, nofollow',
      },
    };

    const meta = seoByPage[currentPage];
    const routePath = currentPage === 'home' ? '/' : `/${currentPage}`;
    const canonicalUrl = `https://www.milongaminghub.online${routePath}`;

    document.title = meta.title;

    const setMetaTag = (attrName: 'name' | 'property', attrValue: string, content: string) => {
      let el = document.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attrName, attrValue);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    setMetaTag('name', 'description', meta.description);
    setMetaTag('name', 'robots', meta.robots);
    setMetaTag('property', 'og:url', canonicalUrl);
    setMetaTag('property', 'og:title', meta.title);
    setMetaTag('property', 'og:description', meta.description);
    setMetaTag('name', 'twitter:title', meta.title);
    setMetaTag('name', 'twitter:description', meta.description);

    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = canonicalUrl;

    const scriptId = 'milon-page-jsonld';
    const existingScript = document.getElementById(scriptId);
    if (currentPage === 'admin') {
      existingScript?.remove();
      return;
    }

    const structuredData =
      currentPage === 'platforms'
        ? {
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': 'CollectionPage',
                name: meta.title,
                url: canonicalUrl,
                description: meta.description,
                isPartOf: { '@id': 'https://www.milongaminghub.online/#website' },
              },
              {
                '@type': 'ItemList',
                name: 'MILON Featured Gaming Platforms',
                itemListElement: platforms.map((item, idx) => ({
                  '@type': 'ListItem',
                  position: idx + 1,
                  name: item.name,
                  url: item.webUrl || item.downloadUrl || canonicalUrl,
                })),
              },
              {
                '@type': 'BreadcrumbList',
                itemListElement: [
                  {
                    '@type': 'ListItem',
                    position: 1,
                    name: 'Home',
                    item: 'https://www.milongaminghub.online/',
                  },
                  {
                    '@type': 'ListItem',
                    position: 2,
                    name: 'Platforms',
                    item: 'https://www.milongaminghub.online/platforms',
                  },
                ],
              },
            ],
          }
        : currentPage === 'rules'
          ? {
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'WebPage',
                  name: meta.title,
                  url: canonicalUrl,
                  description: meta.description,
                  isPartOf: { '@id': 'https://www.milongaminghub.online/#website' },
                },
                {
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    {
                      '@type': 'ListItem',
                      position: 1,
                      name: 'Home',
                      item: 'https://www.milongaminghub.online/',
                    },
                    {
                      '@type': 'ListItem',
                      position: 2,
                      name: 'Rules & Guidelines',
                      item: 'https://www.milongaminghub.online/rules',
                    },
                  ],
                },
              ],
            }
          : {
              '@context': 'https://schema.org',
              '@type': 'WebPage',
              name: meta.title,
              url: canonicalUrl,
              description: meta.description,
              isPartOf: { '@id': 'https://www.milongaminghub.online/#website' },
            };

    const jsonScript = existingScript ?? document.createElement('script');
    jsonScript.id = scriptId;
    jsonScript.setAttribute('type', 'application/ld+json');
    jsonScript.textContent = JSON.stringify(structuredData);
    if (!existingScript) {
      document.head.appendChild(jsonScript);
    }
  }, [currentPage, platforms]);

  // Subscribe to gaming platforms
  useEffect(() => {
    const unsub = subscribePlatforms(
      (list, seeded) => {
        setPlatforms(list);
        setIsSeededInFirestore(seeded);
        setPlatformsLoading(false);
      },
      () => {
        setPlatformsLoading(false);
      },
    );
    return unsub;
  }, []);

  // Subscribe to customizable welcome messages
  useEffect(() => {
    const unsub = subscribeWelcomeMessages((items, seeded) => {
      setWelcomeMessages(items);
      setIsWelcomeSeededInFirestore(seeded);
    });
    return unsub;
  }, []);

  // Subscribe to existing player conversation + presence tracking ONLY once a Player ID exists
  useEffect(() => {
    if (!isPlayerView || !playerId) return;
    let active = true;

    // Re-confirm online presence shortly after mount in case a quick browser refresh
    // sent a pagehide beacon that raced with initial mount.
    const refreshConfirmId = window.setTimeout(() => {
      if (active && navigator.onLine !== false) {
        updatePlayerPresence(playerId, true);
      }
    }, 2000);

    const unsubConv = subscribePlayerConversation(playerId, (conv) => {
      if (active) setConversation(conv);
    });
    const unsubMsgs = subscribeMessages(
      playerId,
      (msgs) => {
        if (!active) return;
        setChatSyncError(null);
        setMessages(msgs);
        setMessagesLoaded(true);

        if (playerMsgsInitForRef.current !== playerId) {
          playerMsgsInitForRef.current = playerId;
          knownPlayerMsgIdsRef.current = new Set(msgs.map((m) => m.id));
        } else {
          for (const m of msgs) {
            if (!knownPlayerMsgIdsRef.current.has(m.id)) {
              knownPlayerMsgIdsRef.current.add(m.id);
              if (m.sender === 'admin') {
                void playNotificationSound({
                  role: 'player',
                  eventKey: `msg:${m.id}`,
                });
              }
            }
          }
        }

        const confirmedIds = new Set(msgs.map((m) => m.id));
        setPendingMessages((prev) =>
          prev.some((p) => confirmedIds.has(p.id))
            ? prev.filter((p) => !confirmedIds.has(p.id))
            : prev,
        );
      },
      (err) => {
        if (active) {
          setMessagesLoaded(true);
          setChatSyncError(err.message);
        }
      },
    );

    let bonusStatusInit = false;
    let prevBonusStatus = '';
    const unsubBonusClaim = onSnapshot(
      doc(db, 'bonus_claims', playerId),
      (snap) => {
        if (!active) return;
        const nextStatus = snap.exists() ? String(snap.data()?.status || '') : '';
        if (!bonusStatusInit) {
          bonusStatusInit = true;
          prevBonusStatus = nextStatus;
          return;
        }
        if (nextStatus && nextStatus !== prevBonusStatus) {
          prevBonusStatus = nextStatus;
          if (nextStatus === 'credited' || nextStatus === 'revoked') {
            void playNotificationSound({
              role: 'player',
              eventKey: `bonus_status:${playerId}:${nextStatus}`,
            });
          }
        }
      },
      () => {
        // Non-fatal
      },
    );

    // Heartbeat every 15s while connected (even across tab switches) so Admin sees accurate Online status
    const heartbeatId = window.setInterval(() => {
      if (navigator.onLine !== false) {
        updatePlayerPresence(playerId, true);
      }
    }, 15_000);

    const onOnline = () => {
      updatePlayerPresence(playerId, true);
    };

    const onPageHide = () => {
      sendOfflinePresenceBeacon(playerId);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);

    return () => {
      active = false;
      playerMsgsInitForRef.current = null;
      knownPlayerMsgIdsRef.current.clear();
      clearTimeout(refreshConfirmId);
      clearInterval(heartbeatId);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      sendOfflinePresenceBeacon(playerId);
      unsubConv();
      unsubMsgs();
      unsubBonusClaim();
    };
  }, [playerId, isPlayerView]);

  // Keep player's appInstalled & notificationStatus synced on their conversation doc for Admin player list
  useEffect(() => {
    if (!isPlayerView || !playerId) return;
    const syncNow = () => {
      const appInstalled = isStandaloneMode() || hasMarkedAppInstalled('player');
      const notificationStatus: 'on' | 'off' | 'blocked' =
        playerPushEnabled && playerPushPermission === 'granted'
          ? 'on'
          : playerPushPermission === 'denied'
            ? 'blocked'
            : 'off';
      const prev = lastSyncedDeviceStatusRef.current;
      if (
        prev &&
        prev.playerId === playerId &&
        prev.appInstalled === appInstalled &&
        prev.notificationStatus === notificationStatus
      ) {
        return;
      }
      lastSyncedDeviceStatusRef.current = { playerId, appInstalled, notificationStatus };
      void syncPlayerDeviceStatus(playerId, { appInstalled, notificationStatus });
    };
    syncNow();
    const onAppInstalled = () => {
      lastSyncedDeviceStatusRef.current = null;
      syncNow();
    };
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [isPlayerView, playerId, playerPushEnabled, playerPushPermission]);

  const mergedMessages = useMemo(() => {
    if (pendingMessages.length === 0) return messages;
    const seen = new Set(messages.map((m) => m.id));
    const extras = pendingMessages.filter((p) => !seen.has(p.id));
    if (extras.length === 0) return messages;
    return [...messages, ...extras].sort(
      (a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
    );
  }, [messages, pendingMessages]);

  const handleOptimisticMessage = useCallback((msg: ChatMessageRecord) => {
    setPendingMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }, []);

  const handleRollbackOptimisticMessage = useCallback((msgId: string) => {
    setPendingMessages((prev) => prev.filter((m) => m.id !== msgId));
  }, []);

  const handleOpenChat = useCallback(
    (platformContext?: string) => {
      if (platformContext) {
        setChatPlatformContext(platformContext);
      }
      setInstallPopupForceOpen(false);
      setBenefitsOpen(false);
      setChatOpen(true);
      try {
        initializePlayerIdentity();
      } catch (err) {
        console.warn('Could not initialize player identity while opening chat:', err);
      }
    },
    [initializePlayerIdentity],
  );

  const handleContactAction = useCallback(() => {
    initializePlayerIdentity();
  }, [initializePlayerIdentity]);

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#05040A] text-[#F8F7FC] overflow-x-clip">
        <Navbar
          currentPage={currentPage}
          socialLinks={hubConfig}
          onNavigate={handleNavigate}
          onOpenChat={() => handleOpenChat()}
          onContactAction={handleContactAction}
          onOpenInstallPopup={() => setInstallPopupForceOpen(true)}
          onOpenBenefits={(tab = 'bonus') => {
            setBenefitsTab(tab);
            setBenefitsOpen(true);
          }}
          unreadCount={conversation?.unreadByPlayer || 0}
        />

        <main className="flex-1">
          {currentPage === 'home' && (
            <HomePage
              platforms={platforms}
              socialLinks={hubConfig}
              onNavigate={handleNavigate}
              onOpenChat={handleOpenChat}
              onContactAction={handleContactAction}
            />
          )}
          {currentPage === 'platforms' && (
            <PlatformsPage
              platforms={platforms}
              loading={platformsLoading}
              onOpenChat={handleOpenChat}
            />
          )}
          {currentPage === 'rules' && (
            <RulesPage onOpenChat={() => handleOpenChat()} />
          )}
          {currentPage === 'admin' && (
            <AdminDashboard
              platforms={platforms}
              isSeededInFirestore={isSeededInFirestore}
              welcomeMessages={welcomeMessages}
              isWelcomeSeededInFirestore={isWelcomeSeededInFirestore}
              onRedirectHome={() => handleNavigate('home')}
            />
          )}
        </main>

        <Footer
          socialLinks={hubConfig}
          onNavigate={handleNavigate}
          onOpenChat={() => handleOpenChat()}
          onContactAction={handleContactAction}
        />

        {isPlayerView &&
          !chatOpen &&
          !pushPromptDismissedForView &&
          !(playerPushEnabled && playerPushPermission === 'granted') &&
          ((playerPushSupported && playerHasVapidKey) || playerRequiresIosHome) && (
            <div
              role="region"
              aria-label="Notification permission prompt"
              className="fixed bottom-20 left-4 right-4 sm:right-auto sm:w-[360px] z-[45] milon-glass rounded-2xl border border-[#FFD24A]/45 p-3.5 shadow-[0_18px_45px_rgba(0,0,0,0.85)]"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      playerPushPermission === 'denied'
                        ? 'bg-[#EF4444]/15 text-[#F87171] border border-[#EF4444]/35'
                        : 'bg-[#FFD24A]/15 text-[#FFD24A] border border-[#FFD24A]/35'
                    }`}
                  >
                    {playerPushPermission === 'denied' ? (
                      <BellOff className="w-4 h-4" />
                    ) : (
                      <Bell className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-extrabold text-white">
                      {playerPushPermission === 'denied'
                        ? 'Notifications are blocked'
                        : 'Allow instant reply alerts'}
                    </p>
                    <p className="text-[11px] text-[#C4C0D8] leading-snug">
                      {playerPushPermission === 'denied'
                        ? 'Tap the lock/site settings icon in your browser bar, set Notifications to Allow, then refresh.'
                        : playerRequiresIosHome
                          ? 'Add this app to your iPhone Home Screen, then open it to enable instant alerts.'
                          : 'Tap Allow so you get instant alerts when support replies to your chat.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPushPromptDismissedForView(true)}
                  aria-label="Close notification prompt"
                  className="p-1 rounded-lg text-[#9B9EB2] hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {playerPushPermission !== 'denied' && !playerRequiresIosHome && (
                <div className="mt-2.5 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPushPromptDismissedForView(true)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#A5A0BD] hover:text-white cursor-pointer"
                  >
                    Not now
                  </button>
                  <button
                    type="button"
                    disabled={playerPushBusy}
                    onClick={() => {
                      void handleEnablePlayerPush();
                    }}
                    className="milon-btn-gold px-3.5 py-1.5 rounded-lg text-[11px] font-extrabold disabled:opacity-50 cursor-pointer"
                  >
                    {playerPushBusy ? 'Enabling...' : 'Allow Notifications'}
                  </button>
                </div>
              )}
            </div>
          )}

        <OfflineIndicator />

        {currentPage !== 'admin' && (
          <LiveChatWidget
            playerId={playerId}
            conversation={conversation}
            messages={mergedMessages}
            messagesLoaded={messagesLoaded}
            welcomeMessages={welcomeMessages}
            isOpen={chatOpen}
            platformContext={chatPlatformContext}
            syncError={chatSyncError}
            onOpen={() => handleOpenChat()}
            onClose={() => setChatOpen(false)}
            onEnsurePlayerId={initializePlayerIdentity}
            onClearContext={() => setChatPlatformContext('')}
            onOptimisticMessage={handleOptimisticMessage}
            onRollbackOptimisticMessage={handleRollbackOptimisticMessage}
            pushSettings={{
              enabled: playerPushEnabled,
              permission: playerPushPermission,
              supported: playerPushSupported,
              requiresIosHomeScreen: playerRequiresIosHome,
              hasVapidKey: playerHasVapidKey,
              busy: playerPushBusy,
              feedback: playerPushFeedback,
              onEnable: handleEnablePlayerPush,
              onDisable: handleDisablePlayerPush,
            }}
            socialLinks={hubConfig}
            onOpenBenefits={(tab = 'bonus') => {
              setBenefitsTab(tab);
              setBenefitsOpen(true);
            }}
          />
        )}

        {currentPage !== 'admin' && (
          <>
            <PlayerInstallPopup
              config={hubConfig}
              playerId={playerId}
              forceOpen={installPopupForceOpen}
              onCloseForceOpen={() => setInstallPopupForceOpen(false)}
              onOpenBenefits={() => {
                setBenefitsTab('bonus');
                setBenefitsOpen(true);
              }}
            />
            <PlayerBenefitsDrawer
              isOpen={benefitsOpen}
              initialTab={benefitsTab}
              onClose={() => setBenefitsOpen(false)}
              playerId={playerId}
              displayName={conversation?.displayName}
              config={hubConfig}
              platforms={platforms}
              onEnsurePlayerId={initializePlayerIdentity}
              onOpenInstallPopup={() => setInstallPopupForceOpen(true)}
            />
          </>
        )}
      </div>
    </ErrorBoundary>
  );
}
