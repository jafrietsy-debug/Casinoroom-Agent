import { ClipboardEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  ExternalLink,
  FileText,
  Gift,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Paperclip,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ChatMessageRecord, ConversationRecord, WelcomeMessageItem } from '../types';
import {
  DEFAULT_SOCIAL_LINKS,
  type SocialLinksConfig,
  resolveContactLinks,
} from '../config/socialLinks';
import type { PushEnableResult } from '../services/pushNotificationService';
import { useNotificationSoundState } from '../services/notificationSoundService';
import { MilonMascotAvatar } from './BrandAssets';
import { MessageBubble } from './MessageBubble';
import { PinnedMessagesBar } from './PinnedMessagesBar';
import { PushNotificationSettingsPanel } from './PushNotificationBanner';
import { SocialBrandIcon } from './SocialBrandLinks';
import {
  extractNameFromPlayerReply,
  getPlayerDisplayName,
  isDefaultPlayerDisplayName,
} from '../services/playerIdentity';
import { formatFileSize, uploadChatAttachment } from '../services/attachmentService';
import {
  deleteChatMessage,
  editChatMessage,
  markPlayerRead,
  sendPlayerMessage,
  toggleMessagePin,
} from '../services/chatService';
import { formatWelcomeMessageText } from '../services/welcomeMessageService';

export interface LiveChatPushSettings {
  enabled: boolean;
  permission: NotificationPermission | 'unsupported';
  supported: boolean;
  requiresIosHomeScreen: boolean;
  hasVapidKey: boolean;
  busy: boolean;
  feedback: { type: 'success' | 'error'; text: string } | null;
  onEnable: () => Promise<PushEnableResult | void> | void;
  onDisable: () => Promise<void> | void;
}

interface LiveChatWidgetProps {
  playerId: string | null;
  conversation: ConversationRecord | null;
  messages: ChatMessageRecord[];
  messagesLoaded: boolean;
  welcomeMessages: WelcomeMessageItem[];
  isOpen: boolean;
  platformContext: string;
  syncError?: string | null;
  onOpen: () => void;
  onClose: () => void;
  onEnsurePlayerId: () => string;
  onClearContext: () => void;
  onOptimisticMessage?: (msg: ChatMessageRecord) => void;
  onRollbackOptimisticMessage?: (msgId: string) => void;
  pushSettings?: LiveChatPushSettings;
  socialLinks?: Partial<SocialLinksConfig>;
  onOpenBenefits?: (tab?: 'bonus' | 'cashout') => void;
}

