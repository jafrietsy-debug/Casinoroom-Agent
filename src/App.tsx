import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PageView,
  PlatformItem,
  INITIAL_PLATFORMS,
  ConversationRecord,
  ChatMessageRecord,
  WelcomeMessageItem,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { PlatformsPage } from './pages/PlatformsPage';
import { RulesPage } from './pages/RulesPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { LiveChatWidget } from './components/LiveChatWidget';
import { getOrCreatePlayerId } from './services/playerIdentity';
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
  const [playerId] = useState<string>(() => getOrCreatePlayerId());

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

  const isPlayerView = currentPage !== 'admin';

  // Sync URL cleanly for shareable navigation and clean redirects from private /admin
  const handleNavigate = useCallback((page: PageView) => {
    setCurrentPage(page);
    if (window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    window.location.hash = page === 'home' ? '' : `#/${page}`;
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

  // Initialize anonymous player conversation + real-time presence tracking (public player views only)
  useEffect(() => {
    if (!isPlayerView) return;
    let active = true;
    ensurePlayerConversation(playerId);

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
      clearTimeout(refreshConfirmId);
      clearInterval(heartbeatId);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      sendOfflinePresenceBeacon(playerId);
      unsubConv();
      unsubMsgs();
    };
  }, [playerId, isPlayerView]);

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

  const handleOpenChat = (platformContext?: string) => {
    if (platformContext) {
      setChatPlatformContext(platformContext);
    }
    setChatOpen(true);
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#05040A] text-[#F8F7FC] overflow-x-clip">
        <Navbar
          currentPage={currentPage}
          onNavigate={handleNavigate}
          onOpenChat={() => handleOpenChat()}
          unreadCount={conversation?.unreadByPlayer || 0}
        />

        <main className="flex-1">
          {currentPage === 'home' && (
            <HomePage
              platforms={platforms}
              onNavigate={handleNavigate}
              onOpenChat={handleOpenChat}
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

        <Footer onNavigate={handleNavigate} onOpenChat={() => handleOpenChat()} />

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
            onOpen={() => setChatOpen(true)}
            onClose={() => setChatOpen(false)}
            onClearContext={() => setChatPlatformContext('')}
            onOptimisticMessage={handleOptimisticMessage}
            onRollbackOptimisticMessage={handleRollbackOptimisticMessage}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
