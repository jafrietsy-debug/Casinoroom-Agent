import { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  CreditCard,
  Gift,
  Image as ImageIcon,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  fetchAiTrainingConfig,
  saveAiTrainingConfig,
  testAiTrainingReply,
  type AiModelOption,
  type AiPaymentMethod,
  type AiPaymentMethodId,
  type AiReplyScope,
  type AiRuleMode,
  type AiTrainingConfig,
  type AiTrainingRule,
  type AiTrainingTestResult,
} from '../services/aiTrainingService';
import {
  resolveAttachmentDataUrl,
  uploadChatAttachment,
} from '../services/attachmentService';
import {
  AdminFreeplaySection,
  DEFAULT_FREEPLAY_INTRO_MESSAGE,
} from './AdminFreeplaySection';
import {
  AdminDepositAccountsSection,
  DEFAULT_DEPOSIT_INTRO_MESSAGE,
} from './AdminDepositAccountsSection';
import { renderFormattedText } from './MessageBubble';

const DEFAULT_SCREENSHOT_REMINDER =
  'After sending your payment, please make sure to send the payment screenshot here so our team can verify and load your account right away.';

const PAYMENT_METHOD_META: Array<{
  id: AiPaymentMethodId;
  label: string;
  tagLabel: string;
  tagPlaceholder: string;
  emailPlaceholder: string;
  linkPlaceholder: string;
  testExample: string;
}> = [
  {
    id: 'chime',
    label: 'Chime',
    tagLabel: 'Chime Tag / Sign',
    tagPlaceholder: 'e.g. $YourChimeSign or Full Name',
    emailPlaceholder: 'e.g. chime@yourdomain.com',
    linkPlaceholder: 'e.g. https://member.chime.com/pay/...',
    testExample: 'I need chime for deposit',
  },
  {
    id: 'cashapp',
    label: 'Cash App',
    tagLabel: 'Cash Tag',
    tagPlaceholder: 'e.g. $YourCashTag',
    emailPlaceholder: 'Optional Cash App email',
    linkPlaceholder: 'e.g. https://cash.app/$YourCashTag',
    testExample: 'send me cashapp please',
  },
  {
    id: 'paypal',
    label: 'PayPal',
    tagLabel: 'PayPal Tag / Handle',
    tagPlaceholder: 'e.g. @YourPayPalHandle',
    emailPlaceholder: 'e.g. paypal@yourdomain.com',
    linkPlaceholder: 'e.g. https://paypal.me/YourName',
    testExample: 'can I pay with paypal',
  },
  {
    id: 'venmo',
    label: 'Venmo',
    tagLabel: 'Venmo Handle',
    tagPlaceholder: 'e.g. @YourVenmo',
    emailPlaceholder: 'Optional Venmo email',
    linkPlaceholder: 'e.g. https://venmo.com/u/YourVenmo',
    testExample: 'give me venmo',
  },
  {
    id: 'stripe',
    label: 'Stripe',
    tagLabel: 'Stripe Note / Label',
    tagPlaceholder: 'Optional label or card instruction',
    emailPlaceholder: 'Optional billing / support email',
    linkPlaceholder: 'e.g. https://buy.stripe.com/...',
    testExample: 'I want to deposit via stripe',
  },
  {
    id: 'btc',
    label: 'BTC (Bitcoin)',
    tagLabel: 'BTC Wallet Address',
    tagPlaceholder: 'e.g. bc1q...',
    emailPlaceholder: 'Optional (leave blank if not used)',
    linkPlaceholder: 'Optional payment link',
    testExample: 'send btc address',
  },
];

const DEFAULT_PAYMENT_METHODS: AiPaymentMethod[] = PAYMENT_METHOD_META.map((m) => ({
  id: m.id,
  label: m.label,
  enabled: false,
  tagOrAddress: '',
  email: '',
  paymentLink: '',
  message: DEFAULT_SCREENSHOT_REMINDER,
  imageAttachmentId: '',
  imageUrl: '',
  imageName: '',
  imageMime: '',
  imageSize: 0,
}));

function isPaymentMethodReady(method: AiPaymentMethod): boolean {
  return Boolean(
    method.enabled &&
      (method.tagOrAddress.trim() ||
        method.email.trim() ||
        method.paymentLink.trim() ||
        method.imageAttachmentId.trim() ||
        method.imageUrl.trim()),
  );
}

