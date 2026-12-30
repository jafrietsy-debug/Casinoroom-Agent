import { ClipboardEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  BellOff,
  BellRing,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Database,
  Edit3,
  FileText,
  Image as ImageIcon,
  Loader2,
  LogIn,
  LogOut,
  MessageSquare,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  Smartphone,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import {
  AdminAccountRecord,
  AdminPermissions,
  AdminReplyMeta,
  AdminSession,
  AdminStatus,
  BonusClaimRecord,
  CashoutRequestRecord,
  ChatMessageRecord,
  ConversationRecord,
  HubPublicConfig,
  InstallEventRecord,
  InstallStatsRecord,
  PlatformAccent,
  PlatformAvailability,
  PlatformItem,
  WelcomeMessageItem,
} from '../types';
import {
  createDelegatedAdminAccount,
  createOrUpdateAdminAccount,
  deleteAdminAccount,
  resolveAdminSession,
  subscribeAdminAccounts,
  subscribeAdminsCreatedBy,
} from '../services/adminService';
import {
  deleteChatMessage,
  editChatMessage,
  markAdminRead,
  moveConversationsToTrash,
  moveConversationToTrash,
  permanentlyDeleteConversation,
  permanentlyDeleteConversations,
  restoreConversationFromTrash,
  restoreConversationsFromTrash,
  sendAdminMessage,
  setConversationPinned,
  subscribeAllConversations,
  subscribeMessageMeta,
  subscribeMessages,
  syncServerClockOffset,
  toggleMessagePin,
} from '../services/chatService';
import {
  isAllVisibleSelected,
  isSomeVisibleSelected,
  paginateItems,
  pruneSelectionIds,
  toggleItemSelection,
  toggleSelectAllVisible,
} from '../services/playerListSelection';
import {
  deletePlatform,
  initializeDefaultPlatformsInFirestore,
  savePlatform,
} from '../services/platformService';
import {
  deleteWelcomeMessage,
  initializeDefaultWelcomeMessagesInFirestore,
  reorderWelcomeMessages,
  saveWelcomeMessage,
} from '../services/welcomeMessageService';
import { formatFileSize, uploadChatAttachment } from '../services/attachmentService';
import { isValidPlayerId } from '../services/playerIdentity';
import { CountryBadge } from '../components/CountryBadge';
import {
  buildPushSubscriptionId,
  checkPushCapability,
  disablePushNotifications,
  enablePushNotifications,
  fetchPushServerStatus,
  getBrowserPermissionState,
  markPushPermissionRevokedInFirestore,
  removeAdminPushDevice,
  subscribeAdminPushDevices,
  subscribeForegroundPushMessages,
  syncPushTokenIfGranted,
  triggerAdminTestPush,
  type PushDeviceRecord,
} from '../services/pushNotificationService';
import { MessageBubble } from '../components/MessageBubble';
import { PinnedMessagesBar } from '../components/PinnedMessagesBar';
import { PushNotificationSettingsPanel } from '../components/PushNotificationBanner';
import { PlatformCrest } from '../components/BrandAssets';
import { AdminInstallPopup } from '../components/InstallPopups';
import { AdminSettingsTab } from '../components/AdminSettingsTab';
import { AdminAiAgentTab } from '../components/AdminAiAgentTab';
import {
  dismissPaymentAlert,
  fetchPaymentAlerts,
  type PaymentAlertRecord,
} from '../services/aiTrainingService';
import {
  DEFAULT_HUB_PUBLIC_CONFIG,
  EMPTY_INSTALL_STATS,
  subscribeAllBonusClaims,
  subscribeAllCashoutRequests,
  subscribeHubPublicConfig,
  subscribeInstallEvents,
  subscribeInstallStats,
} from '../services/hubFeaturesService';
import {
  playNotificationSound,
  useNotificationSoundState,
} from '../services/notificationSoundService';

interface AdminDashboardProps {
  platforms: PlatformItem[];
  isSeededInFirestore: boolean;
  welcomeMessages: WelcomeMessageItem[];
  isWelcomeSeededInFirestore: boolean;
  onRedirectHome: () => void;
}

type AdminTab = 'chat' | 'ai' | 'platforms' | 'admins' | 'settings';
type ConvFilter = 'all' | 'online' | 'offline' | 'unread' | 'trash';

function formatRelativeOrTime(date: Date | null): string {
  if (!date) return 'Never';
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

const ONLINE_STALE_MS = 40_000;

function isEffectiveOnline(conv: ConversationRecord, serverNowMs: number): boolean {
  if (!conv.isOnline) return false;
  if (!conv.lastSeen) return false;
  return serverNowMs - conv.lastSeen.getTime() < ONLINE_STALE_MS;
}

export function AdminDashboard({
  platforms,
  isSeededInFirestore,
  welcomeMessages,
  isWelcomeSeededInFirestore,
  onRedirectHome,
}: AdminDashboardProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const [accessDeniedNotice, setAccessDeniedNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('chat');

  // Chat state
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [pendingAdminMessages, setPendingAdminMessages] = useState<ChatMessageRecord[]>([]);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [convSearch, setConvSearch] = useState('');
  const [convFilter, setConvFilter] = useState<ConvFilter>('all');
  const [playerListPage, setPlayerListPage] = useState(1);
  const [selectedActiveIds, setSelectedActiveIds] = useState<string[]>([]);
  const [selectedTrashIds, setSelectedTrashIds] = useState<string[]>([]);
  const [bulkChatBusy, setBulkChatBusy] = useState(false);
  const [chatSuccessNotice, setChatSuccessNotice] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatActionId, setChatActionId] = useState<string | null>(null);
  const [confirmMoveToTrashTargets, setConfirmMoveToTrashTargets] = useState<
    ConversationRecord[]
  >([]);
  const [movingToTrash, setMovingToTrash] = useState(false);
  const [confirmPermanentDeleteTargets, setConfirmPermanentDeleteTargets] = useState<
    ConversationRecord[]
  >([]);
  const [permanentlyDeleting, setPermanentlyDeleting] = useState(false);
  const [pinUpdatingMsgId, setPinUpdatingMsgId] = useState<string | null>(null);
  const [confirmDeleteMessage, setConfirmDeleteMessage] = useState<ChatMessageRecord | null>(null);
  const [deletingMessage, setDeletingMessage] = useState(false);
  const [paymentAlerts, setPaymentAlerts] = useState<PaymentAlertRecord[]>([]);
  const [dismissingAlertId, setDismissingAlertId] = useState<string | null>(null);
  const [adminMetaMap, setAdminMetaMap] = useState<Map<string, AdminReplyMeta>>(() => new Map());

  // Welcome messages management state
  const [newWelcomeText, setNewWelcomeText] = useState('');
  const [editingWelcomeId, setEditingWelcomeId] = useState<string | null>(null);
  const [editingWelcomeText, setEditingWelcomeText] = useState('');
  const [savingWelcome, setSavingWelcome] = useState(false);
  const [welcomeError, setWelcomeError] = useState<string | null>(null);

  // Platform modal state
  const [editingPlatform, setEditingPlatform] = useState<PlatformItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [savingPlatform, setSavingPlatform] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [platformError, setPlatformError] = useState<string | null>(null);

  // Owner-only Admin management state
  const [adminAccounts, setAdminAccounts] = useState<AdminAccountRecord[]>([]);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [editingAdminId, setEditingAdminId] = useState<string | null>(null);
  const [adminFormEmail, setAdminFormEmail] = useState('');
  const [adminFormName, setAdminFormName] = useState('');
  const [adminFormStatus, setAdminFormStatus] = useState<AdminStatus>('active');
  const [adminFormPerms, setAdminFormPerms] = useState<AdminPermissions>({
    manageChat: true,
    managePlatforms: false,
  });
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [adminMgmtError, setAdminMgmtError] = useState<string | null>(null);
  const [confirmDeleteAdminId, setConfirmDeleteAdminId] = useState<string | null>(null);

  // Admin Push Notification state
  const [adminPushPanelOpen, setAdminPushPanelOpen] = useState(false);
  const [adminPushEnabled, setAdminPushEnabled] = useState(false);
  const [adminPushPermission, setAdminPushPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserPermissionState());
  const [adminPushSupported, setAdminPushSupported] = useState(false);
  const [adminRequiresIosHome, setAdminRequiresIosHome] = useState(false);
  const [adminHasVapidKey, setAdminHasVapidKey] = useState(false);
  const [adminPushBusy, setAdminPushBusy] = useState(false);
  const [adminPushFeedback, setAdminPushFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [adminPushDevices, setAdminPushDevices] = useState<PushDeviceRecord[]>([]);
  const [serverPushConfigured, setServerPushConfigured] = useState<boolean | null>(null);
  const [serverPushDiagnostic, setServerPushDiagnostic] = useState<string | null>(null);
  const [testingAdminPush, setTestingAdminPush] = useState(false);

  // Hub Settings, Installs, Bonus & Cashout Management state
  const [hubConfig, setHubConfig] = useState<HubPublicConfig>(DEFAULT_HUB_PUBLIC_CONFIG);
  const [installStats, setInstallStats] = useState<InstallStatsRecord>(EMPTY_INSTALL_STATS);
  const [installEvents, setInstallEvents] = useState<InstallEventRecord[]>([]);
  const [bonusClaims, setBonusClaims] = useState<BonusClaimRecord[]>([]);
  const [cashoutRequests, setCashoutRequests] = useState<CashoutRequestRecord[]>([]);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevSelectedPlayerRef = useRef<string | null>(null);
  const prevLastMessageIdRef = useRef<string | null>(null);
  const replyFileRef = useRef<HTMLInputElement | null>(null);
  const logoFileRef = useRef<HTMLInputElement | null>(null);
  const activeSelectAllRef = useRef<HTMLInputElement | null>(null);
  const trashSelectAllRef = useRef<HTMLInputElement | null>(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const selectedPlayerIdRef = useRef(selectedPlayerId);
  selectedPlayerIdRef.current = selectedPlayerId;
  const convBaselineInitRef = useRef(false);
  const convBaselineRef = useRef<
    Map<string, { unread: number; lastAt: number; lastSender: string }>
  >(new Map());
  const bonusClaimsInitRef = useRef(false);
  const knownBonusClaimIdsRef = useRef<Set<string>>(new Set());
  const cashoutsInitRef = useRef(false);
  const knownCashoutIdsRef = useRef<Set<string>>(new Set());

  const {
    soundEnabled: adminSoundEnabled,
    soundBlockedByAutoplay: adminSoundBlocked,
    toggleSound: toggleAdminSound,
    testSound: testAdminSound,
  } = useNotificationSoundState('admin');

  const canManageChat = Boolean(adminSession?.permissions.manageChat);
  const canManagePlatforms = Boolean(adminSession?.permissions.managePlatforms);
  const isOwner = Boolean(adminSession?.role === 'owner' && adminSession?.permissions.manageAdmins);

  // 1. Server-Backed Auth & RBAC Session Resolution
  useEffect(() => {
    let redirectTimer: number | null = null;
    let mounted = true;

    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      if (!mounted) return;
      setUser(currentUser);

      if (!currentUser) {
        setAdminSession(null);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      const session = await resolveAdminSession(currentUser);
      if (!mounted) return;

      if (!session) {
        setAdminSession(null);
        setAccessDeniedNotice('Access denied. This account does not have MILON Admin privileges.');
        setAuthLoading(false);
        await signOut(auth).catch(() => {});
        redirectTimer = window.setTimeout(() => {
          onRedirectHome();
        }, 900);
        return;
      }

      setAccessDeniedNotice(null);
      setAdminSession(session);
      setActiveTab((prev) => {
        if (prev === 'chat' && session.permissions.manageChat) return 'chat';
        if (prev === 'ai' && session.permissions.manageChat) return 'ai';
        if (prev === 'platforms' && session.permissions.managePlatforms) return 'platforms';
        if (
          prev === 'settings' &&
          (session.permissions.manageChat || session.permissions.managePlatforms)
        ) {
          return 'settings';
        }
        if (prev === 'admins') {
          return 'admins';
        }
        if (session.permissions.manageChat) return 'chat';
        if (session.permissions.managePlatforms) return 'platforms';
        return 'admins';
      });
      setAuthLoading(false);
    });

    return () => {
      mounted = false;
      if (redirectTimer !== null) window.clearTimeout(redirectTimer);
      unsub();
    };
  }, [onRedirectHome]);

  // 2. Calibrate server clock & subscribe to all conversations when authorized for Live Chat
  useEffect(() => {
    if (!canManageChat) {
      setConversations([]);
      setSelectedPlayerId(null);
      convBaselineInitRef.current = false;
      convBaselineRef.current.clear();
      return;
    }
    if (user?.uid) {
      syncServerClockOffset(user.uid).then((offset) => setServerClockOffsetMs(offset));
    }
    const tickId = window.setInterval(() => setNowTick(Date.now()), 3000);
    const unsub = subscribeAllConversations(
      (list) => {
        setConversations(list);

        if (!convBaselineInitRef.current) {
          convBaselineInitRef.current = true;
          const nextMap = new Map<string, { unread: number; lastAt: number; lastSender: string }>();
          for (const c of list) {
            nextMap.set(c.playerId, {
              unread: c.unreadByAdmin,
              lastAt: c.lastMessageAt?.getTime() || 0,
              lastSender: c.lastMessageSender,
            });
          }
          convBaselineRef.current = nextMap;
          return;
        }

        const prevMap = convBaselineRef.current;
        const nextMap = new Map<string, { unread: number; lastAt: number; lastSender: string }>();
        for (const c of list) {
          const lastAt = c.lastMessageAt?.getTime() || 0;
          nextMap.set(c.playerId, {
            unread: c.unreadByAdmin,
            lastAt,
            lastSender: c.lastMessageSender,
          });

          if (c.isDeleted || c.lastMessageSender !== 'player') continue;
          const prev = prevMap.get(c.playerId);
          const isNewPlayerMsg =
            !prev ||
            c.unreadByAdmin > prev.unread ||
            (lastAt > prev.lastAt && c.lastMessagePreview !== 'Connected to MILON Support');
          if (isNewPlayerMsg) {
            void playNotificationSound({
              role: 'admin',
              eventKey: `conv:${c.playerId}:${lastAt}:${c.unreadByAdmin}`,
              scopeKey: `adm_chat:${c.playerId}`,
              scopeCooldownMs: 3500,
            });
          }
        }
        convBaselineRef.current = nextMap;
      },
      (err) => {
        setChatError(err.message);
      },
    );
    return () => {
      clearInterval(tickId);
      unsub();
    };
  }, [canManageChat, user?.uid]);

  // 3. Subscribe to selected player's messages and admin-only reply metadata
  useEffect(() => {
    if (!canManageChat || !selectedPlayerId) {
      setMessages([]);
      setPendingAdminMessages([]);
      setAdminMetaMap(new Map());
      return;
    }
    const unsub = subscribeMessages(
      selectedPlayerId,
      (list) => {
        setMessages(list);
        const confirmedIds = new Set(list.map((m) => m.id));
        setPendingAdminMessages((prev) =>
          prev.some((p) => confirmedIds.has(p.id))
            ? prev.filter((p) => !confirmedIds.has(p.id))
            : prev,
        );
      },
      (err) => setChatError(err.message),
    );
    const unsubMeta = subscribeMessageMeta(selectedPlayerId, (map) => {
      setAdminMetaMap(map);
    });
    return () => {
      unsub();
      unsubMeta();
    };
  }, [canManageChat, selectedPlayerId]);

  // 3b. Load Admin-only silent payment screenshot review alerts (never visible to players)
  useEffect(() => {
    if (!canManageChat || !user?.uid) {
      setPaymentAlerts([]);
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      const list = await fetchPaymentAlerts();
      if (!cancelled) setPaymentAlerts(list);
    };
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 20_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [canManageChat, user?.uid, selectedPlayerId]);

  const paymentAlertsByPlayer = useMemo(() => {
    const map = new Map<string, PaymentAlertRecord[]>();
    for (const alert of paymentAlerts) {
      const existing = map.get(alert.playerId);
      if (existing) {
        existing.push(alert);
      } else {
        map.set(alert.playerId, [alert]);
      }
    }
    return map;
  }, [paymentAlerts]);

  const activePlayerPaymentAlerts = selectedPlayerId
    ? paymentAlertsByPlayer.get(selectedPlayerId) || []
    : [];

  const handleDismissAlert = async (alertId: string) => {
    setDismissingAlertId(alertId);
    const ok = await dismissPaymentAlert(alertId);
    if (ok) {
      setPaymentAlerts((prev) => prev.filter((a) => a.id !== alertId));
    }
    setDismissingAlertId(null);
  };

  // 4. Subscribe to admin accounts (Owner sees all; delegated admins see only admins they added)
  useEffect(() => {
    if (!adminSession) {
      setAdminAccounts([]);
      return;
    }
    if (isOwner) {
      return subscribeAdminAccounts(
        (list) => setAdminAccounts(list),
        (err) => setAdminMgmtError(err.message),
      );
    }
    return subscribeAdminsCreatedBy(
      adminSession.email,
      (list) => setAdminAccounts(list),
      (err) => setAdminMgmtError(err.message),
    );
  }, [adminSession, isOwner]);

  // 4b. Subscribe to Hub Config, Install Telemetry, Bonus Claims & Cashout Requests (authenticated admin only)
  useEffect(() => {
    if (!adminSession || (!canManageChat && !canManagePlatforms)) {
      setInstallStats(EMPTY_INSTALL_STATS);
      setInstallEvents([]);
      return;
    }
    const unsubConfig = subscribeHubPublicConfig(setHubConfig);
    const unsubStats = subscribeInstallStats(setInstallStats);
    const unsubEvents = subscribeInstallEvents(setInstallEvents);
    return () => {
      unsubConfig();
      unsubStats();
      unsubEvents();
    };
  }, [adminSession, canManageChat, canManagePlatforms]);

  useEffect(() => {
    if (!adminSession || !canManageChat) {
      setBonusClaims([]);
      setCashoutRequests([]);
      bonusClaimsInitRef.current = false;
      knownBonusClaimIdsRef.current.clear();
      cashoutsInitRef.current = false;
      knownCashoutIdsRef.current.clear();
      return;
    }
    const unsubClaims = subscribeAllBonusClaims((claims) => {
      setBonusClaims(claims);
      if (!bonusClaimsInitRef.current) {
        bonusClaimsInitRef.current = true;
        knownBonusClaimIdsRef.current = new Set(claims.map((c) => c.id));
        return;
      }
      for (const claim of claims) {
        if (!knownBonusClaimIdsRef.current.has(claim.id)) {
          knownBonusClaimIdsRef.current.add(claim.id);
          void playNotificationSound({
            role: 'admin',
            eventKey: `bonus:${claim.id}`,
          });
        }
      }
    });
    const unsubCashouts = subscribeAllCashoutRequests((requests) => {
      setCashoutRequests(requests);
      if (!cashoutsInitRef.current) {
        cashoutsInitRef.current = true;
        knownCashoutIdsRef.current = new Set(requests.map((r) => r.id));
        return;
      }
      for (const req of requests) {
        if (!knownCashoutIdsRef.current.has(req.id)) {
          knownCashoutIdsRef.current.add(req.id);
          void playNotificationSound({
            role: 'admin',
            eventKey: `cashout:${req.id}`,
          });
        }
      }
    });
    return () => {
      unsubClaims();
      unsubCashouts();
    };
  }, [adminSession, canManageChat]);

  // 5. Open specific player thread when launched from an Admin push notification (?playerId=... or SW message)
  useEffect(() => {
    if (!canManageChat) return;

    const openPlayerThread = (pid: string | null | undefined) => {
      if (!pid || !isValidPlayerId(pid)) return;
      setActiveTab('chat');
      setConvFilter('all');
      setSelectedPlayerId(pid);
    };

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const pid = params.get('playerId');
      if (pid && isValidPlayerId(pid)) {
        openPlayerThread(pid);
        window.history.replaceState(null, '', '/admin');
      }
    }

    const onCustomOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ playerId?: string }>).detail;
      openPlayerThread(detail?.playerId);
    };

    window.addEventListener('milon:open-admin-player', onCustomOpen);
    return () => {
      window.removeEventListener('milon:open-admin-player', onCustomOpen);
    };
  }, [canManageChat]);

  // 6. Admin Push Notifications lifecycle (token sync, multi-device list, foreground notifications, server status)
  useEffect(() => {
    if (!canManageChat || !user?.uid || !adminSession?.email) {
      setAdminPushDevices([]);
      setAdminPushEnabled(false);
      return;
    }

    let active = true;

    const refreshAdminPush = async () => {
      const [cap, status] = await Promise.all([
        checkPushCapability(),
        fetchPushServerStatus(),
      ]);
      if (!active) return;

      setAdminPushSupported(cap.supported);
      setAdminRequiresIosHome(cap.requiresIosHomeScreen);
      setAdminPushPermission(cap.permission);
      setAdminHasVapidKey(cap.hasVapidKey);
      setServerPushConfigured(status ? status.configured : null);
      setServerPushDiagnostic(status?.diagnosticDetail || null);

      if (cap.supported && cap.hasVapidKey && cap.permission === 'granted') {
        const synced = await syncPushTokenIfGranted({
          role: 'admin',
          adminUid: user.uid,
          adminEmail: adminSession.email,
        });
        if (active) setAdminPushEnabled(synced.enabled);
      } else {
        if (cap.permission === 'denied') {
          void markPushPermissionRevokedInFirestore({
            role: 'admin',
            adminUid: user.uid,
          });
        }
        if (active) setAdminPushEnabled(false);
      }
    };

    void refreshAdminPush();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshAdminPush();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const unsubDevices = subscribeAdminPushDevices(user.uid, (devices) => {
      if (active) setAdminPushDevices(devices);
    });

    const unsubForeground = subscribeForegroundPushMessages({
      role: 'admin',
      shouldSuppressNotification: (data) =>
        activeTabRef.current === 'chat' &&
        Boolean(data.playerId) &&
        selectedPlayerIdRef.current === data.playerId &&
        document.visibilityState === 'visible' &&
        document.hasFocus(),
      onSubscriptionChanged: () => {
        void refreshAdminPush();
      },
    });

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      unsubDevices();
      unsubForeground();
    };
  }, [canManageChat, user?.uid, adminSession?.email]);

  const handleEnableAdminPush = async () => {
    if (!canManageChat || !user?.uid || !adminSession?.email) return;
    setAdminPushBusy(true);
    setAdminPushFeedback(null);
    try {
      const res = await enablePushNotifications({
        role: 'admin',
        adminUid: user.uid,
        adminEmail: adminSession.email,
      });
      setAdminPushPermission(res.permission);
      if (res.ok) {
        setAdminPushEnabled(true);
        setAdminPushFeedback({
          type: 'success',
          text: 'Admin push alerts enabled for this device.',
        });
      } else {
        setAdminPushEnabled(false);
        if (res.error) {
          setAdminPushFeedback({ type: 'error', text: res.error });
        }
      }
    } finally {
      setAdminPushBusy(false);
    }
  };

  const handleDisableAdminPush = async () => {
    if (!canManageChat || !user?.uid) return;
    setAdminPushBusy(true);
    setAdminPushFeedback(null);
    try {
      await disablePushNotifications({ role: 'admin', adminUid: user.uid });
      setAdminPushEnabled(false);
      setAdminPushFeedback({
        type: 'success',
        text: 'Admin push alerts disabled on this device.',
      });
    } finally {
      setAdminPushBusy(false);
    }
  };

  const handleRemoveAdminDevice = async (subId: string) => {
    if (!canManageChat || !user?.uid) return;
    setAdminPushFeedback(null);
    try {
      await removeAdminPushDevice(subId);
      if (subId === buildPushSubscriptionId('admin', user.uid)) {
        setAdminPushEnabled(false);
      }
    } catch (err) {
      setAdminPushFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove device.',
      });
    }
  };

  const handleTestAdminPush = async () => {
    if (!canManageChat) return;
    setTestingAdminPush(true);
    setAdminPushFeedback(null);
    try {
      const res = await triggerAdminTestPush();
      if (res.ok) {
        setAdminPushFeedback({
          type: 'success',
          text: `Test notification sent to ${res.sentCount || 1} device(s). Minimize or switch tabs to test background delivery too.`,
        });
      } else {
        setAdminPushFeedback({
          type: 'error',
          text: res.error || 'Could not send test notification.',
        });
      }
    } finally {
      setTestingAdminPush(false);
    }
  };

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.playerId === selectedPlayerId) || null,
    [conversations, selectedPlayerId],
  );

  const estimatedServerNow = useMemo(() => {
    let maxObserved = 0;
    for (const c of conversations) {
      if (c.lastSeen && c.lastSeen.getTime() > maxObserved) {
        maxObserved = c.lastSeen.getTime();
      }
    }
    return Math.max(nowTick + serverClockOffsetMs, maxObserved);
  }, [conversations, nowTick, serverClockOffsetMs]);

  const mergedAdminMessages = useMemo(() => {
    if (!selectedPlayerId || pendingAdminMessages.length === 0) return messages;
    const seen = new Set(messages.map((m) => m.id));
    const extras = pendingAdminMessages.filter(
      (p) => p.playerId === selectedPlayerId && !seen.has(p.id),
    );
    if (extras.length === 0) return messages;
    return [...messages, ...extras].sort(
      (a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
    );
  }, [messages, pendingAdminMessages, selectedPlayerId]);

  useEffect(() => {
    if (selectedConversation && selectedConversation.unreadByAdmin > 0) {
      markAdminRead(selectedConversation.playerId).catch(() => {});
    }
  }, [selectedConversation]);

  const handleMessagesScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= 80;
  };

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;

    const playerChanged = prevSelectedPlayerRef.current !== selectedPlayerId;
    prevSelectedPlayerRef.current = selectedPlayerId;
    if (playerChanged) {
      prevLastMessageIdRef.current = null;
      isNearBottomRef.current = true;
    }

    const lastMessage = mergedAdminMessages[mergedAdminMessages.length - 1];
    const lastMessageId = lastMessage?.id ?? null;
    const isNewTailMessage = lastMessageId !== null && lastMessageId !== prevLastMessageIdRef.current;
    const isOwnNewMessage = isNewTailMessage && lastMessage?.sender === 'admin';
    prevLastMessageIdRef.current = lastMessageId;

    if (playerChanged || isNearBottomRef.current || isOwnNewMessage) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: playerChanged ? 'auto' : 'smooth',
      });
      if (playerChanged || isOwnNewMessage) {
        isNearBottomRef.current = true;
      }
    }
  }, [mergedAdminMessages.length, selectedPlayerId, mergedAdminMessages]);

  useEffect(() => {
    if (!stagedFile) {
      setStagedPreviewUrl(null);
      return;
    }
    if (stagedFile.type.startsWith('image/')) {
      const url = URL.createObjectURL(stagedFile);
      setStagedPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setStagedPreviewUrl(null);
  }, [stagedFile]);

  const trashedCount = useMemo(
    () => conversations.filter((c) => c.isDeleted).length,
    [conversations],
  );

  const pinnedAdminMessages = useMemo(
    () =>
      mergedAdminMessages
        .filter((m) => m.isPinned)
        .sort(
          (a, b) =>
            (b.pinnedAt?.getTime() ?? b.createdAt?.getTime() ?? 0) -
            (a.pinnedAt?.getTime() ?? a.createdAt?.getTime() ?? 0),
        ),
    [mergedAdminMessages],
  );

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    const matchesSearch = (conv: ConversationRecord) =>
      !q ||
      conv.playerId.toLowerCase().includes(q) ||
      conv.displayName.toLowerCase().includes(q) ||
      conv.lastMessagePreview.toLowerCase().includes(q);

    if (convFilter === 'trash') {
      return conversations
        .filter((conv) => conv.isDeleted && matchesSearch(conv))
        .sort(
          (a, b) =>
            (b.deletedAt?.getTime() ?? b.lastMessageAt?.getTime() ?? 0) -
            (a.deletedAt?.getTime() ?? a.lastMessageAt?.getTime() ?? 0),
        );
    }

    return conversations
      .filter((conv) => {
        if (conv.isDeleted) return false;
        const online = isEffectiveOnline(conv, estimatedServerNow);
        if (convFilter === 'online' && !online) return false;
        if (convFilter === 'offline' && online) return false;
        if (convFilter === 'unread' && conv.unreadByAdmin <= 0) return false;
        return matchesSearch(conv);
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        const timeDiff =
          (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0);
        if (timeDiff !== 0) return timeDiff;
        return (b.pinnedAt?.getTime() ?? 0) - (a.pinnedAt?.getTime() ?? 0);
      });
  }, [conversations, convSearch, convFilter, estimatedServerNow]);

  const totalUnreadAdmin = useMemo(
    () =>
      conversations
        .filter((c) => !c.isDeleted)
        .reduce((sum, c) => sum + (c.unreadByAdmin || 0), 0),
    [conversations],
  );

  const PLAYER_LIST_PAGE_SIZE = 15;

  const paginatedConversations = useMemo(
    () => paginateItems(filteredConversations, playerListPage, PLAYER_LIST_PAGE_SIZE),
    [filteredConversations, playerListPage],
  );

  const visibleConversationIds = useMemo(
    () => paginatedConversations.items.map((c) => c.playerId),
    [paginatedConversations.items],
  );

  const allFilteredIds = useMemo(
    () => filteredConversations.map((c) => c.playerId),
    [filteredConversations],
  );

  const currentSelectionIds = convFilter === 'trash' ? selectedTrashIds : selectedActiveIds;

  const allFilteredSelected = useMemo(
    () => isAllVisibleSelected(currentSelectionIds, allFilteredIds),
    [currentSelectionIds, allFilteredIds],
  );

  const someFilteredSelected = useMemo(
    () => isSomeVisibleSelected(currentSelectionIds, allFilteredIds),
    [currentSelectionIds, allFilteredIds],
  );

  useEffect(() => {
    setPlayerListPage(1);
  }, [convSearch, convFilter]);

  useEffect(() => {
    if (playerListPage > paginatedConversations.totalPages) {
      setPlayerListPage(paginatedConversations.totalPages);
    }
  }, [playerListPage, paginatedConversations.totalPages]);

  useEffect(() => {
    const activeIds = new Set(conversations.filter((c) => !c.isDeleted).map((c) => c.playerId));
    const trashIds = new Set(conversations.filter((c) => c.isDeleted).map((c) => c.playerId));
    setSelectedActiveIds((prev) => pruneSelectionIds(prev, activeIds));
    setSelectedTrashIds((prev) => pruneSelectionIds(prev, trashIds));
  }, [conversations]);

  useEffect(() => {
    if (activeSelectAllRef.current) {
      activeSelectAllRef.current.indeterminate = someFilteredSelected && !allFilteredSelected;
    }
    if (trashSelectAllRef.current) {
      trashSelectAllRef.current.indeterminate = someFilteredSelected && !allFilteredSelected;
    }
  }, [someFilteredSelected, allFilteredSelected, convFilter]);

  useEffect(() => {
    if (!chatSuccessNotice) return;
    const timer = window.setTimeout(() => setChatSuccessNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [chatSuccessNotice]);

  const handleToggleSelectPlayer = (playerId: string) => {
    if (convFilter === 'trash') {
      setSelectedTrashIds((prev) => toggleItemSelection(prev, playerId));
    } else {
      setSelectedActiveIds((prev) => toggleItemSelection(prev, playerId));
    }
  };

  const handleToggleSelectAllMatching = () => {
    if (convFilter === 'trash') {
      setSelectedTrashIds((prev) => toggleSelectAllVisible(prev, allFilteredIds));
    } else {
      setSelectedActiveIds((prev) => toggleSelectAllVisible(prev, allFilteredIds));
    }
  };

  const handleClearSelection = () => {
    if (convFilter === 'trash') {
      setSelectedTrashIds([]);
    } else {
      setSelectedActiveIds([]);
    }
  };

  const handleTogglePinPlayer = async (conv: ConversationRecord) => {
    if (!canManageChat || chatActionId || bulkChatBusy) return;
    setChatActionId(conv.playerId);
    setChatError(null);
    try {
      await setConversationPinned(conv.playerId, !conv.isPinned);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to update player pin.');
    } finally {
      setChatActionId(null);
    }
  };

  const handleRequestMoveToTrash = (targets: ConversationRecord[]) => {
    if (!canManageChat || chatActionId || bulkChatBusy || targets.length === 0) return;
    setConfirmMoveToTrashTargets(targets);
  };

  const handleRequestBulkMoveToTrash = () => {
    if (!canManageChat || bulkChatBusy || chatActionId || selectedActiveIds.length === 0) return;
    const selectedSet = new Set(selectedActiveIds);
    const targets = conversations.filter((c) => !c.isDeleted && selectedSet.has(c.playerId));
    if (targets.length === 0) return;
    setConfirmMoveToTrashTargets(targets);
  };

  const handleConfirmMoveToTrash = async () => {
    if (!canManageChat || confirmMoveToTrashTargets.length === 0 || movingToTrash) return;
    const targets = confirmMoveToTrashTargets;
    const targetIds = targets.map((t) => t.playerId);
    setMovingToTrash(true);
    setChatError(null);
    setChatSuccessNotice(null);
    try {
      if (targets.length === 1) {
        await moveConversationToTrash(targets[0].playerId);
      } else {
        await moveConversationsToTrash(targetIds);
      }
      setSelectedActiveIds((prev) => prev.filter((id) => !targetIds.includes(id)));
      if (selectedPlayerId && targetIds.includes(selectedPlayerId)) {
        setSelectedPlayerId(null);
      }
      setConfirmMoveToTrashTargets([]);
      setChatSuccessNotice(
        targets.length === 1
          ? `Moved ${targets[0].displayName} to Trash.`
          : `Moved ${targets.length} players to Trash.`,
      );
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Failed to move selected players to Trash.',
      );
    } finally {
      setMovingToTrash(false);
    }
  };

  const handleRestoreFromTrash = async (conv: ConversationRecord) => {
    if (!canManageChat || chatActionId || bulkChatBusy) return;
    setChatActionId(conv.playerId);
    setChatError(null);
    setChatSuccessNotice(null);
    try {
      await restoreConversationFromTrash(conv.playerId);
      setSelectedTrashIds((prev) => prev.filter((id) => id !== conv.playerId));
      setChatSuccessNotice(`Restored ${conv.displayName} to the Player List.`);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to restore conversation.');
    } finally {
      setChatActionId(null);
    }
  };

  const handleBulkRestoreFromTrash = async () => {
    if (!canManageChat || bulkChatBusy || chatActionId || selectedTrashIds.length === 0) return;
    const targets = Array.from(new Set(selectedTrashIds));
    setBulkChatBusy(true);
    setChatError(null);
    setChatSuccessNotice(null);
    try {
      const restoredCount = await restoreConversationsFromTrash(targets);
      setSelectedTrashIds((prev) => prev.filter((id) => !targets.includes(id)));
      setChatSuccessNotice(
        `Restored ${restoredCount} ${restoredCount === 1 ? 'player' : 'players'} to the Player List.`,
      );
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Failed to restore selected players from Trash.',
      );
    } finally {
      setBulkChatBusy(false);
    }
  };

  const handleRequestPermanentDeleteSelected = () => {
    if (!canManageChat || bulkChatBusy || selectedTrashIds.length === 0) return;
    const selectedSet = new Set(selectedTrashIds);
    const targets = conversations.filter((c) => c.isDeleted && selectedSet.has(c.playerId));
    if (targets.length === 0) return;
    setConfirmPermanentDeleteTargets(targets);
  };

  const handleConfirmPermanentDelete = async () => {
    if (!canManageChat || confirmPermanentDeleteTargets.length === 0 || permanentlyDeleting) {
      return;
    }
    const targets = confirmPermanentDeleteTargets;
    const targetIds = targets.map((t) => t.playerId);
    setPermanentlyDeleting(true);
    setChatError(null);
    setChatSuccessNotice(null);
    try {
      if (targets.length === 1) {
        await permanentlyDeleteConversation(targets[0].playerId);
      } else {
        await permanentlyDeleteConversations(targetIds);
      }
      setSelectedTrashIds((prev) => prev.filter((id) => !targetIds.includes(id)));
      if (selectedPlayerId && targetIds.includes(selectedPlayerId)) {
        setSelectedPlayerId(null);
      }
      setConfirmPermanentDeleteTargets([]);
      setChatSuccessNotice(
        targets.length === 1
          ? `Permanently deleted ${targets[0].displayName}.`
          : `Permanently deleted ${targets.length} players from Trash.`,
      );
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to permanently delete chat.');
    } finally {
      setPermanentlyDeleting(false);
    }
  };

  const handleTogglePinMessage = async (msg: ChatMessageRecord) => {
    if (!canManageChat || !selectedPlayerId || pinUpdatingMsgId) return;
    setPinUpdatingMsgId(msg.id);
    setChatError(null);
    try {
      await toggleMessagePin(selectedPlayerId, msg.id, !msg.isPinned, 'admin');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not update pinned message.');
    } finally {
      setPinUpdatingMsgId(null);
    }
  };

  const handleEditAdminMessage = async (msg: ChatMessageRecord, newText: string) => {
    if (!canManageChat || !selectedPlayerId || msg.sender !== 'admin') return;
    setChatError(null);
    await editChatMessage(selectedPlayerId, msg, newText);
  };

  const handleConfirmDeleteMessage = async () => {
    if (!canManageChat || !selectedPlayerId || !confirmDeleteMessage || deletingMessage) return;
    setDeletingMessage(true);
    setChatError(null);
    try {
      await deleteChatMessage(selectedPlayerId, confirmDeleteMessage);
      setConfirmDeleteMessage(null);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not delete message.');
    } finally {
      setDeletingMessage(false);
    }
  };

  const handleAddWelcomeMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageChat || savingWelcome) return;
    const trimmed = newWelcomeText.trim();
    if (!trimmed) {
      setWelcomeError('Please enter welcome message text.');
      return;
    }
    setSavingWelcome(true);
    setWelcomeError(null);
    try {
      const nextSort =
        welcomeMessages.length > 0
          ? Math.max(...welcomeMessages.map((w) => w.sortOrder)) + 1
          : 1;
      await saveWelcomeMessage(
        {
          id: `welcome_${Date.now()}`,
          text: trimmed,
          sortOrder: nextSort,
        },
        isWelcomeSeededInFirestore ? undefined : welcomeMessages,
      );
      setNewWelcomeText('');
    } catch (err) {
      setWelcomeError(err instanceof Error ? err.message : 'Could not save welcome message.');
    } finally {
      setSavingWelcome(false);
    }
  };

  const handleSaveWelcomeEdit = async (item: WelcomeMessageItem) => {
    if (!canManageChat || savingWelcome) return;
    const trimmed = editingWelcomeText.trim();
    if (!trimmed) {
      setWelcomeError('Welcome message text cannot be empty.');
      return;
    }
    setSavingWelcome(true);
    setWelcomeError(null);
    try {
      await saveWelcomeMessage(
        {
          id: item.id,
          text: trimmed,
          sortOrder: item.sortOrder,
        },
        isWelcomeSeededInFirestore ? undefined : welcomeMessages,
      );
      setEditingWelcomeId(null);
      setEditingWelcomeText('');
    } catch (err) {
      setWelcomeError(err instanceof Error ? err.message : 'Could not update welcome message.');
    } finally {
      setSavingWelcome(false);
    }
  };

  const handleDeleteWelcomeItem = async (item: WelcomeMessageItem) => {
    if (!canManageChat || savingWelcome) return;
    setSavingWelcome(true);
    setWelcomeError(null);
    try {
      const remaining = welcomeMessages.filter((w) => w.id !== item.id);
      await deleteWelcomeMessage(
        item.id,
        isWelcomeSeededInFirestore ? undefined : remaining,
      );
    } catch (err) {
      setWelcomeError(err instanceof Error ? err.message : 'Could not delete welcome message.');
    } finally {
      setSavingWelcome(false);
    }
  };

  const handleMoveWelcomeItem = async (index: number, direction: -1 | 1) => {
    if (!canManageChat || savingWelcome) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= welcomeMessages.length) return;
    const reordered = [...welcomeMessages];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setSavingWelcome(true);
    setWelcomeError(null);
    try {
      await reorderWelcomeMessages(reordered);
    } catch (err) {
      setWelcomeError(err instanceof Error ? err.message : 'Could not reorder welcome messages.');
    } finally {
      setSavingWelcome(false);
    }
  };

  const handleSeedDefaultWelcomes = async () => {
    if (!canManageChat || savingWelcome) return;
    setSavingWelcome(true);
    setWelcomeError(null);
    try {
      await initializeDefaultWelcomeMessagesInFirestore();
    } catch (err) {
      setWelcomeError(err instanceof Error ? err.message : 'Could not initialize welcome defaults.');
    } finally {
      setSavingWelcome(false);
    }
  };

  const handleJumpToMessage = (messageId: string) => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(messageId)
        : messageId.replace(/["\\]/g, '\\$&');
    const target = container.querySelector<HTMLElement>(`[data-message-id="${escaped}"]`);
    if (!target) return;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = container.scrollTop + (targetRect.top - containerRect.top) - 16;
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Google Sign-In is blocked for "${host}". Add "${host}" under Firebase Console -> Authentication -> Settings -> Authorized domains.`,
        );
      } else {
        setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
      }
    }
  };

  const handleReplyPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          setStagedFile(new File([blob], `admin_screenshot_${Date.now()}.png`, { type: blob.type }));
          e.preventDefault();
          return;
        }
      }
    }
  };

  const handleSendAdminReply = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!canManageChat || !selectedPlayerId) return;
    const trimmed = replyText.trim();
    if ((!trimmed && !stagedFile) || sendingReply) return;

    setSendingReply(true);
    setChatError(null);
    let optimisticId = '';
    const addOptimistic = (msg: ChatMessageRecord) => {
      optimisticId = msg.id;
      setPendingAdminMessages((prev) => [...prev, msg]);
    };

    try {
      const senderMeta = adminSession
        ? {
            displayName: adminSession.displayName || adminSession.email,
            email: adminSession.email,
          }
        : undefined;
      if (stagedFile) {
        const uploaded = await uploadChatAttachment(stagedFile, selectedPlayerId, 'admin');
        const isImg = uploaded.attachmentMime.startsWith('image/');
        await sendAdminMessage(
          selectedPlayerId,
          {
            text: trimmed,
            messageType: isImg ? 'image' : 'file',
            attachmentId: uploaded.attachmentId,
            attachmentUrl: uploaded.attachmentUrl,
            attachmentName: uploaded.attachmentName,
            attachmentMime: uploaded.attachmentMime,
            attachmentSize: uploaded.attachmentSize,
          },
          addOptimistic,
          senderMeta,
        );
      } else {
        await sendAdminMessage(selectedPlayerId, { text: trimmed }, addOptimistic, senderMeta);
      }
      setReplyText('');
      setStagedFile(null);
    } catch (err) {
      if (optimisticId) {
        setPendingAdminMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      }
      setChatError(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const openNewPlatformModal = () => {
    if (!canManagePlatforms) return;
    setPlatformError(null);
    setEditingPlatform({
      id: `platform-${Date.now()}`,
      name: '',
      description: '',
      logoKey: 'custom',
      logoUrl: '',
      webUrl: '',
      downloadUrl: '',
      availability: 'online',
      accentColor: 'gold',
      sortOrder: platforms.length + 1,
    });
    setModalOpen(true);
  };

  const openEditPlatformModal = (item: PlatformItem) => {
    if (!canManagePlatforms) return;
    setPlatformError(null);
    setEditingPlatform({ ...item });
    setModalOpen(true);
  };

  const handlePlatformLogoUpload = async (file: File | null) => {
    if (!canManagePlatforms || !file || !editingPlatform) return;
    setUploadingLogo(true);
    setPlatformError(null);
    try {
      const uploaded = await uploadChatAttachment(file, 'admin_platform', 'admin');
      setEditingPlatform({
        ...editingPlatform,
        logoUrl: uploaded.attachmentUrl || uploaded.attachmentId,
      });
    } catch (err) {
      setPlatformError(err instanceof Error ? err.message : 'Failed to upload logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSavePlatform = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManagePlatforms || !editingPlatform) return;
    if (!editingPlatform.name.trim() || !editingPlatform.description.trim()) {
      setPlatformError('Platform name and description are required.');
      return;
    }
    setSavingPlatform(true);
    setPlatformError(null);
    try {
      await savePlatform(editingPlatform);
      setModalOpen(false);
      setEditingPlatform(null);
    } catch (err) {
      setPlatformError(err instanceof Error ? err.message : 'Failed to save platform.');
    } finally {
      setSavingPlatform(false);
    }
  };

  const handleDeletePlatform = async (id: string, name: string) => {
    if (!canManagePlatforms) return;
    setPlatformError(null);
    try {
      await deletePlatform(id);
    } catch (err) {
      setPlatformError(
        err instanceof Error ? err.message : `Could not delete ${name}.`,
      );
    }
  };

  const handleSeedDefaults = async () => {
    if (!canManagePlatforms) return;
    setSeeding(true);
    setPlatformError(null);
    try {
      await initializeDefaultPlatformsInFirestore();
    } catch (err) {
      setPlatformError(err instanceof Error ? err.message : 'Failed to initialize platforms.');
    } finally {
      setSeeding(false);
    }
  };

  // Admin Management Handlers (Owner manages all; active delegated admins can add new active admins)
  const openCreateAdminModal = () => {
    if (!adminSession) return;
    setAdminMgmtError(null);
    setEditingAdminId(null);
    setAdminFormEmail('');
    setAdminFormName('');
    setAdminFormStatus('active');
    setAdminFormPerms({ manageChat: true, managePlatforms: false });
    setAdminModalOpen(true);
  };

  const openEditAdminModal = (record: AdminAccountRecord) => {
    if (!isOwner) return;
    setAdminMgmtError(null);
    setEditingAdminId(record.id);
    setAdminFormEmail(record.email);
    setAdminFormName(record.displayName);
    setAdminFormStatus(record.status);
    setAdminFormPerms({ ...record.permissions });
    setAdminModalOpen(true);
  };

  const handleSaveAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminSession) return;
    if (editingAdminId && !isOwner) return;
    setSavingAdmin(true);
    setAdminMgmtError(null);
    try {
      if (isOwner) {
        await createOrUpdateAdminAccount({
          email: adminFormEmail,
          displayName: adminFormName,
          permissions: adminFormPerms,
          status: adminFormStatus,
          ownerEmail: adminSession.email,
          ownerName: adminSession.displayName || 'Main Admin',
        });
      } else {
        await createDelegatedAdminAccount({
          email: adminFormEmail,
          displayName: adminFormName,
          permissions: adminFormPerms,
          creatorEmail: adminSession.email,
          creatorName: adminSession.displayName || adminSession.email,
        });
      }
      setAdminModalOpen(false);
    } catch (err) {
      setAdminMgmtError(err instanceof Error ? err.message : 'Failed to save admin.');
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleToggleAdminStatus = async (record: AdminAccountRecord) => {
    if (!isOwner || !adminSession) return;
    setAdminMgmtError(null);
    try {
      await createOrUpdateAdminAccount({
        email: record.email,
        displayName: record.displayName,
        permissions: record.permissions,
        status: record.status === 'active' ? 'disabled' : 'active',
        ownerEmail: adminSession.email,
        ownerName: adminSession.displayName || 'Main Admin',
      });
    } catch (err) {
      setAdminMgmtError(err instanceof Error ? err.message : 'Failed to update admin status.');
    }
  };

  const handleDeleteAdmin = async (adminId: string) => {
    if (!isOwner) return;
    setAdminMgmtError(null);
    try {
      await deleteAdminAccount(adminId);
      setConfirmDeleteAdminId(null);
    } catch (err) {
      setAdminMgmtError(err instanceof Error ? err.message : 'Failed to delete admin.');
    }
  };

  // Loading state
  if (authLoading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#E5B84B]" />
      </div>
    );
  }

  // Unauthorized Access Denied State (auto-signs out and redirects to Home)
  if (accessDeniedNotice) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20">
        <div className="milon-glass rounded-3xl p-8 text-center space-y-5 border-[#EF4444]/35">
          <div className="w-12 h-12 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/35 flex items-center justify-center text-[#F87171] mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-white">Access Denied</h1>
            <p className="text-sm text-[#A6A8B8]">{accessDeniedNotice}</p>
          </div>
          <button
            type="button"
            onClick={onRedirectHome}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return Home</span>
          </button>
        </div>
      </div>
    );
  }

  // Unauthenticated Gate
  if (!user || !adminSession) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20">
        <div className="milon-glass rounded-3xl p-8 sm:p-10 text-center space-y-6 border-[#FFD24A]/30">
          <div className="w-14 h-14 rounded-2xl bg-[#FFD24A]/15 border border-[#FFD24A]/40 flex items-center justify-center text-[#FFD24A] mx-auto">
            <Shield className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-extrabold milon-gold-gradient">
              MILON Private Admin Access
            </h1>
            <p className="text-sm text-[#B8B4CC] leading-relaxed">
              Sign in with your authorized Owner or Admin Google account to access permitted
              MILON management controls.
            </p>
          </div>
          {authError && (
            <p className="text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/25 rounded-lg p-3">
              {authError}
            </p>
          )}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="milon-btn-gold w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl text-sm font-extrabold cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Sign In With Google</span>
          </button>
          <button
            type="button"
            onClick={onRedirectHome}
            className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#9B9EB2] hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to MILON Home</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Admin Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-extrabold milon-gold-gradient">
              Admin Command Center
            </h1>
            {isOwner ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFD24A]/15 border border-[#FFD24A]/45 text-[11px] font-bold text-[#FFD24A]">
                <Crown className="w-3.5 h-3.5" />
                <span>Owner / Super Admin</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#38BDF8]/15 border border-[#38BDF8]/40 text-[11px] font-bold text-[#7DD3FC]">
                <UserCheck className="w-3.5 h-3.5" />
                <span>Delegated Admin</span>
              </span>
            )}
          </div>
          <p className="text-xs text-[#A5A0BD]">
            Signed in as {adminSession.email}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#0D0B18] border border-white/10">
            {canManageChat && (
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'chat'
                    ? 'milon-btn-gold'
                    : 'text-[#B8B4CC] hover:text-white'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Live Chat</span>
                {totalUnreadAdmin > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-black/25 text-[11px] font-mono font-bold">
                    {totalUnreadAdmin}
                  </span>
                )}
              </button>
            )}

            {canManageChat && (
              <button
                type="button"
                onClick={() => setActiveTab('ai')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'ai'
                    ? 'milon-btn-gold'
                    : 'text-[#B8B4CC] hover:text-white'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                <span>AI Agent</span>
              </button>
            )}

            {canManagePlatforms && (
              <button
                type="button"
                onClick={() => setActiveTab('platforms')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'platforms'
                    ? 'milon-btn-gold'
                    : 'text-[#B8B4CC] hover:text-white'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                <span>Platforms ({platforms.length})</span>
              </button>
            )}

            {adminSession && (
              <button
                type="button"
                onClick={() => setActiveTab('admins')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'admins'
                    ? 'milon-btn-gold'
                    : 'text-[#B8B4CC] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>{isOwner ? `Admins (${adminAccounts.length})` : 'Add Admin'}</span>
              </button>
            )}

            {(canManageChat || canManagePlatforms) && (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'settings'
                    ? 'milon-btn-gold'
                    : 'text-[#B8B4CC] hover:text-white'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
            )}
          </div>

          {canManageChat && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (adminSoundEnabled && adminSoundBlocked) {
                    void testAdminSound();
                  } else {
                    void toggleAdminSound();
                  }
                }}
                aria-label={
                  adminSoundEnabled && adminSoundBlocked
                    ? 'Tap to enable notification sound'
                    : adminSoundEnabled
                      ? 'Mute admin notification sound'
                      : 'Enable admin notification sound'
                }
                title={
                  adminSoundEnabled && adminSoundBlocked
                    ? 'Browser blocked sound — click to enable'
                    : adminSoundEnabled
                      ? 'Notification Sound: ON'
                      : 'Notification Sound: OFF'
                }
                className={`relative inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                  adminSoundEnabled && adminSoundBlocked
                    ? 'border-[#F59E0B]/50 bg-[#F59E0B]/15 text-[#FDE68A]'
                    : adminSoundEnabled
                      ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#86EFAC] hover:bg-[#22C55E]/20'
                      : 'border-white/15 bg-white/5 text-[#9B9EB2] hover:text-white'
                }`}
              >
                {adminSoundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>
                  {adminSoundEnabled && adminSoundBlocked
                    ? 'Enable Sound'
                    : adminSoundEnabled
                      ? 'Sound On'
                      : 'Sound Off'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAdminPushPanelOpen((prev) => !prev)}
                aria-expanded={adminPushPanelOpen}
                className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                  adminPushPanelOpen
                    ? 'border-[#FFD24A]/60 bg-[#FFD24A]/15 text-[#FFD24A]'
                    : adminPushEnabled && adminPushPermission === 'granted'
                      ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#86EFAC] hover:bg-[#22C55E]/20'
                      : adminPushPermission === 'denied'
                        ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                        : 'border-[#FFD24A]/35 bg-[#FFD24A]/10 text-[#FFD24A] hover:bg-[#FFD24A]/20'
                }`}
              >
                {adminPushEnabled && adminPushPermission === 'granted' ? (
                  <BellRing className="w-3.5 h-3.5" />
                ) : adminPushPermission === 'denied' ? (
                  <BellOff className="w-3.5 h-3.5" />
                ) : (
                  <Bell className="w-3.5 h-3.5" />
                )}
                <span>
                  {adminPushEnabled && adminPushPermission === 'granted' ? 'Alerts On' : 'Alerts'}
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/12 text-xs font-medium text-[#C2C4D2] hover:text-white hover:border-white/25 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Expandable Admin Push Notification Settings */}
      {canManageChat && adminPushPanelOpen && user?.uid && (
        <PushNotificationSettingsPanel
          role="admin"
          enabled={adminPushEnabled}
          permission={adminPushPermission}
          supported={adminPushSupported}
          requiresIosHomeScreen={adminRequiresIosHome}
          hasVapidKey={adminHasVapidKey}
          busy={adminPushBusy}
          feedback={adminPushFeedback}
          serverConfigured={serverPushConfigured}
          serverDiagnosticDetail={serverPushDiagnostic}
          adminDevices={adminPushDevices}
          currentDeviceSubId={buildPushSubscriptionId('admin', user.uid)}
          onEnable={handleEnableAdminPush}
          onDisable={handleDisableAdminPush}
          onRemoveDevice={handleRemoveAdminDevice}
          onTestPush={handleTestAdminPush}
          testingPush={testingAdminPush}
          onClose={() => setAdminPushPanelOpen(false)}
        />
      )}

      {/* TAB 1: LIVE CHAT MANAGEMENT (Permitted only) */}
      {activeTab === 'chat' && canManageChat && (
        <div className="milon-glass rounded-2xl overflow-hidden grid grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-12 h-[calc(100dvh-11rem)] min-h-[480px] max-h-[700px] lg:h-[680px]">
          {/* Left Sidebar: Conversations (Independent Scrollbar A) */}
          <div
            className={`lg:col-span-4 lg:border-r border-white/10 flex flex-col min-h-0 h-full bg-[#08090F] ${
              selectedPlayerId ? 'hidden lg:flex' : 'flex'
            }`}
          >
            <div className="p-4 space-y-3 border-b border-white/10 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8C8FA3] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={convSearch}
                  onChange={(e) => setConvSearch(e.target.value)}
                  placeholder="Search Player ID or message..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0F111A] border border-white/10 text-xs text-white placeholder-[#707388] focus:outline-none focus:border-[#E5B84B]"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0F111A] border border-white/8">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'online', label: 'Online' },
                    { id: 'offline', label: 'Offline' },
                    { id: 'unread', label: 'Unread' },
                    { id: 'trash', label: trashedCount > 0 ? `Trash (${trashedCount})` : 'Trash' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setConvFilter(tab.id)}
                    className={`flex-1 py-1.5 px-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      convFilter === tab.id
                        ? tab.id === 'trash'
                          ? 'bg-[#EF4444]/85 text-white'
                          : 'bg-[#E5B84B] text-[#050508]'
                        : tab.id === 'trash' && trashedCount > 0
                          ? 'text-[#FCA5A5] hover:text-white'
                          : 'text-[#A6A8B8] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {/* Bulk Selection & Trash Controls Bar */}
              {convFilter === 'trash' ? (
                <div className="pt-1 space-y-2 border-t border-white/8">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#FCA5A5]">
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {trashedCount} {trashedCount === 1 ? 'player' : 'players'} in Trash
                      </span>
                    </span>
                    {selectedTrashIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearSelection}
                        className="text-[11px] font-medium text-[#A6A8B8] hover:text-white cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {filteredConversations.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-[#C2C4D2] cursor-pointer select-none">
                        <input
                          ref={trashSelectAllRef}
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={handleToggleSelectAllMatching}
                          aria-label="Select all players in Trash"
                          className="w-3.5 h-3.5 rounded border-white/25 bg-[#0F111A] accent-[#EF4444] cursor-pointer"
                        />
                        <span className="text-[11px] font-medium">
                          {selectedTrashIds.length > 0
                            ? `${selectedTrashIds.length} of ${filteredConversations.length} selected`
                            : `Select All (${filteredConversations.length})`}
                        </span>
                      </label>
                    </div>
                  )}

                  {selectedTrashIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={bulkChatBusy}
                        onClick={handleBulkRestoreFromTrash}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22C55E]/15 hover:bg-[#22C55E]/25 border border-[#22C55E]/35 text-[11px] font-semibold text-[#86EFAC] disabled:opacity-40 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        {bulkChatBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        <span>Restore ({selectedTrashIds.length})</span>
                      </button>
                      <button
                        type="button"
                        disabled={bulkChatBusy}
                        onClick={handleRequestPermanentDeleteSelected}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/35 text-[11px] font-semibold text-[#FCA5A5] disabled:opacity-40 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Delete Selected Permanently ({selectedTrashIds.length})</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                filteredConversations.length > 0 && (
                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-white/8">
                    <div className="flex items-center gap-2 min-w-0">
                      <label className="inline-flex items-center gap-2 text-xs text-[#C2C4D2] cursor-pointer select-none">
                        <input
                          ref={activeSelectAllRef}
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={handleToggleSelectAllMatching}
                          aria-label="Select all players"
                          className="w-3.5 h-3.5 rounded border-white/25 bg-[#0F111A] accent-[#E5B84B] cursor-pointer"
                        />
                        <span className="text-[11px] font-medium">
                          {selectedActiveIds.length > 0
                            ? `${selectedActiveIds.length} of ${filteredConversations.length} selected`
                            : `Select All (${filteredConversations.length})`}
                        </span>
                      </label>
                    </div>

                    {selectedActiveIds.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleClearSelection}
                          className="px-2 py-1 rounded-lg text-[11px] font-medium text-[#A6A8B8] hover:text-white cursor-pointer"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          disabled={bulkChatBusy}
                          onClick={handleRequestBulkMoveToTrash}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/35 text-[11px] font-semibold text-[#FCA5A5] disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          {bulkChatBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          <span>Delete Selected ({selectedActiveIds.length})</span>
                        </button>
                      </div>
                    )}
                  </div>
                )
              )}
            </div>

            {chatSuccessNotice && (
              <div
                role="status"
                className="px-4 py-2 bg-[#22C55E]/12 border-b border-[#22C55E]/30 flex items-center justify-between gap-2 text-xs text-[#86EFAC] shrink-0"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{chatSuccessNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setChatSuccessNotice(null)}
                  aria-label="Dismiss confirmation message"
                  className="p-0.5 rounded text-[#86EFAC]/80 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {chatError && !selectedConversation && (
              <div className="px-4 py-2 bg-[#EF4444]/15 border-b border-[#EF4444]/30 flex items-center justify-between gap-2 text-xs text-[#FCA5A5] shrink-0">
                <span className="truncate">{chatError}</span>
                <button
                  type="button"
                  onClick={() => setChatError(null)}
                  aria-label="Dismiss error"
                  className="p-0.5 rounded text-[#FCA5A5]/80 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div
              data-scroll-region="admin-player-list"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-white/6 milon-scroll"
            >
              {paginatedConversations.items.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8C8FA3]">
                  {convFilter === 'trash'
                    ? 'Trash is empty.'
                    : 'No conversations match this filter yet.'}
                </div>
              ) : convFilter === 'trash' ? (
                paginatedConversations.items.map((conv) => {
                  const checked = selectedTrashIds.includes(conv.playerId);
                  const busy = bulkChatBusy || chatActionId === conv.playerId;
                  return (
                    <div
                      key={conv.playerId}
                      className={`w-full text-left p-4 flex flex-col gap-2 transition-colors ${
                        checked ? 'bg-[#EF4444]/8' : 'bg-[#0B0913]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={bulkChatBusy}
                            onChange={() => handleToggleSelectPlayer(conv.playerId)}
                            aria-label={`Select deleted player ${conv.displayName}`}
                            className="w-3.5 h-3.5 rounded border-white/25 bg-[#0F111A] accent-[#EF4444] cursor-pointer shrink-0"
                          />
                          <Trash2 className="w-3.5 h-3.5 text-[#F87171] shrink-0" />
                          <span className="text-sm font-semibold text-white truncate">
                            {conv.displayName}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-[#7C7F94] shrink-0">
                          Deleted {formatRelativeOrTime(conv.deletedAt)}
                        </span>
                      </div>

                      <p className="text-xs text-[#A6A8B8] truncate pl-5">
                        {conv.lastMessagePreview || 'No messages yet'}
                      </p>
                      <p className="text-[10px] font-mono text-[#686B80] truncate pl-5">
                        {conv.playerId}
                      </p>

                      <div className="flex items-center gap-2 pt-1 pl-5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRestoreFromTrash(conv)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22C55E]/15 hover:bg-[#22C55E]/25 border border-[#22C55E]/35 text-[11px] font-semibold text-[#86EFAC] disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmPermanentDeleteTargets([conv])}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/35 text-[11px] font-semibold text-[#FCA5A5] disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Permanently</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                paginatedConversations.items.map((conv) => {
                  const online = isEffectiveOnline(conv, estimatedServerNow);
                  const active = selectedPlayerId === conv.playerId;
                  const checked = selectedActiveIds.includes(conv.playerId);
                  const busy = bulkChatBusy || chatActionId === conv.playerId;
                  return (
                    <div
                      key={conv.playerId}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedPlayerId(conv.playerId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedPlayerId(conv.playerId);
                        }
                      }}
                      className={`w-full text-left p-4 transition-colors flex flex-col gap-1.5 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-[#FFD24A] ${
                        conv.isPinned ? 'border-l-2 border-l-[#FFD24A]' : ''
                      } ${
                        active
                          ? 'bg-[#151828]'
                          : checked
                            ? 'bg-[#E5B84B]/8 hover:bg-[#E5B84B]/12'
                            : 'hover:bg-white/4'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={bulkChatBusy}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => handleToggleSelectPlayer(conv.playerId)}
                            aria-label={`Select ${conv.displayName}`}
                            className="w-3.5 h-3.5 rounded border-white/25 bg-[#0F111A] accent-[#E5B84B] cursor-pointer shrink-0"
                          />
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              online ? 'bg-[#22C55E]' : 'bg-[#64748B]'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-semibold text-white truncate">
                            {conv.displayName}
                          </span>
                          <CountryBadge
                            countryCode={conv.countryCode}
                            countryName={conv.countryName}
                            compact
                          />
                          {conv.appInstalled ? (
                            <span
                              title="App installed"
                              aria-label="App installed"
                              className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/30 shrink-0"
                            >
                              <Smartphone className="w-3 h-3" />
                            </span>
                          ) : (
                            <span
                              title="Web only (app not installed yet)"
                              aria-label="App not installed"
                              className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-white/5 text-[#64748B] border border-white/10 shrink-0"
                            >
                              <Smartphone className="w-3 h-3" />
                            </span>
                          )}
                          {conv.notificationStatus === 'on' ? (
                            <span
                              title="Notifications ON"
                              aria-label="Notifications ON"
                              className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/30 shrink-0"
                            >
                              <BellRing className="w-3 h-3" />
                            </span>
                          ) : conv.notificationStatus === 'blocked' ? (
                            <span
                              title="Notifications Blocked"
                              aria-label="Notifications Blocked"
                              className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#EF4444]/15 text-[#F87171] border border-[#EF4444]/30 shrink-0"
                            >
                              <BellOff className="w-3 h-3" />
                            </span>
                          ) : (
                            <span
                              title="Notifications OFF"
                              aria-label="Notifications OFF"
                              className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#F59E0B]/12 text-[#FBBF24] border border-[#F59E0B]/25 shrink-0"
                            >
                              <Bell className="w-3 h-3" />
                            </span>
                          )}
                          {conv.isPinned && (
                            <Pin
                              className="w-3.5 h-3.5 text-[#FFD24A] shrink-0"
                              aria-label="Pinned player"
                            />
                          )}
                          {paymentAlertsByPlayer.has(conv.playerId) && (
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-amber-400 shrink-0"
                              aria-label="Payment review alert"
                            />
                          )}
                          <span className="text-[11px] text-[#8C8FA3] shrink-0">
                            {online ? 'Online' : 'Offline'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-mono text-[#7C7F94]">
                            {formatRelativeOrTime(conv.lastMessageAt)}
                          </span>
                          {conv.unreadByAdmin > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#E5B84B] text-[#050508] text-[10px] font-mono font-bold">
                              {conv.unreadByAdmin}
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-[#A6A8B8] truncate pl-5">
                        {conv.lastMessagePreview || 'No messages yet'}
                      </p>

                      <div className="flex items-center justify-between gap-2 pl-5">
                        <p className="text-[10px] font-mono text-[#686B80] truncate">
                          {conv.playerId}
                        </p>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTogglePinPlayer(conv);
                            }}
                            aria-label={conv.isPinned ? 'Unpin player' : 'Pin player'}
                            title={conv.isPinned ? 'Unpin player' : 'Pin player to top'}
                            className={`p-1 rounded-md transition-colors disabled:opacity-40 cursor-pointer ${
                              conv.isPinned
                                ? 'bg-[#FFD24A]/15 text-[#FFD24A] hover:bg-[#FFD24A]/25'
                                : 'text-[#8C8FA3] hover:text-[#FFD24A] hover:bg-white/10'
                            }`}
                          >
                            {conv.isPinned ? (
                              <PinOff className="w-3.5 h-3.5" />
                            ) : (
                              <Pin className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRequestMoveToTrash([conv]);
                            }}
                            aria-label="Delete chat"
                            title="Move player to Trash"
                            className="p-1 rounded-md text-[#8C8FA3] hover:text-[#F87171] hover:bg-[#EF4444]/15 disabled:opacity-40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {paginatedConversations.totalPages > 1 && (
              <div className="px-4 py-2.5 bg-[#0D0F18] border-t border-white/10 flex items-center justify-between gap-2 text-[11px] text-[#A6A8B8] shrink-0">
                <span>
                  {paginatedConversations.startIndex + 1}–{paginatedConversations.endIndex} of{' '}
                  {paginatedConversations.totalItems}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={paginatedConversations.currentPage <= 1}
                    onClick={() => setPlayerListPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous player page"
                    className="p-1 rounded-lg border border-white/12 text-[#C2C4D2] hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-[11px] text-white px-1">
                    {paginatedConversations.currentPage}/{paginatedConversations.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={
                      paginatedConversations.currentPage >= paginatedConversations.totalPages
                    }
                    onClick={() =>
                      setPlayerListPage((p) =>
                        Math.min(paginatedConversations.totalPages, p + 1),
                      )
                    }
                    aria-label="Next player page"
                    className="p-1 rounded-lg border border-white/12 text-[#C2C4D2] hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Pane: Selected Player Conversation (Independent Scrollbar B) */}
          <div
            className={`lg:col-span-8 flex flex-col min-h-0 h-full bg-[#07080D] ${
              !selectedPlayerId ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {!selectedConversation ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <MessageSquare className="w-10 h-10 text-[#E5B84B]/60" />
                <h2 className="font-display text-lg font-bold text-white">
                  Select a Player Conversation
                </h2>
                <p className="text-xs text-[#9B9EB2] max-w-sm">
                  Choose a thread on the left to inspect complete chat history, view online/offline
                  status, or reply with messages, links, images, and files.
                </p>
              </div>
            ) : (
              <>
                {/* Thread Header */}
                <div className="px-4 sm:px-6 py-3.5 bg-[#0D0F18] border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedPlayerId(null)}
                      aria-label="Back to conversation list"
                      className="lg:hidden p-2 rounded-lg bg-white/6 text-white"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h2 className="font-display text-base font-bold text-white">
                          {selectedConversation.displayName}
                        </h2>
                        <CountryBadge
                          countryCode={selectedConversation.countryCode}
                          countryName={selectedConversation.countryName}
                        />
                        {isEffectiveOnline(selectedConversation, estimatedServerNow) ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22C55E]">
                            <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
                            <span>Online</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
                            <span className="w-2 h-2 rounded-full bg-[#64748B]" />
                            <span>
                              Offline &middot; Last seen{' '}
                              {selectedConversation.lastSeen
                                ? selectedConversation.lastSeen.toLocaleString()
                                : 'Unknown'}
                            </span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-[#7C7F94] truncate">
                        {selectedConversation.playerId} &middot; {selectedConversation.deviceLabel}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Admin-Only Payment Screenshot Alert Banner (invisible to players) */}
                {activePlayerPaymentAlerts.length > 0 && (
                  <div className="px-4 py-2.5 bg-amber-500/12 border-b border-amber-400/35 space-y-2 shrink-0">
                    {activePlayerPaymentAlerts.map((alert) => (
                      <div
                        key={alert.id}
                        className="flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-bold text-amber-200">
                              Admin Only — Payment Screenshot Review
                              {alert.detectedAmount ? ` (${alert.detectedAmount})` : ''}
                            </p>
                            <p className="text-amber-100/90 leading-snug">
                              {alert.reasons.join(' · ')}
                              {alert.adminNote ? ` — ${alert.adminNote}` : ''}
                            </p>
                            <p className="text-[11px] text-amber-200/75">
                              Verify directly in your payment app before adding credit. (Player cannot see this notice.)
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDismissAlert(alert.id)}
                          disabled={dismissingAlertId === alert.id}
                          className="px-2.5 py-1 rounded-lg border border-amber-300/35 bg-amber-500/15 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/25 shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {dismissingAlertId === alert.id ? '...' : 'Dismiss'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Pinned Messages & Links Area */}
                <PinnedMessagesBar
                  pinnedMessages={pinnedAdminMessages}
                  viewerRole="admin"
                  playerLabel={selectedConversation.displayName}
                  unpinningId={pinUpdatingMsgId}
                  onUnpin={handleTogglePinMessage}
                  onJumpToMessage={handleJumpToMessage}
                />

                {/* Messages History (Independent Scrollbar B) */}
                <div
                  ref={messagesContainerRef}
                  onScroll={handleMessagesScroll}
                  data-scroll-region="admin-chat-messages"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4 milon-scroll"
                >
                  {mergedAdminMessages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-[#8C8FA3]">
                      Player opened a session but has not sent a message yet.
                    </div>
                  ) : (
                    mergedAdminMessages.map((msg) => (
                      <MessageBubble
                        key={msg.id}
                        message={msg}
                        viewerRole="admin"
                        counterpartyLastReadAt={selectedConversation.playerLastReadAt}
                        onTogglePin={handleTogglePinMessage}
                        pinUpdating={pinUpdatingMsgId === msg.id}
                        onEditMessage={msg.sender === 'admin' ? handleEditAdminMessage : undefined}
                        onRequestDeleteMessage={(target) => setConfirmDeleteMessage(target)}
                        adminSenderName={
                          msg.sender === 'admin'
                            ? adminMetaMap.get(msg.id)?.adminName || ''
                            : undefined
                        }
                      />
                    ))
                  )}
                </div>

                {/* Staged Attachment */}
                {stagedFile && (
                  <div className="px-4 py-2.5 bg-[#0D0F18] border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {stagedPreviewUrl ? (
                        <img
                          src={stagedPreviewUrl}
                          alt="Staged preview"
                          className="w-10 h-10 rounded-lg object-cover border border-white/15"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-[#E5B84B]/15 text-[#F5D06B] flex items-center justify-center">
                          <FileText className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">{stagedFile.name}</p>
                        <p className="text-[11px] font-mono text-[#8C8FA3]">
                          {formatFileSize(stagedFile.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStagedFile(null)}
                      className="p-1.5 rounded-lg text-[#A6A8B8] hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {chatError && (
                  <div className="px-4 py-2 bg-[#EF4444]/15 border-t border-[#EF4444]/30 text-xs text-[#FCA5A5] shrink-0">
                    {chatError}
                  </div>
                )}

                {/* Admin Reply Bar */}
                <form
                  onSubmit={handleSendAdminReply}
                  className="p-3.5 bg-[#0D0F18] border-t border-white/10 flex items-end gap-2.5 shrink-0"
                >
                  <input
                    ref={replyFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,application/zip"
                    className="hidden"
                    onChange={(e) => {
                      setStagedFile(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => replyFileRef.current?.click()}
                    title="Attach file or image"
                    className="p-2.5 rounded-xl bg-white/6 hover:bg-white/12 text-[#C2C4D2] hover:text-[#F5D06B] transition-colors cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => replyFileRef.current?.click()}
                    title="Send screenshot or image"
                    className="p-2.5 rounded-xl bg-white/6 hover:bg-white/12 text-[#C2C4D2] hover:text-[#F5D06B] transition-colors cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <textarea
                    rows={1}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onPaste={handleReplyPaste}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendAdminReply();
                      }
                    }}
                    placeholder="Reply to player (supports links & pasted screenshots)..."
                    className="flex-1 resize-none rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2.5 text-sm text-white placeholder-[#707388] focus:outline-none focus:border-[#E5B84B] max-h-28 milon-scroll"
                  />
                  <button
                    type="submit"
                    disabled={sendingReply || (!replyText.trim() && !stagedFile)}
                    className="milon-btn-neon inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    {sendingReply ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>Send</span>
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* Welcome Messages Management (inside Live Chat Tab) */}
      {activeTab === 'chat' && canManageChat && (
        <div className="milon-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="space-y-1">
              <h2 className="font-display text-base font-bold text-white">
                Welcome Messages Management
              </h2>
              <p className="text-xs text-[#A6A8B8]">
                Starter messages shown only to new players opening Live Chat. Include{' '}
                <code className="px-1.5 py-0.5 rounded bg-white/10 text-[#FFD24A] font-mono">
                  [GAME NAME]
                </code>{' '}
                to dynamically insert the selected game name.
              </p>
            </div>
            {!isWelcomeSeededInFirestore && (
              <button
                type="button"
                disabled={savingWelcome}
                onClick={handleSeedDefaultWelcomes}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E5B84B] hover:bg-[#F5D06B] text-[#050508] text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                {savingWelcome ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>Save Defaults to Database</span>
              </button>
            )}
          </div>

          {welcomeError && (
            <div className="p-3 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/30 text-xs text-[#FCA5A5]">
              {welcomeError}
            </div>
          )}

          {/* Add New Welcome Message */}
          <form onSubmit={handleAddWelcomeMessage} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={newWelcomeText}
              onChange={(e) => setNewWelcomeText(e.target.value)}
              placeholder='Add welcome message (e.g. Create my account for "[GAME NAME]"?)'
              className="flex-1 rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-xs text-white placeholder-[#707388] focus:outline-none focus:border-[#E5B84B]"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setNewWelcomeText((prev) =>
                    prev.includes('[GAME NAME]') ? prev : `${prev}${prev ? ' ' : ''}"[GAME NAME]"`,
                  )
                }
                className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/15 text-[11px] font-mono font-semibold text-[#FFD24A] cursor-pointer"
              >
                + [GAME NAME]
              </button>
              <button
                type="submit"
                disabled={savingWelcome || !newWelcomeText.trim()}
                className="milon-btn-gold inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-45 cursor-pointer"
              >
                {savingWelcome ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Add Message</span>
              </button>
            </div>
          </form>

          {/* Configured Welcome Messages List */}
          <div className="space-y-2">
            {welcomeMessages.length === 0 ? (
              <div className="p-4 rounded-xl bg-white/4 border border-white/10 text-xs text-[#A6A8B8] flex items-center justify-between gap-3">
                <span>No welcome messages configured.</span>
                <button
                  type="button"
                  disabled={savingWelcome}
                  onClick={handleSeedDefaultWelcomes}
                  className="px-3 py-1.5 rounded-lg bg-[#E5B84B] text-[#050508] text-xs font-bold cursor-pointer"
                >
                  Restore 3 Defaults
                </button>
              </div>
            ) : (
              welcomeMessages.map((item, idx) => {
                const isEditing = editingWelcomeId === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-[#08090F] border border-white/10"
                  >
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <span className="text-[11px] font-mono text-[#7C7F94] w-5 shrink-0">
                        #{idx + 1}
                      </span>
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingWelcomeText}
                          onChange={(e) => setEditingWelcomeText(e.target.value)}
                          className="flex-1 rounded-lg bg-[#05040A] border border-[#FFD24A]/50 px-3 py-1.5 text-xs text-white focus:outline-none"
                          autoFocus
                        />
                      ) : (
                        <p className="text-xs font-medium text-[#EAE6F7] truncate">{item.text}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            disabled={savingWelcome}
                            onClick={() => handleSaveWelcomeEdit(item)}
                            className="px-2.5 py-1 rounded-lg bg-[#E5B84B] text-[#050508] text-[11px] font-bold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={savingWelcome}
                            onClick={() => {
                              setEditingWelcomeId(null);
                              setEditingWelcomeText('');
                            }}
                            className="px-2.5 py-1 rounded-lg border border-white/15 text-[11px] text-[#C2C4D2] hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={savingWelcome || idx === 0}
                            onClick={() => handleMoveWelcomeItem(idx, -1)}
                            aria-label="Move welcome message up"
                            title="Move up"
                            className="p-1.5 rounded-lg bg-white/6 hover:bg-white/12 text-[#C2C4D2] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={savingWelcome || idx === welcomeMessages.length - 1}
                            onClick={() => handleMoveWelcomeItem(idx, 1)}
                            aria-label="Move welcome message down"
                            title="Move down"
                            className="p-1.5 rounded-lg bg-white/6 hover:bg-white/12 text-[#C2C4D2] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={savingWelcome}
                            onClick={() => {
                              setEditingWelcomeId(item.id);
                              setEditingWelcomeText(item.text);
                              setWelcomeError(null);
                            }}
                            aria-label="Edit welcome message"
                            title="Edit"
                            className="p-1.5 rounded-lg bg-white/6 hover:bg-white/12 text-[#FFD24A] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={savingWelcome}
                            onClick={() => handleDeleteWelcomeItem(item)}
                            aria-label="Delete welcome message"
                            title="Delete"
                            className="p-1.5 rounded-lg bg-[#EF4444]/12 hover:bg-[#EF4444]/25 text-[#F87171] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PLATFORM MANAGEMENT (Permitted only) */}
      {activeTab === 'platforms' && canManagePlatforms && (
        <div className="space-y-6">
          {!isSeededInFirestore && (
            <div className="milon-glass rounded-2xl p-5 border-[#E5B84B]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="font-display text-base font-bold text-white">
                  Default Platforms Not Yet Saved in Firestore
                </p>
                <p className="text-xs text-[#A6A8B8]">
                  Click below to initialize the 13 default MILON platforms into Firestore so you can
                  edit URLs, descriptions, logos, and availability live.
                </p>
              </div>
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedDefaults}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#E5B84B] hover:bg-[#F5D06B] text-[#050508] text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                {seeding ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>Initialize 13 Platforms</span>
              </button>
            </div>
          )}

          {platformError && (
            <div className="p-3.5 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/30 text-xs text-[#FCA5A5]">
              {platformError}
            </div>
          )}

          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-lg font-bold text-white">
              Configured Gaming Platforms
            </h2>
            <button
              type="button"
              onClick={openNewPlatformModal}
              className="milon-btn-gold inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Platform</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {platforms.map((item) => (
              <div
                key={item.id}
                className="milon-glass rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-4">
                  <PlatformCrest
                    logoKey={item.logoKey}
                    logoUrl={item.logoUrl}
                    name={item.name}
                    accentColor={item.accentColor}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-white truncate">
                        {item.name}
                      </h3>
                      <span className="text-[11px] font-mono text-[#E5B84B]">
                        #{item.sortOrder}
                      </span>
                    </div>
                    <p className="text-xs text-[#9B9EB2] line-clamp-2">{item.description}</p>
                    <p className="text-[11px] text-[#C2C4D2]">
                      Status: <strong className="text-white">{item.availability}</strong>
                    </p>
                  </div>
                </div>

                <div className="space-y-1 text-[11px] font-mono text-[#8C8FA3] border-t border-white/8 pt-3">
                  <p className="truncate">Web: {item.webUrl || 'Not configured'}</p>
                  <p className="truncate">Download: {item.downloadUrl || 'Not configured'}</p>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditPlatformModal(item)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlatform(item.id, item.name)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#EF4444]/12 hover:bg-[#EF4444]/25 text-xs font-semibold text-[#FCA5A5] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: ADMIN MANAGEMENT (Main Admin manages all; active delegated admins can add new active admins) */}
      {activeTab === 'admins' && adminSession && (
        <div className="space-y-6">
          <div className="milon-glass rounded-2xl p-5 border-[#FFD24A]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-white">
                {isOwner ? 'Delegated Admin Access Control' : 'Add Team Admin'}
              </h2>
              <p className="text-xs text-[#A6A8B8] max-w-2xl">
                {isOwner
                  ? 'Authorize team members by their verified Google email address and assign exact permissions. See who added each admin and disable, edit, or remove any delegated account. Main Admin cannot be disabled by anyone.'
                  : 'You can add new team admins by their verified Google email address. Only the Main Admin can edit, disable, or remove existing admin accounts.'}
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateAdminModal}
              className="milon-btn-gold inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add Admin</span>
            </button>
          </div>

          {adminMgmtError && (
            <div className="p-3.5 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/30 text-xs text-[#FCA5A5]">
              {adminMgmtError}
            </div>
          )}

          {adminAccounts.length === 0 ? (
            <div className="milon-glass rounded-2xl p-10 text-center space-y-3">
              <Users className="w-10 h-10 text-[#FFD24A]/60 mx-auto" />
              <h3 className="font-display text-base font-bold text-white">
                {isOwner ? 'No Delegated Admins Configured' : 'No Admins Added By You Yet'}
              </h3>
              <p className="text-xs text-[#9B9EB2] max-w-md mx-auto">
                {isOwner
                  ? `Only the Owner (${adminSession.email}) currently holds access. Use "Add Admin" above to grant scoped permissions to another team member.`
                  : 'Use "Add Admin" above to invite a new team member. Admins you add will appear here and are visible to the Main Admin.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {adminAccounts.map((record) => {
                const isActive = record.status === 'active';
                return (
                  <div
                    key={record.id}
                    className="milon-glass rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-bold text-white truncate">
                            {record.displayName}
                          </h3>
                          <p className="text-xs font-mono text-[#A6A8B8] truncate">
                            {record.email}
                          </p>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                            isActive
                              ? 'bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/35'
                              : 'bg-[#EF4444]/15 text-[#FCA5A5] border border-[#EF4444]/35'
                          }`}
                        >
                          {isActive ? 'Active' : 'Disabled'}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            record.permissions.manageChat
                              ? 'bg-[#A855F7]/15 text-[#E9D5FF] border-[#A855F7]/35'
                              : 'bg-white/4 text-[#6B6F85] border-white/8 line-through'
                          }`}
                        >
                          Live Chat
                        </span>
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            record.permissions.managePlatforms
                              ? 'bg-[#FFD24A]/15 text-[#FDE68A] border-[#FFD24A]/35'
                              : 'bg-white/4 text-[#6B6F85] border-white/8 line-through'
                          }`}
                        >
                          Platforms
                        </span>
                      </div>

                      <p className="text-[11px] text-[#9B9EB2] truncate">
                        Added by:{' '}
                        <span className="font-semibold text-[#E2E8F0]">
                          {record.createdByName || record.createdByEmail}
                        </span>
                        {record.createdByName && record.createdByEmail ? (
                          <span className="text-[#7C7F94] font-mono"> ({record.createdByEmail})</span>
                        ) : null}
                      </p>
                    </div>

                    {isOwner && (
                      <div className="space-y-2 pt-2 border-t border-white/8">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditAdminModal(record)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Permissions</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAdminStatus(record)}
                            className="px-3 py-2 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-[#E2E8F0] transition-colors cursor-pointer"
                          >
                            {isActive ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteAdminId((prev) =>
                                prev === record.id ? null : record.id,
                              )
                            }
                            aria-label={`Remove ${record.displayName}`}
                            className="p-2 rounded-lg bg-[#EF4444]/12 hover:bg-[#EF4444]/25 text-[#FCA5A5] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {confirmDeleteAdminId === record.id && (
                          <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/30">
                            <span className="text-[11px] text-[#FCA5A5]">Revoke admin access?</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAdminId(null)}
                                className="px-2 py-1 rounded text-[11px] text-white/80 hover:text-white cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteAdmin(record.id)}
                                className="px-2.5 py-1 rounded bg-[#EF4444] text-white text-[11px] font-bold cursor-pointer"
                              >
                                Revoke
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SETTINGS (Players quick view, Installations, 120% Bonus, Cashouts) */}
      {activeTab === 'settings' && (canManageChat || canManagePlatforms) && (
        <AdminSettingsTab
          adminEmail={adminSession.email}
          canManageChat={canManageChat}
          canManagePlatforms={canManagePlatforms}
          conversations={conversations}
          hubConfig={hubConfig}
          installStats={installStats}
          installEvents={installEvents}
          bonusClaims={bonusClaims}
          cashoutRequests={cashoutRequests}
          onJumpToChatFilter={(filter) => {
            setActiveTab('chat');
            setConvFilter(filter);
          }}
        />
      )}

      {/* TAB 5: AI AGENT TRAINING */}
      {activeTab === 'ai' && canManageChat && <AdminAiAgentTab />}

      {/* Admin Create / Edit Modal (Delegated admins can only create new active admins) */}
      {adminModalOpen && adminSession && (isOwner || !editingAdminId) && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="milon-glass rounded-2xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
              <h3 className="font-display text-lg font-bold text-white">
                {editingAdminId ? 'Update Admin Permissions' : 'Add Authorized Admin'}
              </h3>
              <button
                type="button"
                onClick={() => setAdminModalOpen(false)}
                className="p-1.5 rounded-lg text-[#A6A8B8] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdmin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#C2C4D2]">
                  Authorized Google Email
                </label>
                <input
                  type="email"
                  required
                  disabled={Boolean(editingAdminId)}
                  placeholder="agent@gmail.com"
                  value={adminFormEmail}
                  onChange={(e) => setAdminFormEmail(e.target.value)}
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white font-mono disabled:opacity-60 focus:outline-none focus:border-[#E5B84B]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#C2C4D2]">Admin Display Name</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  placeholder="Support Lead"
                  value={adminFormName}
                  onChange={(e) => setAdminFormName(e.target.value)}
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E5B84B]"
                />
              </div>

              {isOwner && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#C2C4D2]">Account Status</label>
                  <select
                    value={adminFormStatus}
                    onChange={(e) => setAdminFormStatus(e.target.value as AdminStatus)}
                    className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E5B84B]"
                  >
                    <option value="active">Active</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                <span className="block text-xs font-medium text-[#C2C4D2]">
                  Assigned Permissions
                </span>

                <label className="flex items-start gap-3 p-3 rounded-xl bg-[#07080D] border border-white/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adminFormPerms.manageChat}
                    onChange={(e) =>
                      setAdminFormPerms({ ...adminFormPerms, manageChat: e.target.checked })
                    }
                    className="mt-0.5 accent-[#FFD24A]"
                  />
                  <div>
                    <p className="text-xs font-semibold text-white">Manage Live Chat</p>
                    <p className="text-[11px] text-[#8C8FA3]">
                      View player conversations, presence, and send replies or attachments.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-xl bg-[#07080D] border border-white/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adminFormPerms.managePlatforms}
                    onChange={(e) =>
                      setAdminFormPerms({
                        ...adminFormPerms,
                        managePlatforms: e.target.checked,
                      })
                    }
                    className="mt-0.5 accent-[#FFD24A]"
                  />
                  <div>
                    <p className="text-xs font-semibold text-white">Manage Gaming Platforms</p>
                    <p className="text-[11px] text-[#8C8FA3]">
                      Add, edit, or delete platforms, URLs, logos, and availability status.
                    </p>
                  </div>
                </label>
              </div>

              {adminMgmtError && (
                <p className="text-xs text-[#FCA5A5]">{adminMgmtError}</p>
              )}

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-white/12 text-xs font-semibold text-[#C2C4D2] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdmin}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#E5B84B] hover:bg-[#F5D06B] text-[#050508] text-xs font-bold cursor-pointer"
                >
                  {savingAdmin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingAdminId ? 'Save Changes' : 'Create Admin'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Platform Add / Edit Modal (Permitted only) */}
      {modalOpen && editingPlatform && canManagePlatforms && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="milon-glass rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 milon-scroll">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
              <h3 className="font-display text-lg font-bold text-white">
                {platforms.some((p) => p.id === editingPlatform.id)
                  ? `Edit ${editingPlatform.name}`
                  : 'Add Gaming Platform'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-[#A6A8B8] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePlatform} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#C2C4D2]">Platform Name</label>
                  <input
                    required
                    value={editingPlatform.name}
                    onChange={(e) =>
                      setEditingPlatform({ ...editingPlatform, name: e.target.value })
                    }
                    className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E5B84B]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#C2C4D2]">Sort Order</label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={editingPlatform.sortOrder}
                    onChange={(e) =>
                      setEditingPlatform({
                        ...editingPlatform,
                        sortOrder: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#E5B84B]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#C2C4D2]">Description</label>
                <textarea
                  required
                  rows={2}
                  value={editingPlatform.description}
                  onChange={(e) =>
                    setEditingPlatform({ ...editingPlatform, description: e.target.value })
                  }
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E5B84B]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#C2C4D2]">Availability Status</label>
                  <select
                    value={editingPlatform.availability}
                    onChange={(e) =>
                      setEditingPlatform({
                        ...editingPlatform,
                        availability: e.target.value as PlatformAvailability,
                      })
                    }
                    className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E5B84B]"
                  >
                    <option value="online">Online</option>
                    <option value="vip_only">VIP Access</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="coming_soon">Coming Soon</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#C2C4D2]">Neon Accent</label>
                  <select
                    value={editingPlatform.accentColor}
                    onChange={(e) =>
                      setEditingPlatform({
                        ...editingPlatform,
                        accentColor: e.target.value as PlatformAccent,
                      })
                    }
                    className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E5B84B]"
                  >
                    <option value="gold">Royal Gold</option>
                    <option value="purple">Neon Purple</option>
                    <option value="blue">Electric Blue</option>
                    <option value="pink">Vibrant Pink</option>
                    <option value="crimson">Dragon Crimson</option>
                    <option value="emerald">Emerald Green</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#C2C4D2]">
                  External Website URL (opens in new tab)
                </label>
                <input
                  type="url"
                  placeholder="https://example.com"
                  value={editingPlatform.webUrl}
                  onChange={(e) =>
                    setEditingPlatform({ ...editingPlatform, webUrl: e.target.value })
                  }
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#E5B84B]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#C2C4D2]">
                  External Download URL (optional, opens in new tab)
                </label>
                <input
                  type="url"
                  placeholder="https://example.com/download"
                  value={editingPlatform.downloadUrl}
                  onChange={(e) =>
                    setEditingPlatform({ ...editingPlatform, downloadUrl: e.target.value })
                  }
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#E5B84B]"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-medium text-[#C2C4D2]">
                  Platform Logo (Custom Image Upload or URL)
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    ref={logoFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      handlePlatformLogoUpload(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingLogo}
                    onClick={() => logoFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    {uploadingLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>Upload Logo Image</span>
                  </button>

                  <input
                    type="text"
                    placeholder="Or paste https://... logo URL"
                    value={editingPlatform.logoUrl}
                    onChange={(e) =>
                      setEditingPlatform({ ...editingPlatform, logoUrl: e.target.value })
                    }
                    className="flex-1 min-w-[180px] rounded-xl bg-[#07080D] border border-white/12 px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#E5B84B]"
                  />
                </div>
              </div>

              {platformError && (
                <p className="text-xs text-[#FCA5A5]">{platformError}</p>
              )}

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-white/12 text-xs font-semibold text-[#C2C4D2] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPlatform}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#E5B84B] hover:bg-[#F5D06B] text-[#050508] text-xs font-bold cursor-pointer"
                >
                  {savingPlatform && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Platform</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Move to Trash Confirmation Modal (Single & Bulk) */}
      {confirmMoveToTrashTargets.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-trash-title"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="milon-glass rounded-2xl w-full max-w-md border-[#F59E0B]/40 overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/35 flex items-center justify-center text-[#FBBF24]">
                  <Trash2 className="w-4 h-4" />
                </div>
                <h3 id="move-trash-title" className="font-display text-base font-bold text-white">
                  {confirmMoveToTrashTargets.length === 1
                    ? 'Move Player to Trash?'
                    : `Move ${confirmMoveToTrashTargets.length} Players to Trash?`}
                </h3>
              </div>
              <button
                type="button"
                disabled={movingToTrash}
                onClick={() => setConfirmMoveToTrashTargets([])}
                aria-label="Close confirmation"
                className="p-1.5 rounded-lg text-[#A6A8B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {confirmMoveToTrashTargets.length === 1 ? (
                <p className="text-sm text-[#D6D3E6] leading-relaxed">
                  Are you sure you want to move{' '}
                  <strong className="text-white">{confirmMoveToTrashTargets[0].displayName}</strong>{' '}
                  to Trash?
                </p>
              ) : (
                <p className="text-sm text-[#D6D3E6] leading-relaxed">
                  Are you sure you want to move{' '}
                  <strong className="text-white">
                    {confirmMoveToTrashTargets.length} selected players
                  </strong>{' '}
                  to Trash?
                </p>
              )}

              <p className="text-xs text-[#FDE68A] bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded-xl p-3 leading-relaxed">
                Deleted players are moved to the Trash section and can be restored anytime or
                deleted permanently later.
              </p>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
                <button
                  type="button"
                  disabled={movingToTrash}
                  onClick={() => setConfirmMoveToTrashTargets([])}
                  className="px-4 py-2 rounded-xl border border-white/12 text-xs font-semibold text-[#C2C4D2] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={movingToTrash}
                  onClick={handleConfirmMoveToTrash}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {movingToTrash ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {confirmMoveToTrashTargets.length === 1
                      ? 'Move to Trash'
                      : `Move ${confirmMoveToTrashTargets.length} to Trash`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Deletion Confirmation Modal (Single & Bulk) */}
      {confirmPermanentDeleteTargets.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="permanent-delete-title"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="milon-glass rounded-2xl w-full max-w-md border-[#EF4444]/40 overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/35 flex items-center justify-center text-[#F87171]">
                  <Trash2 className="w-4 h-4" />
                </div>
                <h3 id="permanent-delete-title" className="font-display text-base font-bold text-white">
                  {confirmPermanentDeleteTargets.length === 1
                    ? 'Delete Chat Permanently?'
                    : `Delete ${confirmPermanentDeleteTargets.length} Players Permanently?`}
                </h3>
              </div>
              <button
                type="button"
                disabled={permanentlyDeleting}
                onClick={() => setConfirmPermanentDeleteTargets([])}
                aria-label="Close confirmation"
                className="p-1.5 rounded-lg text-[#A6A8B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {confirmPermanentDeleteTargets.length === 1 ? (
                <p className="text-sm text-[#D6D3E6] leading-relaxed">
                  You are about to permanently delete{' '}
                  <strong className="text-white">
                    {confirmPermanentDeleteTargets[0].displayName}
                  </strong>{' '}
                  (
                  <span className="font-mono text-xs text-[#A5A0BD]">
                    {confirmPermanentDeleteTargets[0].playerId}
                  </span>
                  ).
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-[#D6D3E6] leading-relaxed">
                    You are about to permanently delete{' '}
                    <strong className="text-white">
                      {confirmPermanentDeleteTargets.length} selected players
                    </strong>
                    :
                  </p>
                  <ul className="max-h-32 overflow-y-auto space-y-1 bg-black/35 border border-white/10 rounded-xl p-2.5 text-xs text-[#C2C4D2] milon-scroll">
                    {confirmPermanentDeleteTargets.slice(0, 6).map((target) => (
                      <li key={target.playerId} className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white truncate">
                          {target.displayName}
                        </span>
                        <span className="font-mono text-[10px] text-[#8C8FA3] shrink-0">
                          {target.playerId}
                        </span>
                      </li>
                    ))}
                    {confirmPermanentDeleteTargets.length > 6 && (
                      <li className="text-[11px] text-[#8C8FA3] pt-1">
                        ...and {confirmPermanentDeleteTargets.length - 6} more
                      </li>
                    )}
                  </ul>
                </div>
              )}

              <p className="text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/25 rounded-xl p-3 leading-relaxed">
                This will permanently erase the selected{' '}
                {confirmPermanentDeleteTargets.length === 1 ? 'conversation' : 'conversations'},
                full chat message history, and all stored images or files. This action cannot be
                undone.
              </p>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
                <button
                  type="button"
                  disabled={permanentlyDeleting}
                  onClick={() => setConfirmPermanentDeleteTargets([])}
                  className="px-4 py-2 rounded-xl border border-white/12 text-xs font-semibold text-[#C2C4D2] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={permanentlyDeleting}
                  onClick={handleConfirmPermanentDelete}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {permanentlyDeleting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {confirmPermanentDeleteTargets.length === 1
                      ? 'Delete Permanently'
                      : `Delete ${confirmPermanentDeleteTargets.length} Permanently`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Message for Everyone Confirmation Modal */}
      {confirmDeleteMessage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-msg-title"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="milon-glass rounded-2xl w-full max-w-md border-[#EF4444]/40 overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/35 flex items-center justify-center text-[#F87171]">
                  <Trash2 className="w-4 h-4" />
                </div>
                <h3 id="admin-delete-msg-title" className="font-display text-base font-bold text-white">
                  Delete Message for Everyone?
                </h3>
              </div>
              <button
                type="button"
                disabled={deletingMessage}
                onClick={() => setConfirmDeleteMessage(null)}
                aria-label="Close confirmation"
                className="p-1.5 rounded-lg text-[#A6A8B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-[#D6D3E6] leading-relaxed">
                This message will be permanently deleted for both Admin and the Player in real time.
              </p>
              {confirmDeleteMessage.text && (
                <p className="text-xs text-[#A5A0BD] bg-black/35 border border-white/10 rounded-xl p-3 line-clamp-3">
                  &ldquo;{confirmDeleteMessage.text}&rdquo;
                </p>
              )}
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
                <button
                  type="button"
                  disabled={deletingMessage}
                  onClick={() => setConfirmDeleteMessage(null)}
                  className="px-4 py-2 rounded-xl border border-white/12 text-xs font-semibold text-[#C2C4D2] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingMessage}
                  onClick={handleConfirmDeleteMessage}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {deletingMessage ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Delete for Everyone</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Separate Admin Panel Installation Prompt (shown ONLY after Admin Sign-In) */}
      <AdminInstallPopup
        enabledByAdminSettings={hubConfig.adminInstallPopupEnabled}
        isAuthenticatedAdmin={Boolean(user && adminSession)}
      />
    </div>
  );
}