export function LiveChatWidget({
  playerId,
  conversation,
  messages,
  messagesLoaded,
  welcomeMessages,
  isOpen,
  platformContext,
  syncError,
  onOpen,
  onClose,
  onEnsurePlayerId,
  onClearContext,
  onOptimisticMessage,
  onRollbackOptimisticMessage,
  pushSettings,
  socialLinks,
  onOpenBenefits,
}: LiveChatWidgetProps) {
  const [text, setText] = useState('');
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [pinUpdatingId, setPinUpdatingId] = useState<string | null>(null);
  const [confirmDeleteMsg, setConfirmDeleteMsg] = useState<ChatMessageRecord | null>(null);
  const [deletingMsg, setDeletingMsg] = useState(false);
  const [clickedWelcomeIds, setClickedWelcomeIds] = useState<string[]>([]);
  const [dismissedOnboarding, setDismissedOnboarding] = useState(false);
  const [awaitingNameReply, setAwaitingNameReply] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pushPanelOpen, setPushPanelOpen] = useState(false);
  const [pushNudgeDismissed, setPushNudgeDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('milon_player_push_nudge_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const { soundEnabled, soundBlockedByAutoplay, toggleSound, testSound } =
    useNotificationSoundState('player');

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const isNearBottomRef = useRef(true);
  const wasOpenRef = useRef(false);
  const prevLastMessageIdRef = useRef<string | null>(null);
  const hasStartedEmptyOnboardingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const unreadCount = conversation?.unreadByPlayer || 0;
  const messengerLink =
    resolveContactLinks(socialLinks).find((link) => link.id === 'facebook-messenger')?.href ||
    DEFAULT_SOCIAL_LINKS.facebookMessengerUrl;

  if (messagesLoaded && messages.length === 0) {
    hasStartedEmptyOnboardingRef.current = true;
  }

  const currentDisplayName =
    conversation?.displayName || (playerId ? getPlayerDisplayName(playerId) : 'New Player');
  const isDefaultName = isDefaultPlayerDisplayName(conversation?.displayName);
  const hasNamePromptInThread = useMemo(
    () =>
      awaitingNameReply ||
      messages.some((m) => m.sender === 'player' && /what is your name/i.test(m.text)),
    [awaitingNameReply, messages],
  );

  const formattedWelcomeOptions = useMemo(
    () =>
      welcomeMessages.map((item) => ({
        id: item.id,
        rawText: item.text,
        displayText: formatWelcomeMessageText(item.text, platformContext),
      })),
    [welcomeMessages, platformContext],
  );

  const remainingWelcomeOptions = useMemo(
    () => formattedWelcomeOptions.filter((opt) => !clickedWelcomeIds.includes(opt.id)),
    [formattedWelcomeOptions, clickedWelcomeIds],
  );

  const showFollowupWelcomeChips =
    hasStartedEmptyOnboardingRef.current &&
    messages.length > 0 &&
    !dismissedOnboarding &&
    !messages.some((m) => m.sender === 'admin') &&
    remainingWelcomeOptions.length > 0;

  const pinnedMessages = useMemo(
    () =>
      messages
        .filter((m) => m.isPinned)
        .sort(
          (a, b) =>
            (b.pinnedAt?.getTime() ?? b.createdAt?.getTime() ?? 0) -
            (a.pinnedAt?.getTime() ?? a.createdAt?.getTime() ?? 0),
        ),
    [messages],
  );

  useEffect(() => {
    if (isOpen && unreadCount > 0 && playerId) {
      markPlayerRead(playerId);
    }
  }, [isOpen, unreadCount, playerId]);

  const handleMessagesScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= 80;
  };

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    const el = messagesContainerRef.current;
    if (!el) return;

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    const lastMessage = messages[messages.length - 1];
    const lastMessageId = lastMessage?.id ?? null;
    const isNewTailMessage = lastMessageId !== null && lastMessageId !== prevLastMessageIdRef.current;
    const isOwnNewMessage = isNewTailMessage && lastMessage?.sender === 'player';
    prevLastMessageIdRef.current = lastMessageId;

    if (justOpened || isNearBottomRef.current || isOwnNewMessage) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: justOpened ? 'auto' : 'smooth',
      });
      if (justOpened || isOwnNewMessage) {
        isNearBottomRef.current = true;
      }
    }
  }, [isOpen, messages.length, messages]);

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

  const handleFileSelected = (file: File | null) => {
    setErrorMsg(null);
    if (!file) return;
    setStagedFile(file);
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          const named = new File([blob], `screenshot_${Date.now()}.png`, { type: blob.type });
          handleFileSelected(named);
          e.preventDefault();
          return;
        }
      }
    }
  };

  const handleSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = text.trim();
    if ((!trimmed && !stagedFile) || sending) return;

    const detectedName = trimmed
      ? extractNameFromPlayerReply(trimmed, isDefaultName && hasNamePromptInThread)
      : null;

    const activePlayerId = playerId || onEnsurePlayerId();
    setSending(true);
    setErrorMsg(null);
    let optimisticId = '';
    try {
      if (stagedFile) {
        const uploaded = await uploadChatAttachment(stagedFile, activePlayerId, 'player');
        const isImg = uploaded.attachmentMime.startsWith('image/');
        setText('');
        setStagedFile(null);
        await sendPlayerMessage(
          activePlayerId,
          {
            text: trimmed,
            messageType: isImg ? 'image' : 'file',
            attachmentId: uploaded.attachmentId,
            attachmentUrl: uploaded.attachmentUrl,
            attachmentName: uploaded.attachmentName,
            attachmentMime: uploaded.attachmentMime,
            attachmentSize: uploaded.attachmentSize,
            platformContext,
            displayName: detectedName || undefined,
          },
          (msg) => {
            optimisticId = msg.id;
            onOptimisticMessage?.(msg);
          },
        );
      } else {
        setText('');
        await sendPlayerMessage(
          activePlayerId,
          {
            text: trimmed,
            platformContext,
            displayName: detectedName || undefined,
          },
          (msg) => {
            optimisticId = msg.id;
            onOptimisticMessage?.(msg);
          },
        );
      }
      if (detectedName) {
        setAwaitingNameReply(false);
      } else if (platformContext) {
        onClearContext();
      }
    } catch (err) {
      if (optimisticId) onRollbackOptimisticMessage?.(optimisticId);
      if (!stagedFile && trimmed) setText(trimmed);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleWelcomePrompt = async (opt: { id: string; rawText: string; displayText: string }) => {
    if (sending) return;
    const activePlayerId = playerId || onEnsurePlayerId();
    setSending(true);
    setErrorMsg(null);
    const isNameQuestion = /what is your name/i.test(opt.rawText);
    let optimisticId = '';
    try {
      setClickedWelcomeIds((prev) => (prev.includes(opt.id) ? prev : [...prev, opt.id]));
      await sendPlayerMessage(
        activePlayerId,
        {
          text: opt.displayText,
          platformContext,
        },
        (msg) => {
          optimisticId = msg.id;
          onOptimisticMessage?.(msg);
        },
      );
      if (isNameQuestion) {
        setAwaitingNameReply(true);
        window.setTimeout(() => composerInputRef.current?.focus(), 60);
      } else if (platformContext) {
        onClearContext();
      }
    } catch (err) {
      if (optimisticId) onRollbackOptimisticMessage?.(optimisticId);
      setClickedWelcomeIds((prev) => prev.filter((id) => id !== opt.id));
      setErrorMsg(err instanceof Error ? err.message : 'Could not send welcome message.');
    } finally {
      setSending(false);
    }
  };

  const handleTogglePinMessage = async (msg: ChatMessageRecord) => {
    if (pinUpdatingId) return;
    const activePlayerId = playerId || onEnsurePlayerId();
    setPinUpdatingId(msg.id);
    setErrorMsg(null);
    try {
      await toggleMessagePin(activePlayerId, msg.id, !msg.isPinned, 'player');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update pinned message.');
    } finally {
      setPinUpdatingId(null);
    }
  };

  const handleEditOwnMessage = async (msg: ChatMessageRecord, newText: string) => {
    if (msg.sender !== 'player') return;
    const activePlayerId = playerId || onEnsurePlayerId();
    setErrorMsg(null);
    await editChatMessage(activePlayerId, msg, newText);
  };

  const handleConfirmDeleteOwnMessage = async () => {
    if (!confirmDeleteMsg || confirmDeleteMsg.sender !== 'player' || deletingMsg) return;
    const activePlayerId = playerId || onEnsurePlayerId();
    setDeletingMsg(true);
    setErrorMsg(null);
    try {
      await deleteChatMessage(activePlayerId, confirmDeleteMsg);
      setConfirmDeleteMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete message.');
    } finally {
      setDeletingMsg(false);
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

  return (
    <>
      {/* Floating Launcher Button when closed */}
      {!isOpen && (
        <button
          type="button"
          onClick={onOpen}
          aria-label="Open MILON Live Support Chat"
          className="milon-btn-gold fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 inline-flex items-center gap-2 sm:gap-2.5 px-3.5 py-2.5 sm:px-4 sm:py-3.5 min-h-[44px] rounded-full font-extrabold text-xs sm:text-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
          <span>Live Chat</span>
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.5 text-xs leading-none font-mono font-bold rounded-full bg-[#05040A] text-[#FFD24A] border border-[#FFD24A]/40">
              {unreadCount}
            </span>
          )}
        </button>
      )}

      {/* Messenger Panel (Independent Scrollbar D) */}
      {isOpen && (
        <aside
          aria-label="MILON Live Support Messenger"
          className="fixed inset-0 h-[100dvh] sm:inset-auto sm:bottom-5 sm:right-5 z-50 sm:w-[420px] sm:h-[620px] sm:max-h-[85dvh] flex flex-col sm:rounded-2xl overflow-hidden overscroll-contain bg-[#07060D] border border-[#A855F7]/40 shadow-[0_28px_80px_rgba(0,0,0,0.88),0_0_40px_rgba(147,51,234,0.22)]"
        >
          {/* Chat Header */}
          <div className="px-4 py-3.5 bg-gradient-to-r from-[#140E26] via-[#0E0B1A] to-[#1A0D20] border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="rounded-xl overflow-hidden border border-[#FFD24A]/45 bg-[#05040A] p-0.5 shrink-0">
                <MilonMascotAvatar size="sm" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-sm font-bold milon-gold-gradient truncate">
                    MILON Live Support
                  </h2>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#22C55E] shrink-0">
                    <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
                    <span>Online</span>
                  </span>
                </div>
                <p className="text-[11px] font-mono text-[#A5A0BD] truncate">
                  Session: {currentDisplayName}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenBenefits && (
                <button
                  type="button"
                  onClick={() => onOpenBenefits('bonus')}
                  aria-label="App Bonus and Cashout"
                  title="App Bonus & Cashout"
                  className="p-2 rounded-lg text-[#FFD24A] hover:bg-[#FFD24A]/15 transition-colors cursor-pointer"
                >
                  <Gift className="w-4 h-4" />
                </button>
              )}
              {pushSettings && (
                <button
                  type="button"
                  onClick={() => setPushPanelOpen((prev) => !prev)}
                  aria-label="Notification settings"
                  aria-expanded={pushPanelOpen}
                  title={
                    pushSettings.enabled && pushSettings.permission === 'granted'
                      ? 'Reply notifications enabled'
                      : pushSettings.permission === 'denied'
                        ? 'Notifications blocked — click for instructions'
                        : 'Enable reply notifications'
                  }
                  className={`relative p-2 rounded-lg transition-colors cursor-pointer ${
                    pushPanelOpen
                      ? 'bg-[#FFD24A]/20 text-[#FFD24A]'
                      : pushSettings.enabled && pushSettings.permission === 'granted'
                        ? 'text-[#4ADE80] hover:bg-[#22C55E]/15'
                        : pushSettings.permission === 'denied'
                          ? 'text-[#F87171] hover:bg-[#EF4444]/15'
                          : 'text-[#FFD24A] hover:bg-[#FFD24A]/15'
                  }`}
                >
                  {pushSettings.enabled && pushSettings.permission === 'granted' ? (
                    <BellRing className="w-4 h-4" />
                  ) : pushSettings.permission === 'denied' ? (
                    <BellOff className="w-4 h-4" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                  {!pushSettings.enabled &&
                    pushSettings.permission !== 'denied' &&
                    (pushSettings.supported || pushSettings.requiresIosHomeScreen) && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#FFD24A]"
                      />
                    )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (soundEnabled && soundBlockedByAutoplay) {
                    void testSound();
                  } else {
                    void toggleSound();
                  }
                }}
                aria-label={
                  soundEnabled && soundBlockedByAutoplay
                    ? 'Tap to enable notification sound'
                    : soundEnabled
                      ? 'Mute notification sound'
                      : 'Unmute notification sound'
                }
                title={
                  soundEnabled && soundBlockedByAutoplay
                    ? 'Browser blocked sound — tap to enable'
                    : soundEnabled
                      ? 'Notification Sound: ON (click to mute)'
                      : 'Notification Sound: OFF (click to enable)'
                }
                className={`relative p-2 rounded-lg transition-colors cursor-pointer ${
                  soundEnabled && soundBlockedByAutoplay
                    ? 'text-[#FBBF24] hover:bg-[#F59E0B]/15'
                    : soundEnabled
                      ? 'text-[#4ADE80] hover:bg-[#22C55E]/15'
                      : 'text-[#8C8FA3] hover:bg-white/10'
                }`}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                {soundEnabled && soundBlockedByAutoplay && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#F59E0B]"
                  />
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close live chat"
                className="p-2 rounded-lg text-[#B8B4CC] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Expandable Player Notification Settings */}
          {pushPanelOpen && pushSettings && (
            <div className="p-3 bg-[#090714] border-b border-white/10 shrink-0">
              <PushNotificationSettingsPanel
                role="player"
                enabled={pushSettings.enabled}
                permission={pushSettings.permission}
                supported={pushSettings.supported}
                requiresIosHomeScreen={pushSettings.requiresIosHomeScreen}
                hasVapidKey={pushSettings.hasVapidKey}
                busy={pushSettings.busy}
                feedback={pushSettings.feedback}
                onEnable={pushSettings.onEnable}
                onDisable={pushSettings.onDisable}
                onClose={() => setPushPanelOpen(false)}
              />
            </div>
          )}

          {/* Compact Explicit Opt-In Bar (never auto-requests permission) */}
          {!pushPanelOpen &&
            pushSettings &&
            !pushSettings.enabled &&
            !pushNudgeDismissed &&
            ((pushSettings.supported && pushSettings.hasVapidKey && pushSettings.permission !== 'denied') ||
              pushSettings.requiresIosHomeScreen) && (
              <div className="px-3.5 py-2 bg-[#120D24] border-b border-[#FFD24A]/25 flex items-center justify-between gap-2 shrink-0">
                <p className="text-[11px] text-[#E6E1F7] truncate">
                  Get instant alerts when MILON replies
                </p>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={pushSettings.busy}
                    onClick={() => {
                      if (pushSettings.requiresIosHomeScreen) {
                        setPushPanelOpen(true);
                      } else {
                        void pushSettings.onEnable();
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#FFD24A] hover:bg-[#FFE07D] text-[#05040A] text-[11px] font-extrabold disabled:opacity-50 cursor-pointer"
                  >
                    Enable Notifications
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPushNudgeDismissed(true);
                      try {
                        sessionStorage.setItem('milon_player_push_nudge_dismissed', '1');
                      } catch {
                        // Ignore storage errors
                      }
                    }}
                    aria-label="Dismiss notification prompt"
                    className="p-1 rounded text-[#8C8FA3] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

          {/* Autoplay Blocked Sound Prompt for Player */}
          {!pushPanelOpen && soundEnabled && soundBlockedByAutoplay && (
            <div className="px-3.5 py-2 bg-[#1A1308] border-b border-[#F59E0B]/35 flex items-center justify-between gap-2 shrink-0">
              <p className="text-[11px] text-[#FDE68A] truncate">
                Tap to enable notification sound on this device
              </p>
              <button
                type="button"
                onClick={() => {
                  void testSound();
                }}
                className="px-2.5 py-1 rounded-lg bg-[#FFD24A] hover:bg-[#FFE07D] text-[#05040A] text-[11px] font-extrabold shrink-0 cursor-pointer"
              >
                Enable Sound
              </button>
            </div>
          )}

          {/* Platform Context Banner */}
          {platformContext && (
            <div className="px-4 py-2 bg-gradient-to-r from-[#2B124C]/80 to-[#181036]/80 border-b border-[#EC4899]/35 flex items-center justify-between gap-2 text-xs shrink-0">
              <span className="text-[#FBCFE8] truncate">
                Platform inquiry: <strong className="text-[#FFD24A]">{platformContext}</strong>
              </span>
              <button
                type="button"
                onClick={onClearContext}
                className="text-[#C4C0D8] hover:text-white text-[11px] font-medium shrink-0 cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}

          {/* Pinned Messages & Links Area */}
          <PinnedMessagesBar
            pinnedMessages={pinnedMessages}
            viewerRole="player"
            unpinningId={pinUpdatingId}
            onUnpin={handleTogglePinMessage}
            onJumpToMessage={handleJumpToMessage}
          />

          {/* Message Feed (Independent Scrollbar D) */}
          <div
            ref={messagesContainerRef}
            onScroll={handleMessagesScroll}
            data-scroll-region="player-live-chat"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4 milon-scroll bg-[#05040A]"
          >
            {!messagesLoaded && messages.length === 0 ? (
              <div className="h-full flex items-center justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#FFD24A]" />
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6 space-y-4">
                <div className="rounded-2xl overflow-hidden border border-[#FFD24A]/40 bg-[#0D0B18] p-2 shadow-[0_12px_32px_rgba(255,210,74,0.16)]">
                  <MilonMascotAvatar size="lg" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-base font-bold milon-gold-gradient">
                    Chat Directly With MILON Admin
                  </h3>
                  <p className="text-xs text-[#B8B4CC] leading-relaxed max-w-xs">
                    No account needed. Your conversation is saved to this browser so you can pick up
                    where you left off anytime. Paste screenshots or attach files below.
                  </p>
                </div>

                <div className="flex flex-col items-center justify-center gap-2 pt-2 w-full max-w-xs">
                  {formattedWelcomeOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={sending}
                      onClick={() => handleWelcomePrompt(opt)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[#140F24] hover:bg-[#231740] border border-[#A855F7]/35 hover:border-[#FFD24A]/60 text-xs font-medium text-[#EAE6F7] disabled:opacity-50 transition-colors cursor-pointer text-center"
                    >
                      {opt.displayText}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  viewerRole="player"
                  counterpartyLastReadAt={conversation?.adminLastReadAt || null}
                  onTogglePin={handleTogglePinMessage}
                  pinUpdating={pinUpdatingId === msg.id}
                  onEditMessage={msg.sender === 'player' ? handleEditOwnMessage : undefined}
                  onRequestDeleteMessage={
                    msg.sender === 'player' ? (target) => setConfirmDeleteMsg(target) : undefined
                  }
                />
              ))
            )}
          </div>

          {/* Remaining Welcome Starter Chips during initial onboarding */}
          {showFollowupWelcomeChips && (
            <div className="px-3 py-2 bg-[#0B0917] border-t border-white/10 flex items-center gap-1.5 flex-wrap shrink-0">
              {remainingWelcomeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={sending}
                  onClick={() => handleWelcomePrompt(opt)}
                  className="px-2.5 py-1 rounded-lg bg-[#140F24] hover:bg-[#231740] border border-[#A855F7]/35 hover:border-[#FFD24A]/60 text-[11px] text-[#EAE6F7] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {opt.displayText}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setDismissedOnboarding(true)}
                aria-label="Hide welcome suggestions"
                className="ml-auto p-1 rounded text-[#8C8FA3] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Staged Attachment Preview */}
          {stagedFile && (
            <div className="px-4 py-2.5 bg-[#0D0F18] border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {stagedPreviewUrl ? (
                  <img
                    src={stagedPreviewUrl}
                    alt="Attachment preview"
                    className="w-10 h-10 rounded-lg object-cover border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-[#E5B84B]/15 text-[#F5D06B] flex items-center justify-center shrink-0">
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
                aria-label="Remove attachment"
                className="p-1.5 rounded-lg text-[#A6A8B8] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {(errorMsg || syncError) && (
            <div className="px-4 py-2 bg-[#EF4444]/15 border-t border-[#EF4444]/30 text-xs text-[#FCA5A5] shrink-0">
              {errorMsg || syncError}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-[#0E0B1A] border-t border-white/10 flex items-end gap-2 shrink-0"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,application/zip"
              className="hidden"
              onChange={(e) => {
                handleFileSelected(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach image, screenshot, or file"
              title="Attach image, screenshot, or file"
              className="p-2.5 rounded-xl bg-white/6 hover:bg-white/12 text-[#C4C0D8] hover:text-[#FFD24A] transition-colors shrink-0 cursor-pointer"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload screenshot or image"
              title="Send image or screenshot (or paste directly)"
              className="hidden sm:inline-flex p-2.5 rounded-xl bg-white/6 hover:bg-white/12 text-[#C4C0D8] hover:text-[#FFD24A] transition-colors shrink-0 cursor-pointer"
            >
              <ImageIcon className="w-4 h-4" />
            </button>

            <textarea
              ref={composerInputRef}
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={
                awaitingNameReply && isDefaultName
                  ? 'Type your name (e.g. Ahmed)...'
                  : 'Message, paste screenshot, or link...'
              }
              className="flex-1 resize-none rounded-xl bg-[#05040A] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-[#7C7796] focus:outline-none focus:border-[#EC4899] max-h-28 milon-scroll"
            />

            <button
              type="submit"
              disabled={sending || (!text.trim() && !stagedFile)}
              aria-label="Send message"
              className="milon-btn-neon p-2.5 rounded-xl disabled:opacity-40 disabled:pointer-events-none font-bold shrink-0 cursor-pointer"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>

          {/* Bottom Two-Option Navigation Bar (Live Chat & Messenger) */}
          <nav
            aria-label="Chat channel options"
            className="px-2.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:pb-2 bg-[#090713] border-t border-white/10 shrink-0"
          >
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={true}
                onClick={() => {
                  composerInputRef.current?.focus();
                  const el = messagesContainerRef.current;
                  if (el) {
                    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                  }
                }}
                className="relative flex items-center justify-center gap-2 min-h-[44px] px-3 py-2 rounded-xl bg-gradient-to-b from-[#231942] to-[#130E24] border border-[#FFD24A]/55 text-white shadow-[0_4px_18px_rgba(255,210,74,0.16)] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD24A]"
              >
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-0.5 rounded-full bg-[#FFD24A]"
                />
                <MessageSquare className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-[#FFD24A] shrink-0" />
                <span className="text-xs sm:text-[13px] font-bold tracking-tight text-white truncate">
                  Live Chat
                </span>
              </button>

              <a
                href={messengerLink}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onEnsurePlayerId()}
                aria-label="Open MILON Facebook Messenger in a new tab"
                className="group flex items-center justify-center gap-2 min-h-[44px] px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-[#0084FF]/12 border border-white/10 hover:border-[#38BDF8]/50 text-[#C4C0D8] hover:text-white transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
              >
                <SocialBrandIcon
                  id="facebook-messenger"
                  className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0"
                />
                <span className="text-xs sm:text-[13px] font-semibold tracking-tight truncate">
                  Messenger
                </span>
                <ExternalLink
                  className="w-3 h-3 text-[#8F8BA6] group-hover:text-[#60A5FA] shrink-0 transition-colors"
                  aria-hidden="true"
                />
              </a>
            </div>
          </nav>

          {/* Delete Own Message Confirmation Popup */}
          {confirmDeleteMsg && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="player-delete-msg-title"
              className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            >
              <div className="w-full max-w-xs rounded-2xl bg-[#100D1D] border border-[#EF4444]/40 p-5 space-y-4 shadow-2xl">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/35 flex items-center justify-center text-[#F87171] shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <h3 id="player-delete-msg-title" className="font-display text-sm font-bold text-white">
                    Delete Message?
                  </h3>
                </div>
                <p className="text-xs text-[#C4C0D8] leading-relaxed">
                  Are you sure you want to delete this message? It will be permanently removed from
                  the conversation.
                </p>
                {confirmDeleteMsg.text && (
                  <p className="text-xs text-[#A5A0BD] bg-black/35 border border-white/10 rounded-lg px-3 py-2 line-clamp-2">
                    &ldquo;{confirmDeleteMsg.text}&rdquo;
                  </p>
                )}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={deletingMsg}
                    onClick={() => setConfirmDeleteMsg(null)}
                    className="px-3.5 py-1.5 rounded-lg border border-white/15 text-xs font-semibold text-[#C4C0D8] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingMsg}
                    onClick={handleConfirmDeleteOwnMessage}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {deletingMsg && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Delete Message</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </aside>
      )}
    </>
  );
}