const DEFAULT_CONFIG: AiTrainingConfig = {
  enabled: true,
  replyScope: 'all',
  adminPauseMinutes: 5,
  englishOnly: true,
  ruleFallbackEnabled: true,
  ruleFallbackDelaySeconds: 6,
  maxReplies: 3,
  model: 'gemini-3.5-flash-lite',
  customInstructions:
    'Always communicate strictly in clear, polite, natural English only. Never reply in Urdu, Roman Urdu, Hindi, or any other language. For account creation, deposits, bonuses, or cashouts, acknowledge clearly and let the player know our live Admin team will handle processing.',
  handoffMessage:
    'A live human Admin support agent will take over from here and reply to you shortly.',
  rules: [],
  paymentMethods: DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m })),
  freeplayEnabled: true,
  freeplayIntroMessage: DEFAULT_FREEPLAY_INTRO_MESSAGE,
  freeplayGames: [],
  depositEnabled: true,
  depositIntroMessage: DEFAULT_DEPOSIT_INTRO_MESSAGE,
  depositGames: [],
};

const STARTER_RULES: Array<Omit<AiTrainingRule, 'id'>> = [
  {
    enabled: true,
    title: 'Greeting / Hello',
    triggerKeywords: 'salam, assalam, hi, hello, hey, aoa',
    replyGuidance:
      'Hello! Welcome to MILON Gaming Hub. How can we assist you today with a new account, deposit, bonus, or cashout?',
    mode: 'instant',
  },
  {
    enabled: true,
    title: 'New Account / Game ID',
    triggerKeywords: 'account, new id, game id, signup, register, create id, id banwani',
    replyGuidance:
      'Sure! Please share your preferred game name (e.g., Orion Stars, Fire Kirin, Juwa, or Game Vault) and our live Admin team will set up your account right away.',
    mode: 'instant',
  },
  {
    enabled: true,
    title: 'Deposit / Recharge',
    triggerKeywords: 'deposit, load, recharge, top up, add money, payment, cashapp, chime, zelle',
    replyGuidance:
      'Our live Admin team provides payment details and confirms all deposits. Which game platform and deposit amount would you like to start with?',
    mode: 'ai',
  },
  {
    enabled: true,
    title: 'Cashout / Withdraw',
    triggerKeywords: 'cashout, withdraw, redeem, payout, withdrawal',
    replyGuidance:
      'Our live Admin team processes all cashout requests. Please share your game name, username, and cashout amount so our team can review it quickly.',
    mode: 'ai',
  },
];

function makeRuleId(): string {
  return `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function AdminAiAgentTab() {
  const [config, setConfig] = useState<AiTrainingConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  // Payment methods UI state
  const [activePaymentId, setActivePaymentId] = useState<AiPaymentMethodId>('chime');
  const [uploadingPaymentId, setUploadingPaymentId] = useState<AiPaymentMethodId | null>(null);
  const [paymentUploadError, setPaymentUploadError] = useState<string | null>(null);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [testPreviewUrl, setTestPreviewUrl] = useState<string | null>(null);
  const [resetFreeplayKeys, setResetFreeplayKeys] = useState<string[]>([]);

  // Live training simulator state
  const [testInput, setTestInput] = useState('');
  const [testReplySlot, setTestReplySlot] = useState<number>(1);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AiTrainingTestResult | null>(null);

  const normalizePaymentMethods = (raw?: AiPaymentMethod[]): AiPaymentMethod[] => {
    const byId = new Map<string, AiPaymentMethod>();
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item && item.id) byId.set(item.id, item);
      }
    }
    return DEFAULT_PAYMENT_METHODS.map((def) => {
      const existing = byId.get(def.id);
      return existing
        ? {
            ...def,
            ...existing,
            message: existing.message || def.message,
          }
        : { ...def };
    });
  };

  const loadConfig = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchAiTrainingConfig();
      setConfig({
        ...res.config,
        paymentMethods: normalizePaymentMethods(res.config.paymentMethods),
        freeplayEnabled: res.config.freeplayEnabled !== false,
        freeplayIntroMessage:
          res.config.freeplayIntroMessage || DEFAULT_FREEPLAY_INTRO_MESSAGE,
        freeplayGames: Array.isArray(res.config.freeplayGames)
          ? res.config.freeplayGames
          : [],
        depositEnabled: res.config.depositEnabled !== false,
        depositIntroMessage:
          res.config.depositIntroMessage || DEFAULT_DEPOSIT_INTRO_MESSAGE,
        depositGames: Array.isArray(res.config.depositGames)
          ? res.config.depositGames
          : [],
      });
      setResetFreeplayKeys([]);
      setGeminiConfigured(res.geminiConfigured);
      setDirty(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load AI training settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  // Resolve previews for pre-uploaded payment method QR/screener images
  const activePayment =
    config.paymentMethods.find((m) => m.id === activePaymentId) ||
    DEFAULT_PAYMENT_METHODS[0];

  useEffect(() => {
    const key = activePayment.imageAttachmentId || activePayment.imageUrl;
    if (!key) return;
    if (activePayment.imageUrl) {
      setPreviewUrls((prev) =>
        prev[activePayment.id] === activePayment.imageUrl
          ? prev
          : { ...prev, [activePayment.id]: activePayment.imageUrl },
      );
      return;
    }
    let active = true;
    resolveAttachmentDataUrl(activePayment.imageAttachmentId, activePayment.imageUrl).then(
      (url) => {
        if (!active || !url) return;
        setPreviewUrls((prev) => ({ ...prev, [activePayment.id]: url }));
      },
    );
    return () => {
      active = false;
    };
  }, [activePayment.id, activePayment.imageAttachmentId, activePayment.imageUrl]);

  const updateConfig = (patch: Partial<AiTrainingConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
    setDirty(true);
    setSaveNotice(null);
    setSaveError(null);
  };

  const updatePaymentMethod = (
    id: AiPaymentMethodId,
    patch: Partial<AiPaymentMethod>,
  ) => {
    setConfig((prev) => ({
      ...prev,
      paymentMethods: normalizePaymentMethods(prev.paymentMethods).map((m) =>
        m.id === id ? { ...m, ...patch } : m,
      ),
    }));
    setDirty(true);
    setSaveNotice(null);
    setSaveError(null);
  };

  const handleUploadPaymentImage = async (id: AiPaymentMethodId, file: File) => {
    if (!file.type.startsWith('image/')) {
      setPaymentUploadError('Please choose a valid image file (PNG, JPG, WEBP, or GIF).');
      return;
    }
    setUploadingPaymentId(id);
    setPaymentUploadError(null);
    try {
      const uploaded = await uploadChatAttachment(file, 'admin_ai_payment', 'admin');
      updatePaymentMethod(id, {
        imageAttachmentId: uploaded.attachmentId,
        imageUrl: uploaded.attachmentUrl,
        imageName: uploaded.attachmentName,
        imageMime: uploaded.attachmentMime,
        imageSize: uploaded.attachmentSize,
      });
      if (uploaded.attachmentUrl) {
        setPreviewUrls((prev) => ({ ...prev, [id]: uploaded.attachmentUrl }));
      } else {
        const resolved = await resolveAttachmentDataUrl(uploaded.attachmentId, '');
        if (resolved) {
          setPreviewUrls((prev) => ({ ...prev, [id]: resolved }));
        }
      }
    } catch (err) {
      setPaymentUploadError(
        err instanceof Error ? err.message : 'Failed to upload payment image.',
      );
    } finally {
      setUploadingPaymentId(null);
    }
  };

  const handleRemovePaymentImage = (id: AiPaymentMethodId) => {
    updatePaymentMethod(id, {
      imageAttachmentId: '',
      imageUrl: '',
      imageName: '',
      imageMime: '',
      imageSize: 0,
    });
    setPreviewUrls((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setPaymentUploadError(null);
  };

  const updateRule = (id: string, patch: Partial<AiTrainingRule>) => {
    setConfig((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
    setDirty(true);
    setSaveNotice(null);
    setSaveError(null);
  };

  const handleAddRule = () => {
    const nextRule: AiTrainingRule = {
      id: makeRuleId(),
      enabled: true,
      title: '',
      triggerKeywords: '',
      replyGuidance: '',
      mode: 'instant',
    };
    updateConfig({ rules: [nextRule, ...config.rules] });
  };

  const handleLoadStarterRules = () => {
    const existingTitles = new Set(config.rules.map((r) => r.title.toLowerCase()));
    const additions: AiTrainingRule[] = STARTER_RULES.filter(
      (r) => !existingTitles.has(r.title.toLowerCase()),
    ).map((r) => ({ ...r, id: makeRuleId() }));
    if (additions.length === 0) return;
    updateConfig({ rules: [...config.rules, ...additions] });
  };

  const handleDeleteRule = (id: string) => {
    updateConfig({ rules: config.rules.filter((r) => r.id !== id) });
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveNotice(null);
    setSaveError(null);
    try {
      const saved = await saveAiTrainingConfig(config, resetFreeplayKeys);
      setConfig({
        ...saved,
        paymentMethods: normalizePaymentMethods(saved.paymentMethods),
        freeplayEnabled: saved.freeplayEnabled !== false,
        freeplayIntroMessage:
          saved.freeplayIntroMessage || DEFAULT_FREEPLAY_INTRO_MESSAGE,
        freeplayGames: Array.isArray(saved.freeplayGames)
          ? saved.freeplayGames
          : [],
        depositEnabled: saved.depositEnabled !== false,
        depositIntroMessage:
          saved.depositIntroMessage || DEFAULT_DEPOSIT_INTRO_MESSAGE,
        depositGames: Array.isArray(saved.depositGames)
          ? saved.depositGames
          : [],
      });
      setResetFreeplayKeys([]);
      setDirty(false);
      setSaveNotice(
        'AI Agent training, payment methods, free play & deposit accounts saved and active immediately.',
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save AI training.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunTest = async (overrideMessage?: string) => {
    const sample = (overrideMessage ?? testInput).trim();
    if (!sample) return;
    if (overrideMessage !== undefined) setTestInput(overrideMessage);
    setTesting(true);
    setTestResult(null);
    setTestPreviewUrl(null);
    try {
      const res = await testAiTrainingReply(sample, config, testReplySlot);
      setTestResult(res);
      if (res.attachmentUrl) {
        setTestPreviewUrl(res.attachmentUrl);
      } else if (res.attachmentId) {
        const resolved = await resolveAttachmentDataUrl(res.attachmentId, '');
        if (resolved) setTestPreviewUrl(resolved);
      }
    } catch (err) {
      setTestResult({
        ok: false,
        error: err instanceof Error ? err.message : 'Test failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="milon-glass rounded-2xl p-10 flex items-center justify-center gap-3 text-sm text-[#B8B4CC]">
        <Loader2 className="w-5 h-5 animate-spin text-[#FFD24A]" />
        <span>Loading AI Agent training...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Save Bar */}
      <div className="milon-glass rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FFD24A]/15 border border-[#FFD24A]/35 flex items-center justify-center">
              <Bot className="w-5 h-5 text-[#FFD24A]" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white leading-tight">
                AI Support Agent Training
              </h2>
              <p className="text-xs text-[#A5A0BD]">
                Teach exact replies, control reply speed, and cap auto-replies per player.
              </p>
            </div>
          </div>
          {geminiConfigured === false && (
            <p className="text-xs text-[#FCA5A5] pt-1">
              Note: Server `GEMINI_API_KEY` is not set yet. Instant Keyword Rules still work immediately; add the key on Vercel for AI-generated replies.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadConfig()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-[#D6D2E6] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="milon-btn-gold inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'Saving...' : dirty ? 'Save Training*' : 'Save Training'}</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {loadError}
        </div>
      )}
      {saveError && (
        <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {saveError}
        </div>
      )}
      {saveNotice && (
        <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{saveNotice}</span>
        </div>
      )}

      {/* Core Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* Auto-reply On/Off */}
        <div className="milon-glass rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white">AI Auto-Reply</p>
            <p className="text-xs text-[#A5A0BD]">
              {config.enabled
                ? 'Active for player Live Chat'
                : 'Paused — Admin handles all replies'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateConfig({ enabled: !config.enabled })}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              config.enabled
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'bg-white/10 text-[#B8B4CC] border border-white/15'
            }`}
          >
            {config.enabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Who AI replies to */}
        <div className="milon-glass rounded-2xl p-4 space-y-2">
          <label className="block text-sm font-bold text-white">
            Reply Audience
          </label>
          <select
            value={config.replyScope}
            onChange={(e) =>
              updateConfig({ replyScope: e.target.value as AiReplyScope })
            }
            className="w-full rounded-xl bg-[#0D0B18] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]/60"
          >
            <option value="all">All Players — New &amp; Existing (Default)</option>
            <option value="new_only">New Players Only (Stop after Admin replies)</option>
          </select>
        </div>

        {/* Language Mode */}
        <div className="milon-glass rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white">English Only</p>
            <p className="text-xs text-[#A5A0BD]">
              {config.englishOnly
                ? 'Always reply strictly in English'
                : 'Match each player language'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateConfig({ englishOnly: !config.englishOnly })}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              config.englishOnly
                ? 'bg-[#FFD24A]/20 text-[#FFD24A] border border-[#FFD24A]/40'
                : 'bg-white/10 text-[#B8B4CC] border border-white/15'
            }`}
          >
            {config.englishOnly ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Max Replies per player round */}
        <div className="milon-glass rounded-2xl p-4 space-y-2">
          <label className="block text-sm font-bold text-white">
            Max Replies per Chat Round
          </label>
          <select
            value={config.maxReplies}
            onChange={(e) => {
              const next = Number(e.target.value);
              updateConfig({ maxReplies: next });
              if (testReplySlot > next) setTestReplySlot(next);
            }}
            className="w-full rounded-xl bg-[#0D0B18] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]/60"
          >
            <option value={1}>1 automatic reply</option>
            <option value={2}>2 automatic replies</option>
            <option value={3}>3 automatic replies (Recommended)</option>
            <option value={4}>4 automatic replies</option>
            <option value={5}>5 automatic replies</option>
          </select>
        </div>

        {/* Pause after human Admin replies (only when All Players is active) */}
        <div className="milon-glass rounded-2xl p-4 space-y-2">
          <label className="block text-sm font-bold text-white">
            Pause After Admin Replies
          </label>
          <select
            value={config.adminPauseMinutes}
            disabled={config.replyScope === 'new_only'}
            onChange={(e) => updateConfig({ adminPauseMinutes: Number(e.target.value) })}
            className="w-full rounded-xl bg-[#0D0B18] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]/60 disabled:opacity-50"
          >
            <option value={0}>No pause (Always answer)</option>
            <option value={5}>5 minutes (Recommended)</option>
            <option value={15}>15 minutes</option>
            <option value={30}>30 minutes</option>
            <option value={60}>60 minutes</option>
          </select>
        </div>

        {/* Speed / Model Mode */}
        <div className="milon-glass rounded-2xl p-4 space-y-2">
          <label className="block text-sm font-bold text-white">
            AI Reply Speed Mode
          </label>
          <select
            value={config.model}
            onChange={(e) => updateConfig({ model: e.target.value as AiModelOption })}
            className="w-full rounded-xl bg-[#0D0B18] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]/60"
          >
            <option value="gemini-3.5-flash-lite">
              Fastest (~1–2 sec) — Flash Lite
            </option>
            <option value="gemini-helium">
              Smart (~10 sec) — Gemini Helium
            </option>
          </select>
        </div>
      </div>

      {/* Delayed Rule Fallback Bar */}
      <div className="milon-glass rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[#FFD24A]/20">
        <div className="space-y-0.5">
          <p className="text-sm font-bold text-white">
            Rule Auto-Fallback (Even After First {config.maxReplies} Replies)
          </p>
          <p className="text-xs text-[#A5A0BD]">
            If any player (new or existing) sends a message matching one of your saved rules and Admin does not reply within the wait time, the AI sends that rule reply automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={config.ruleFallbackDelaySeconds}
            disabled={!config.ruleFallbackEnabled}
            onChange={(e) =>
              updateConfig({ ruleFallbackDelaySeconds: Number(e.target.value) })
            }
            className="rounded-xl bg-[#0D0B18] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]/60 disabled:opacity-50"
          >
            <option value={5}>Wait 5 sec</option>
            <option value={6}>Wait 6 sec (Default)</option>
            <option value={7}>Wait 7 sec</option>
            <option value={10}>Wait 10 sec</option>
          </select>
          <button
            type="button"
            onClick={() =>
              updateConfig({ ruleFallbackEnabled: !config.ruleFallbackEnabled })
            }
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              config.ruleFallbackEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'bg-white/10 text-[#B8B4CC] border border-white/15'
            }`}
          >
            {config.ruleFallbackEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Left: Payment Methods + Instructions + Training Rules */}
        <div className="xl:col-span-2 space-y-6">
          {/* Instant Deposit Payment Methods */}
          {(() => {
            const activeMeta =
              PAYMENT_METHOD_META.find((m) => m.id === activePaymentId) ||
              PAYMENT_METHOD_META[0];
            const readyCount = config.paymentMethods.filter(isPaymentMethodReady).length;
            const activeReady = isPaymentMethodReady(activePayment);
            const activePreview =
              previewUrls[activePayment.id] || activePayment.imageUrl || '';

            return (
              <div className="milon-glass rounded-2xl p-5 space-y-4 border border-[#FFD24A]/25">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-[#FFD24A]" />
                      <span>
                        Payment Methods — Instant Deposit Auto-Send ({readyCount}/6 Ready)
                      </span>
                    </h3>
                    <p className="text-xs text-[#A5A0BD] mt-0.5">
                      Pre-upload your QR/screener image, link, tag, email, and message. When a player asks for any enabled method (e.g. Chime, Cash App, PayPal, Venmo, Stripe, BTC), the AI sends it immediately with a screenshot reminder.
                    </p>
                  </div>
                </div>

                {/* Method Selector Tabs */}
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHOD_META.map((meta) => {
                    const method =
                      config.paymentMethods.find((m) => m.id === meta.id) ||
                      DEFAULT_PAYMENT_METHODS.find((m) => m.id === meta.id)!;
                    const isActive = activePaymentId === meta.id;
                    const ready = isPaymentMethodReady(method);
                    return (
                      <button
                        key={meta.id}
                        type="button"
                        onClick={() => {
                          setActivePaymentId(meta.id);
                          setPaymentUploadError(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                          isActive
                            ? 'border-[#FFD24A] bg-[#FFD24A]/18 text-[#FFD24A]'
                            : 'border-white/12 bg-[#0D0B18]/80 text-[#D6D2E6] hover:border-white/30 hover:text-white'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            ready
                              ? 'bg-emerald-400'
                              : method.enabled
                                ? 'bg-amber-400'
                                : 'bg-[#64748B]'
                          }`}
                        />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Selected Method Form */}
                <div className="rounded-xl border border-white/12 bg-[#0D0B18]/85 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-white">{activeMeta.label}</p>
                      <p className="text-[11px] text-[#A5A0BD]">
                        {activeReady
                          ? 'Active — will auto-send immediately when a player asks for it.'
                          : activePayment.enabled
                            ? 'Turned ON, but add at least a Tag, Email, Link, or Image so it can send.'
                            : 'Turned OFF — save details and switch ON when ready.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleRunTest(activeMeta.testExample)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FFD24A]/30 bg-[#FFD24A]/10 text-[11px] font-semibold text-[#FFD24A] hover:bg-[#FFD24A]/20 transition-colors cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updatePaymentMethod(activePayment.id, {
                            enabled: !activePayment.enabled,
                          })
                        }
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          activePayment.enabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : 'bg-white/10 text-[#B8B4CC] border border-white/15'
                        }`}
                      >
                        {activePayment.enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                        {activeMeta.tagLabel}
                      </label>
                      <input
                        type="text"
                        value={activePayment.tagOrAddress}
                        onChange={(e) =>
                          updatePaymentMethod(activePayment.id, {
                            tagOrAddress: e.target.value,
                          })
                        }
                        maxLength={180}
                        placeholder={activeMeta.tagPlaceholder}
                        className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        value={activePayment.email}
                        onChange={(e) =>
                          updatePaymentMethod(activePayment.id, {
                            email: e.target.value,
                          })
                        }
                        maxLength={180}
                        placeholder={activeMeta.emailPlaceholder}
                        className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                      Payment Link (Optional URL)
                    </label>
                    <input
                      type="url"
                      value={activePayment.paymentLink}
                      onChange={(e) =>
                        updatePaymentMethod(activePayment.id, {
                          paymentLink: e.target.value,
                        })
                      }
                      maxLength={1000}
                      placeholder={activeMeta.linkPlaceholder}
                      className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60"
                    />
                  </div>

                  {/* QR / Screener Image Upload + URL */}
                  <div className="space-y-2">
                    <label className="block text-[11px] font-semibold text-[#C4C0D8]">
                      QR / Screener Image (Sent with the payment details)
                    </label>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#FFD24A]/35 bg-[#FFD24A]/10 text-xs font-semibold text-[#FFD24A] hover:bg-[#FFD24A]/20 transition-colors cursor-pointer shrink-0">
                        {uploadingPaymentId === activePayment.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {uploadingPaymentId === activePayment.id
                            ? 'Uploading...'
                            : 'Upload Image'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          disabled={uploadingPaymentId === activePayment.id}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) {
                              void handleUploadPaymentImage(activePayment.id, file);
                            }
                          }}
                        />
                      </label>

                      <input
                        type="url"
                        value={activePayment.imageUrl}
                        onChange={(e) =>
                          updatePaymentMethod(activePayment.id, {
                            imageUrl: e.target.value,
                            imageAttachmentId: e.target.value.trim()
                              ? ''
                              : activePayment.imageAttachmentId,
                            imageMime: e.target.value.trim()
                              ? 'image/png'
                              : activePayment.imageMime,
                          })
                        }
                        maxLength={2000}
                        placeholder="Or paste an https:// image URL"
                        className="flex-1 rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60"
                      />
                    </div>

                    {paymentUploadError && (
                      <p className="text-[11px] text-red-300">{paymentUploadError}</p>
                    )}

                    {(activePayment.imageAttachmentId || activePayment.imageUrl) && (
                      <div className="flex items-center gap-3 p-2.5 rounded-xl border border-white/10 bg-black/30">
                        {activePreview ? (
                          <img
                            src={activePreview}
                            alt={`${activeMeta.label} payment preview`}
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-lg object-cover border border-white/10 shrink-0"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                            <ImageIcon className="w-5 h-5 text-[#8C8FA3]" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">
                            {activePayment.imageName || `${activeMeta.label} QR / Screener`}
                          </p>
                          <p className="text-[11px] text-emerald-300">
                            Ready to attach automatically in Live Chat
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemovePaymentImage(activePayment.id)}
                          aria-label="Remove payment image"
                          className="p-1.5 rounded-lg text-[#B8B4CC] hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                      Message Sent With Payment Details
                    </label>
                    <textarea
                      value={activePayment.message}
                      onChange={(e) =>
                        updatePaymentMethod(activePayment.id, {
                          message: e.target.value,
                        })
                      }
                      rows={2}
                      maxLength={1200}
                      placeholder={DEFAULT_SCREENSHOT_REMINDER}
                      className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60 resize-y"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-[#9E99B5]">
                  Remember to click <strong className="text-[#FFD24A]">Save Training</strong> at the top after updating payment methods so changes go live immediately.
                </p>
              </div>
            );
          })()}

          {/* Free Play Accounts Auto-Send */}
          <AdminFreeplaySection
            enabled={config.freeplayEnabled}
            introMessage={config.freeplayIntroMessage}
            games={config.freeplayGames}
            onChange={(patch) => updateConfig(patch)}
            onMarkAccountReset={(gameId, accountId) => {
              const key = `${gameId}::${accountId}`;
              setResetFreeplayKeys((prev) =>
                prev.includes(key) ? prev : [...prev, key],
              );
            }}
            onPreview={(msg) => void handleRunTest(msg)}
          />

          {/* Deposit / New Game Accounts Auto-Send */}
          <AdminDepositAccountsSection
            enabled={config.depositEnabled}
            introMessage={config.depositIntroMessage}
            games={config.depositGames}
            onChange={(patch) => updateConfig(patch)}
            onPreview={(msg) => void handleRunTest(msg)}
          />

          {/* General Instructions */}
          <div className="milon-glass rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FFD24A]" />
              <span>General Instructions (AI ko kaisa jawab dena hai)</span>
            </h3>
              <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#C4C0D8] mb-1.5">
                  Tone, Policies &amp; Language Style
                </label>
                <textarea
                  value={config.customInstructions}
                  onChange={(e) => updateConfig({ customInstructions: e.target.value })}
                  rows={4}
                  maxLength={3000}
                  placeholder="Example: Always reply strictly in clear, polite English. Never use any other language. Acknowledge deposits and cashouts and let the player know our live Admin team will handle processing."
                  className="w-full rounded-xl bg-[#0D0B18] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60 resize-y"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#C4C0D8] mb-1.5">
                  Final Handoff Message (Sent on the last automatic reply)
                </label>
                <input
                  type="text"
                  value={config.handoffMessage}
                  onChange={(e) => updateConfig({ handoffMessage: e.target.value })}
                  maxLength={400}
                  placeholder="A live human Admin support agent will take over from here and reply shortly."
                  className="w-full rounded-xl bg-[#0D0B18] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60"
                />
              </div>
            </div>
          </div>

          {/* Keyword -> Reply Training Rules */}
          <div className="milon-glass rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#FFD24A]" />
                  <span>Message → Reply Training Rules ({config.rules.length}/30)</span>
                </h3>
                <p className="text-xs text-[#A5A0BD] mt-0.5">
                  All saved rules apply to <strong className="text-white">{config.replyScope === 'all' ? 'all players (new & existing)' : 'new players only'}</strong>. Use <strong className="text-[#FFD24A]">Instant Reply</strong> for exact under-1s answers (write them in English if English Only is ON) or <strong className="text-[#C4C0D8]">AI Guidance</strong>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {config.rules.length < 4 && (
                  <button
                    type="button"
                    onClick={handleLoadStarterRules}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#FFD24A]/35 bg-[#FFD24A]/10 text-xs font-semibold text-[#FFD24A] hover:bg-[#FFD24A]/20 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Load Starter Rules</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddRule}
                  disabled={config.rules.length >= 30}
                  className="milon-btn-gold inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Rule</span>
                </button>
              </div>
            </div>

            {config.rules.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-[#0D0B18]/60 p-6 text-center space-y-2">
                <p className="text-xs text-[#B8B4CC]">
                  No custom message rules yet. Add a rule or click <strong>Load Starter Rules</strong> to train greetings, account IDs, deposits, and cashouts.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {config.rules.map((rule) => (
                  <div
                    key={rule.id}
                    className={`rounded-xl border p-4 space-y-3 transition-colors ${
                      rule.enabled
                        ? 'border-white/15 bg-[#0D0B18]/80'
                        : 'border-white/10 bg-[#0D0B18]/40 opacity-65'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        value={rule.title}
                        onChange={(e) => updateRule(rule.id, { title: e.target.value })}
                        placeholder="Rule Name (e.g. Deposit Guide)"
                        maxLength={80}
                        className="flex-1 min-w-[160px] rounded-lg bg-black/30 border border-white/10 px-3 py-1.5 text-xs font-semibold text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60"
                      />

                      <div className="flex items-center gap-2">
                        <select
                          value={rule.mode}
                          onChange={(e) =>
                            updateRule(rule.id, { mode: e.target.value as AiRuleMode })
                          }
                          className="rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#FFD24A] focus:outline-none"
                        >
                          <option value="instant">Instant Reply (&lt;1s)</option>
                          <option value="ai">AI Guidance</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => updateRule(rule.id, { enabled: !rule.enabled })}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            rule.enabled
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                              : 'bg-white/10 text-[#B8B4CC] border border-white/15'
                          }`}
                        >
                          {rule.enabled ? 'ON' : 'OFF'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          aria-label="Delete rule"
                          className="p-1.5 rounded-lg text-[#B8B4CC] hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#A5A0BD] mb-1">
                        If player message contains (comma-separated keywords)
                      </label>
                      <input
                        type="text"
                        value={rule.triggerKeywords}
                        onChange={(e) =>
                          updateRule(rule.id, { triggerKeywords: e.target.value })
                        }
                        placeholder="e.g. deposit, load, recharge, payment"
                        maxLength={300}
                        className="w-full rounded-lg bg-black/30 border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#A5A0BD] mb-1">
                        {rule.mode === 'instant'
                          ? 'Exact reply to send immediately'
                          : 'Guidance for how AI should reply'}
                      </label>
                      <textarea
                        value={rule.replyGuidance}
                        onChange={(e) =>
                          updateRule(rule.id, { replyGuidance: e.target.value })
                        }
                        rows={2}
                        maxLength={1000}
                        placeholder={
                          rule.mode === 'instant'
                            ? 'Write the exact message you want sent right away...'
                            : 'Tell the AI what key points to cover in the player language...'
                        }
                        className="w-full rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60 resize-y"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Test Simulator */}
        <div className="space-y-4">
          <div className="milon-glass rounded-2xl p-5 space-y-4 xl:sticky xl:top-24">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-white">Live Training Test</h3>
              <p className="text-xs text-[#A5A0BD]">
                Test a player message right now using your current draft rules (before or after saving).
              </p>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                  Simulated Reply #
                </label>
                <select
                  value={testReplySlot}
                  onChange={(e) => setTestReplySlot(Number(e.target.value))}
                  className="w-full rounded-xl bg-[#0D0B18] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none"
                >
                  {Array.from({ length: config.maxReplies }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      Reply {n} of {config.maxReplies}
                      {n === config.maxReplies ? ' (Final + Handoff)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                  Sample Player Message
                </label>
                <textarea
                  value={testInput}
                  onChange={(e) => setTestInput(e.target.value)}
                  rows={3}
                  maxLength={600}
                  placeholder="e.g. salam mujhy orion stars ki id chahiye"
                  className="w-full rounded-xl bg-[#0D0B18] border border-white/15 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-[#FFD24A]/60 resize-none"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleRunTest()}
                disabled={testing || !testInput.trim()}
                className="w-full milon-btn-gold inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {testing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{testing ? 'Testing...' : 'Test Reply'}</span>
              </button>
            </div>

            {testResult && (
              <div
                className={`rounded-xl border p-3.5 space-y-2 ${
                  testResult.ok
                    ? 'border-[#FFD24A]/35 bg-[#0D0B18]'
                    : 'border-red-400/40 bg-red-500/10'
                }`}
              >
                {testResult.ok ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#FFD24A] inline-flex items-center gap-1">
                        {testResult.mode === 'payment_method' ? (
                          <>
                            <CreditCard className="w-3 h-3" />
                            Payment Method
                          </>
                        ) : testResult.mode === 'freeplay' ? (
                          <>
                            <Gift className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-300">Free Play</span>
                          </>
                        ) : testResult.mode === 'deposit_account' ? (
                          <>
                            <Wallet className="w-3 h-3 text-[#FFD24A]" />
                            <span className="text-[#FFD24A]">Deposit Account</span>
                          </>
                        ) : testResult.mode === 'instant' ? (
                          <>
                            <Zap className="w-3 h-3" />
                            Instant Rule
                          </>
                        ) : (
                          <>
                            <Bot className="w-3 h-3" />
                            {testResult.model}
                          </>
                        )}
                      </span>
                      <span className="text-[#A5A0BD] font-mono">
                        {typeof testResult.latencyMs === 'number'
                          ? `${(testResult.latencyMs / 1000).toFixed(2)}s`
                          : ''}
                      </span>
                    </div>
                    {testResult.matchedRuleTitle && (
                      <p className="text-[11px] text-emerald-300">
                        Matched: {testResult.matchedRuleTitle}
                      </p>
                    )}
                    {testPreviewUrl && (
                      <img
                        src={testPreviewUrl}
                        alt={testResult.attachmentName || 'Payment image preview'}
                        referrerPolicy="no-referrer"
                        className="max-h-44 w-full rounded-lg object-cover border border-white/10"
                      />
                    )}
                    <p className="text-xs text-[#F4F2FA] whitespace-pre-wrap leading-relaxed break-words">
                      {renderFormattedText(testResult.reply || '', true)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-red-200">{testResult.error}</p>
                )}
              </div>
            )}

            {config.updatedAt && (
              <p className="text-[11px] text-[#7D7896] pt-1 border-t border-white/10">
                Last saved: {new Date(config.updatedAt).toLocaleString()}
                {config.updatedBy ? ` by ${config.updatedBy}` : ''}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
