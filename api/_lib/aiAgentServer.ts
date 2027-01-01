import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  dispatchAdminPaymentAlertPush,
  dispatchPlayerPushForServerMessage,
  getAdminServices,
  isAuthorizedChatAdmin,
} from './pushServer.js';

export const AI_AGENT_CONTEXT = 'MILON AI Assistant';
export const MAX_AI_REPLIES = 3;
const DEFAULT_FAST_MODEL = 'gemini-3.5-flash-lite';
const SMART_MODEL = 'gemini-helium';
const FRESH_MESSAGE_WINDOW_MS = 5 * 60 * 1000;
const PLAYER_ID_REGEX = /^milon_[a-zA-Z0-9]{18,48}$/;
const MESSAGE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const CONFIG_DOC_PATH = ['ai_agent_config', 'default'] as const;
const TRAINING_CACHE_TTL_MS = 30_000;
const HUB_CACHE_TTL_MS = 60_000;
const MAX_RULES = 30;
const DEFAULT_ADMIN_PAUSE_MINUTES = 5;
const ROUND_RESET_MS = 30 * 60 * 1000;
const DEFAULT_RULE_FALLBACK_DELAY_SECONDS = 6;
const MAX_FREEPLAY_GAMES = 25;
const MAX_FREEPLAY_ACCOUNTS_PER_GAME = 60;
const FREEPLAY_CHOICE_WINDOW_MS = 30 * 60 * 1000;
const FREEPLAY_CLAIMS_COLLECTION = 'ai_freeplay_claims';
const FREEPLAY_USED_HASHES_COLLECTION = 'ai_freeplay_used_accounts';
const DEPOSIT_CLAIMS_COLLECTION = 'ai_deposit_claims';
const DEPOSIT_USED_HASHES_COLLECTION = 'ai_deposit_used_accounts';
const FREEPLAY_MIN_DELIVERY_DELAY_MS = 4000;
const FREEPLAY_MAX_DELIVERY_DELAY_MS = 7500;
const FREEPLAY_DELIVERY_GUARD_MS = 15_000;

export type AiModelOption = typeof DEFAULT_FAST_MODEL | typeof SMART_MODEL;
export type AiRuleMode = 'instant' | 'ai';
export type AiReplyScope = 'all' | 'new_only';
export type AiPaymentMethodId = 'chime' | 'cashapp' | 'paypal' | 'venmo' | 'stripe' | 'btc';

export interface AiPaymentMethod {
  id: AiPaymentMethodId;
  label: string;
  enabled: boolean;
  tagOrAddress: string;
  email: string;
  paymentLink: string;
  message: string;
  imageAttachmentId: string;
  imageUrl: string;
  imageName: string;
  imageMime: string;
  imageSize: number;
}

export const DEFAULT_PAYMENT_SCREENSHOT_REMINDER =
  'After sending your payment, please make sure to send the payment screenshot here so our team can verify and load your account right away.';

const PAYMENT_METHOD_DEFINITIONS: Array<{
  id: AiPaymentMethodId;
  label: string;
  tagLabel: string;
  pattern: RegExp;
}> = [
  {
    id: 'chime',
    label: 'Chime',
    tagLabel: 'Chime Tag / Sign',
    pattern: /\b(chime|chimesign)\b/i,
  },
  {
    id: 'cashapp',
    label: 'Cash App',
    tagLabel: 'Cash Tag',
    pattern: /\b(cash\s*app|cashtag|cash\s*tag)\b/i,
  },
  {
    id: 'paypal',
    label: 'PayPal',
    tagLabel: 'PayPal Tag / Handle',
    pattern: /\b(pay\s*pal)\b/i,
  },
  {
    id: 'venmo',
    label: 'Venmo',
    tagLabel: 'Venmo Handle',
    pattern: /\bvenmo\b/i,
  },
  {
    id: 'stripe',
    label: 'Stripe',
    tagLabel: 'Stripe Info',
    pattern: /\b(stripe|credit\s*card|debit\s*card)\b/i,
  },
  {
    id: 'btc',
    label: 'BTC (Bitcoin)',
    tagLabel: 'BTC Wallet Address',
    pattern: /\b(btc|bitcoin)\b/i,
  },
];

export const DEFAULT_AI_PAYMENT_METHODS: AiPaymentMethod[] = PAYMENT_METHOD_DEFINITIONS.map((def) => ({
  id: def.id,
  label: def.label,
  enabled: false,
  tagOrAddress: '',
  email: '',
  paymentLink: '',
  message: DEFAULT_PAYMENT_SCREENSHOT_REMINDER,
  imageAttachmentId: '',
  imageUrl: '',
  imageName: '',
  imageMime: '',
  imageSize: 0,
}));

export interface AiTrainingRule {
  id: string;
  enabled: boolean;
  title: string;
  triggerKeywords: string;
  replyGuidance: string;
  mode: AiRuleMode;
}

export interface AiFreeplayAccount {
  id: string;
  message: string;
  username?: string;
  password?: string;
  note?: string;
  used: boolean;
  claimedByPlayerId: string;
  claimedAt: string;
}

export interface AiFreeplayGame {
  id: string;
  name: string;
  keywords: string;
  enabled: boolean;
  gameLink: string;
  welcomeMessage: string;
  accounts: AiFreeplayAccount[];
}

export const DEFAULT_FREEPLAY_INTRO_MESSAGE =
  'Free play is available on these games right now! Reply with the game name or number you want and I will send your free play account details immediately:';

export const DEFAULT_FREEPLAY_FOOTER_MESSAGE =
  'Good luck and have fun! Once you finish your free play, message us anytime if you would like to deposit and keep playing.';

export const DEFAULT_DEPOSIT_INTRO_MESSAGE =
  'Deposit accounts are ready on these games! Reply with the game name or number you want to deposit on and I will send your account details right away:';

export interface AiTrainingConfig {
  enabled: boolean;
  replyScope: AiReplyScope;
  adminPauseMinutes: number;
  englishOnly: boolean;
  ruleFallbackEnabled: boolean;
  ruleFallbackDelaySeconds: number;
  maxReplies: number;
  model: AiModelOption;
  customInstructions: string;
  handoffMessage: string;
  rules: AiTrainingRule[];
  paymentMethods: AiPaymentMethod[];
  freeplayEnabled: boolean;
  freeplayIntroMessage: string;
  freeplayGames: AiFreeplayGame[];
  depositEnabled: boolean;
  depositIntroMessage: string;
  depositGames: AiFreeplayGame[];
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_AI_TRAINING_CONFIG: AiTrainingConfig = {
  enabled: true,
  replyScope: 'all',
  adminPauseMinutes: DEFAULT_ADMIN_PAUSE_MINUTES,
  englishOnly: true,
  ruleFallbackEnabled: true,
  ruleFallbackDelaySeconds: DEFAULT_RULE_FALLBACK_DELAY_SECONDS,
  maxReplies: MAX_AI_REPLIES,
  model: DEFAULT_FAST_MODEL,
  customInstructions:
    'Always communicate strictly in clear, polite, natural English only. Never reply in Urdu, Roman Urdu, Hindi, or any other language. For account creation, deposits, bonuses, or cashouts, acknowledge clearly and let the player know our live Admin team will handle processing.',
  handoffMessage:
    'A live human Admin support agent will take over from here and reply to you shortly.',
  rules: [],
  paymentMethods: DEFAULT_AI_PAYMENT_METHODS.map((m) => ({ ...m })),
  freeplayEnabled: true,
  freeplayIntroMessage: DEFAULT_FREEPLAY_INTRO_MESSAGE,
  freeplayGames: [],
  depositEnabled: true,
  depositIntroMessage: DEFAULT_DEPOSIT_INTRO_MESSAGE,
  depositGames: [],
};

export interface AiReplyResult {
  ok: boolean;
  replied?: boolean;
  skipped?: boolean;
  reason?: string;
  replyNumber?: number;
  messageId?: string;
  replyMode?: 'instant' | 'ai' | 'payment_method' | 'freeplay' | 'deposit_account';
  matchedRuleTitle?: string;
  paymentMethodId?: AiPaymentMethodId;
  freeplayGameId?: string;
  depositGameId?: string;
  latencyMs?: number;
  code?: string;
  error?: string;
}

interface AiAgentStateDoc {
  playerId?: string;
  replyCount?: number;
  handledMessageIds?: string[];
  handedOff?: boolean;
  awaitingFreeplayGameChoice?: boolean;
  awaitingFreeplayGameIds?: string[];
  awaitingFreeplayAt?: Timestamp | Date;
  awaitingDepositGameChoice?: boolean;
  awaitingDepositGameIds?: string[];
  awaitingDepositAt?: Timestamp | Date;
  lastReplyAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

let cachedAiClient: GoogleGenAI | null = null;
let cachedAiKey: string | null = null;
let cachedTrainingConfig: { value: AiTrainingConfig; expiresAt: number } | null = null;
let cachedHubContext: { value: string; expiresAt: number } | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedAiKey = apiKey;
  }
  return cachedAiClient;
}

function messageTimestampToMs(raw: unknown): number | null {
  if (raw instanceof Timestamp) return raw.toMillis();
  if (raw && typeof (raw as { toMillis?: unknown }).toMillis === 'function') {
    const ms = (raw as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (raw instanceof Date) return raw.getTime();
  return null;
}

function sanitizeTrainingRule(raw: unknown, index: number): AiTrainingRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '';
  const triggerKeywords =
    typeof obj.triggerKeywords === 'string' ? obj.triggerKeywords.trim().slice(0, 300) : '';
  const replyGuidance =
    typeof obj.replyGuidance === 'string' ? obj.replyGuidance.trim().slice(0, 1000) : '';

  if (!triggerKeywords && !replyGuidance) return null;

  const rawId = typeof obj.id === 'string' ? obj.id.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
  const id = rawId.slice(0, 48) || `rule_${index + 1}_${crypto.randomBytes(3).toString('hex')}`;
  const mode: AiRuleMode = obj.mode === 'instant' ? 'instant' : 'ai';

  return {
    id,
    enabled: obj.enabled !== false,
    title: title || `Rule ${index + 1}`,
    triggerKeywords,
    replyGuidance,
    mode,
  };
}

function sanitizeSafeHttpUrl(raw: unknown, maxLen = 1000): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function sanitizePaymentMethods(raw: unknown): AiPaymentMethod[] {
  const list = Array.isArray(raw) ? raw : [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().toLowerCase() : '';
    if (id) byId.set(id, obj);
  }

  return PAYMENT_METHOD_DEFINITIONS.map((def) => {
    const src = byId.get(def.id) || {};
    const rawAttId = typeof src.imageAttachmentId === 'string' ? src.imageAttachmentId.trim() : '';
    const imageAttachmentId = /^att_[a-zA-Z0-9]{10,64}$/.test(rawAttId) ? rawAttId : '';
    const imageUrl = sanitizeSafeHttpUrl(src.imageUrl, 2000);
    const rawMime = typeof src.imageMime === 'string' ? src.imageMime.trim().toLowerCase() : '';
    const imageMime =
      rawMime.startsWith('image/') && rawMime.length <= 120
        ? rawMime
        : imageAttachmentId || imageUrl
          ? 'image/png'
          : '';
    const rawSize = Number(src.imageSize);
    const imageSize =
      Number.isFinite(rawSize) && rawSize >= 0 && rawSize <= 5_242_880
        ? Math.round(rawSize)
        : 0;
    const rawMsg =
      typeof src.message === 'string'
        ? src.message.trim().slice(0, 1200)
        : DEFAULT_PAYMENT_SCREENSHOT_REMINDER;

    return {
      id: def.id,
      label: def.label,
      enabled: src.enabled === true,
      tagOrAddress:
        typeof src.tagOrAddress === 'string' ? src.tagOrAddress.trim().slice(0, 180) : '',
      email: typeof src.email === 'string' ? src.email.trim().slice(0, 180) : '',
      paymentLink: sanitizeSafeHttpUrl(src.paymentLink, 1000),
      message: rawMsg || DEFAULT_PAYMENT_SCREENSHOT_REMINDER,
      imageAttachmentId,
      imageUrl,
      imageName:
        typeof src.imageName === 'string'
          ? src.imageName.trim().slice(0, 200)
          : imageAttachmentId || imageUrl
            ? `${def.id}-payment.png`
            : '',
      imageMime,
      imageSize,
    };
  });
}

function isPaymentMethodConfigured(method: AiPaymentMethod): boolean {
  return Boolean(
    method.enabled &&
      (method.tagOrAddress ||
        method.email ||
        method.paymentLink ||
        method.imageAttachmentId ||
        method.imageUrl),
  );
}

const CASHOUT_INTENT_REGEX = /\b(cash\s*out|cashout|withdraw|withdrawal|redeem|payout)\b/i;
const ALREADY_PAID_INTENT_REGEX =
  /\b(already\s+paid|already\s+sent|i\s+paid|i\s+sent|just\s+paid|just\s+sent|payment\s+sent|payment\s+done|sent\s+it|paid\s+via|sent\s+via|paid\s+on|sent\s+on)\b/i;

interface PaymentMethodReplyMatch {
  methodId: AiPaymentMethodId;
  configured: boolean;
  text: string;
  attachment?: {
    messageType: 'image';
    attachmentId: string;
    attachmentUrl: string;
    attachmentName: string;
    attachmentMime: string;
    attachmentSize: number;
  };
}

function matchPaymentMethodRequest(
  messageText: string,
  paymentMethods: AiPaymentMethod[],
): PaymentMethodReplyMatch | null {
  const trimmed = messageText.trim();
  if (!trimmed) return null;
  // Never reply with deposit info when the player is asking for a withdrawal or confirming payment already sent
  if (CASHOUT_INTENT_REGEX.test(trimmed)) return null;
  if (ALREADY_PAID_INTENT_REGEX.test(trimmed)) return null;

  const matchedDef = PAYMENT_METHOD_DEFINITIONS.find((def) => def.pattern.test(trimmed));
  if (!matchedDef) return null;

  const method = paymentMethods.find((m) => m.id === matchedDef.id);
  if (!method || !isPaymentMethodConfigured(method)) {
    const enabledNames = paymentMethods
      .filter((m) => isPaymentMethodConfigured(m))
      .map((m) => m.label);
    const fallbackText =
      enabledNames.length > 0
        ? `${matchedDef.label} details are not available for instant send right now. You can deposit instantly using: ${enabledNames.join(', ')} — just tell me which one you prefer, or our live Admin team will send ${matchedDef.label} shortly.`
        : `Our live Admin team will send you the ${matchedDef.label} deposit details shortly. After sending your payment, please make sure to send the payment screenshot here!`;
    return {
      methodId: matchedDef.id,
      configured: false,
      text: fallbackText,
    };
  }

  const lines: string[] = [`${method.label} Deposit Details:`];
  if (method.tagOrAddress) {
    lines.push(`${matchedDef.tagLabel}: ${method.tagOrAddress}`);
  }
  if (method.email) {
    lines.push(`Email: ${method.email}`);
  }
  if (method.paymentLink) {
    lines.push(`Payment Link: ${method.paymentLink}`);
  }
  lines.push('');
  lines.push(method.message.trim() || DEFAULT_PAYMENT_SCREENSHOT_REMINDER);

  const hasImage = Boolean(method.imageAttachmentId || method.imageUrl);
  return {
    methodId: method.id,
    configured: true,
    text: lines.join('\n').slice(0, 2000),
    attachment: hasImage
      ? {
          messageType: 'image',
          attachmentId: method.imageAttachmentId,
          attachmentUrl: method.imageUrl,
          attachmentName: method.imageName || `${method.id}-payment.png`,
          attachmentMime: method.imageMime || 'image/png',
          attachmentSize: method.imageSize || 0,
        }
      : undefined,
  };
}

function slugifyGameId(name: string, index: number): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || `fp_game_${index + 1}`;
}

function buildMessageFromLegacyAccount(
  gameName: string,
  username: string,
  password: string,
  note: string,
  gameLink: string,
  welcomeMessage: string,
): string {
  const lines: string[] = [
    `Your ${gameName} Free Play Account is Ready!`,
    '',
    'Here are your login details:',
    '',
    `Game: ${gameName}`,
    `Username: ${username}`,
    `Password: ${password}`,
  ];
  if (note.trim()) lines.push(`Note: ${note.trim()}`);
  if (gameLink.trim()) lines.push(`Game Link: ${gameLink.trim()}`);
  lines.push('');
  lines.push(welcomeMessage.trim() || DEFAULT_FREEPLAY_FOOTER_MESSAGE);
  return lines.join('\n').slice(0, 2000);
}

function sanitizeFreeplayAccount(
  raw: unknown,
  index: number,
  gameName: string,
  gameLink: string,
  welcomeMessage: string,
): AiFreeplayAccount | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawMessage = typeof obj.message === 'string' ? obj.message.trim().slice(0, 2000) : '';
  const username = typeof obj.username === 'string' ? obj.username.trim().slice(0, 120) : '';
  const password = typeof obj.password === 'string' ? obj.password.trim().slice(0, 120) : '';
  const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 200) : '';

  const message =
    rawMessage ||
    (username && password
      ? buildMessageFromLegacyAccount(gameName, username, password, note, gameLink, welcomeMessage)
      : '');
  if (!message) return null;

  const rawId = typeof obj.id === 'string' ? obj.id.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
  const id = rawId.slice(0, 48) || `fp_acc_${index + 1}_${crypto.randomBytes(3).toString('hex')}`;
  const used = obj.used === true;
  const claimedByPlayerId =
    used && typeof obj.claimedByPlayerId === 'string'
      ? obj.claimedByPlayerId.trim().slice(0, 64)
      : '';
  const claimedAt =
    used && typeof obj.claimedAt === 'string' ? obj.claimedAt.trim().slice(0, 64) : '';
  return {
    id,
    message,
    username,
    password,
    note,
    used,
    claimedByPlayerId,
    claimedAt,
  };
}

function sanitizeFreeplayGames(raw: unknown): AiFreeplayGame[] {
  if (!Array.isArray(raw)) return [];
  const games: AiFreeplayGame[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length && games.length < MAX_FREEPLAY_GAMES; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
    if (!name) continue;
    const rawId =
      typeof obj.id === 'string'
        ? obj.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48)
        : '';
    let id = rawId || slugifyGameId(name, i);
    while (seenIds.has(id)) {
      id = `${id.slice(0, 42)}_${crypto.randomBytes(2).toString('hex')}`;
    }
    seenIds.add(id);

    const rawKeywords =
      typeof obj.keywords === 'string' ? obj.keywords.trim().slice(0, 240) : '';
    const keywords = rawKeywords || name.toLowerCase();

    const gameLink = sanitizeSafeHttpUrl(obj.gameLink, 1000);
    const welcomeMessage =
      typeof obj.welcomeMessage === 'string'
        ? obj.welcomeMessage.trim().slice(0, 600)
        : DEFAULT_FREEPLAY_FOOTER_MESSAGE;

    const rawAccounts = Array.isArray(obj.accounts) ? obj.accounts : [];
    const accounts: AiFreeplayAccount[] = [];
    const seenAccIds = new Set<string>();
    for (let j = 0; j < rawAccounts.length && accounts.length < MAX_FREEPLAY_ACCOUNTS_PER_GAME; j += 1) {
      const clean = sanitizeFreeplayAccount(rawAccounts[j], j, name, gameLink, welcomeMessage);
      if (!clean) continue;
      if (seenAccIds.has(clean.id)) {
        clean.id = `fp_acc_${crypto.randomBytes(4).toString('hex')}`;
      }
      seenAccIds.add(clean.id);
      accounts.push(clean);
    }

    games.push({
      id,
      name,
      keywords,
      enabled: obj.enabled !== false,
      gameLink,
      welcomeMessage,
      accounts,
    });
  }

  return games;
}

const FREEPLAY_INTENT_REGEX =
  /\b(free\s*play|freeplay|fp|f\s*p|free\s+bonus|free\s+credit|free\s+account|free\s+id|free\s+trial|try\s+for\s+free|demo\s+account|free\s+coins?|free\s+game)\b/i;

const FREEPLAY_CONFIRM_REGEX =
  /^(?:yes|yes\s+please|yes\s+pls|yes\s+plz|yes\s+send|yeah|yep|yup|ya|sure|ok|okay|ok\s+send|plz|please|send|send\s+it|send\s+me|send\s+account|send\s+my\s+account|account|account\s+please|fp\s+account|free\s*play\s+account|give\s+me|i\s+want\s+it|i\s+want\s+one|start|let'?s\s+go|go\s+ahead|haan|han|g|ji|where\s+is\s+(?:my\s+)?account|my\s+account)\b[!.?\s]*$/i;

const FREEPLAY_CONTEXT_CUE_REGEX =
  /\b(free\s*play|freeplay|fp|free\s+account|sets?\s+it\s+up|get\s+your\s+.+\s+started)\b/i;

function hashFreeplayAccountMessage(message: string): string {
  const normalized = message.trim().replace(/\s+/g, ' ').toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function buildFreeplayHoldingMessage(gameName: string): string {
  return `Awesome! 🎮 To get your ${gameName} Free Play started, please give us just a moment while our team sets it up for you. 😊❤️`;
}

function getAvailableFreeplayGames(games: AiFreeplayGame[]): AiFreeplayGame[] {
  return games.filter((g) => g.enabled && g.accounts.some((a) => !a.used && Boolean(a.message?.trim())));
}

function getGameMatchTokens(game: AiFreeplayGame): string[] {
  const tokens = new Set<string>();
  const add = (val: string) => {
    const norm = normalizeMatchText(val);
    if (norm) tokens.add(norm);
    const compact = norm.replace(/\s+/g, '');
    if (compact.length >= 3) tokens.add(compact);
  };
  add(game.name);
  for (const kw of game.keywords.split(/[,;\n]+/)) {
    add(kw);
  }
  // Helpful short aliases so "yolo" matches "YOLO 777", "milkyway" matches "MilkyWay 777", "orion star" matches "Orion Stars"
  const stripped777 = normalizeMatchText(game.name).replace(/\s*777$/i, '').trim();
  if (stripped777 && stripped777.length >= 3) add(stripped777);
  const normName = normalizeMatchText(game.name);
  if (normName.endsWith('s') && normName.length > 4) {
    add(normName.slice(0, -1));
  }
  return [...tokens];
}

function findAllMatchingFreeplayGames(
  text: string,
  games: AiFreeplayGame[],
): AiFreeplayGame[] {
  const normalized = normalizeMatchText(text);
  if (!normalized) return [];
  const padded = ` ${normalized} `;
  const compact = normalized.replace(/\s+/g, '');
  const matched: AiFreeplayGame[] = [];

  for (const game of games) {
    const tokens = getGameMatchTokens(game);
    const isHit = tokens.some((token) =>
      token.length <= 3
        ? padded.includes(` ${token} `)
        : normalized.includes(token) || compact.includes(token),
    );
    if (isHit) matched.push(game);
  }
  return matched;
}

function matchFreeplayGameFromText(
  messageText: string,
  games: AiFreeplayGame[],
  offeredGameIds?: string[],
): AiFreeplayGame | null {
  const normalizedMsg = normalizeMatchText(messageText);
  if (!normalizedMsg) return null;

  // Support replying with a list number like "1", "2", "#2" when games were just offered
  if (offeredGameIds && offeredGameIds.length > 0) {
    const numMatch = normalizedMsg.match(/^(?:option\s+|number\s+)?(\d{1,2})$/);
    if (numMatch) {
      const idx = Number(numMatch[1]) - 1;
      if (idx >= 0 && idx < offeredGameIds.length) {
        const picked = games.find((g) => g.id === offeredGameIds[idx]);
        if (picked) return picked;
      }
    }
  }

  const paddedMsg = ` ${normalizedMsg} `;
  const compactMsg = normalizedMsg.replace(/\s+/g, '');

  // Prefer longest matching token first so "ultra panda" beats "panda"
  let bestMatch: { game: AiFreeplayGame; score: number } | null = null;
  for (const game of games) {
    const tokens = getGameMatchTokens(game);
    for (const token of tokens) {
      let matched = false;
      if (token.length <= 3) {
        matched = paddedMsg.includes(` ${token} `);
      } else {
        matched = normalizedMsg.includes(token) || compactMsg.includes(token);
      }
      if (matched && (!bestMatch || token.length > bestMatch.score)) {
        bestMatch = { game, score: token.length };
      }
    }
  }
  return bestMatch?.game || null;
}

function detectPendingFreeplayGameFromHistory(
  historyDocs: FirebaseFirestore.QueryDocumentSnapshot[],
  enabledGames: AiFreeplayGame[],
  latestPlayerMsgId?: string,
  platformContext?: string,
): { hasCue: boolean; game: AiFreeplayGame | null } {
  let hasCue = false;
  let inspectedAdmin = 0;

  for (const doc of historyDocs) {
    if (doc.id === latestPlayerMsgId) continue;
    const d = doc.data();
    const text = typeof d.text === 'string' ? d.text.trim() : '';
    if (!text) continue;

    if (d.sender === 'admin') {
      inspectedAdmin += 1;
      if (FREEPLAY_CONTEXT_CUE_REGEX.test(text)) {
        hasCue = true;
        // Prefer the final sentence/question (e.g. "Would you like to start your Free Play session on Ultra Panda now?")
        const sentences = text
          .split(/(?<=[.!?])\s+|\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        for (let i = sentences.length - 1; i >= 0; i -= 1) {
          const hits = findAllMatchingFreeplayGames(sentences[i], enabledGames);
          if (hits.length === 1) {
            return { hasCue: true, game: hits[0] };
          }
        }
        const allHits = findAllMatchingFreeplayGames(text, enabledGames);
        if (allHits.length === 1) {
          return { hasCue: true, game: allHits[0] };
        }
      }
      if (inspectedAdmin >= 3) break;
    } else if (d.sender === 'player' && FREEPLAY_INTENT_REGEX.test(text)) {
      hasCue = true;
      const hit = matchFreeplayGameFromText(text, enabledGames);
      if (hit) return { hasCue: true, game: hit };
    }
  }

  if (hasCue && platformContext) {
    const ctxHit = matchFreeplayGameFromText(platformContext, enabledGames);
    if (ctxHit) return { hasCue: true, game: ctxHit };
  }

  return { hasCue, game: null };
}

function formatFreeplayGamesListMessage(
  availableGames: AiFreeplayGame[],
  introMessage: string,
): string {
  if (availableGames.length === 0) {
    return 'Free play accounts are temporarily out of stock right now. Please message our live Admin team and they will help you shortly!';
  }
  const intro = introMessage.trim() || DEFAULT_FREEPLAY_INTRO_MESSAGE;
  const lines = availableGames.map((g, idx) => `${idx + 1}. ${g.name}`);
  return `${intro}\n\n${lines.join('\n')}`.slice(0, 1800);
}

function formatFreeplayAccountMessage(
  gameName: string,
  account: { message?: string; username?: string; password?: string; note?: string },
  gameLink: string,
  welcomeMessage: string,
  alreadyClaimed = false,
): string {
  const exactMessage =
    account.message?.trim() ||
    (account.username && account.password
      ? buildMessageFromLegacyAccount(
          gameName,
          account.username,
          account.password,
          account.note || '',
          gameLink,
          welcomeMessage,
        )
      : '');
  if (!alreadyClaimed) {
    return exactMessage.slice(0, 2000);
  }
  return `You have already claimed your free play account! Here are your ${gameName} details again:\n\n${exactMessage}\n\nEach player can claim one free play account. Ready to deposit for more play? Just let us know your preferred payment method!`.slice(
    0,
    2000,
  );
}

type FreeplayIntentResult =
  | { kind: 'none' }
  | { kind: 'list' }
  | { kind: 'game'; game: AiFreeplayGame; explicitlyRequested: boolean };

function detectFreeplayIntent(
  messageText: string,
  config: AiTrainingConfig,
  awaitingChoice: boolean,
  offeredGameIds?: string[],
  historyFallback?: { hasCue: boolean; game: AiFreeplayGame | null },
): FreeplayIntentResult {
  if (!config.freeplayEnabled || config.freeplayGames.length === 0) {
    return { kind: 'none' };
  }
  const trimmed = messageText.trim();
  if (!trimmed) return { kind: 'none' };
  if (CASHOUT_INTENT_REGEX.test(trimmed) || ALREADY_PAID_INTENT_REGEX.test(trimmed)) {
    return { kind: 'none' };
  }

  const enabledGames = config.freeplayGames.filter((g) => g.enabled);
  if (enabledGames.length === 0) return { kind: 'none' };

  const asksFreeplay = FREEPLAY_INTENT_REGEX.test(trimmed);
  const isConfirmation = FREEPLAY_CONFIRM_REGEX.test(trimmed);
  const matchedGame = matchFreeplayGameFromText(
    trimmed,
    enabledGames,
    awaitingChoice ? offeredGameIds : undefined,
  );

  if (asksFreeplay && matchedGame) {
    return { kind: 'game', game: matchedGame, explicitlyRequested: true };
  }
  if ((awaitingChoice || historyFallback?.hasCue) && matchedGame) {
    return { kind: 'game', game: matchedGame, explicitlyRequested: false };
  }
  if (isConfirmation) {
    if (historyFallback?.game) {
      return { kind: 'game', game: historyFallback.game, explicitlyRequested: false };
    }
    if (awaitingChoice && offeredGameIds && offeredGameIds.length === 1) {
      const onlyOffered = enabledGames.find((g) => g.id === offeredGameIds[0]);
      if (onlyOffered) {
        return { kind: 'game', game: onlyOffered, explicitlyRequested: false };
      }
    }
    if (awaitingChoice || historyFallback?.hasCue) {
      return { kind: 'list' };
    }
  }
  if (asksFreeplay) {
    return { kind: 'list' };
  }
  return { kind: 'none' };
}

const DEPOSIT_ACCOUNT_INTENT_REGEX =
  /\b(deposit|deposite|load|recharge|top\s*up|add\s+money|add\s+funds|new\s+account|new\s+id|game\s+account|game\s+id|create\s+account|create\s+id|make\s+account|sign\s*up|register|id\s+banwani|account\s+chahiye|deposit\s+karna)\b/i;

const DEPOSIT_GENERAL_QUESTION_REGEX =
  /\b(how\s+to\s+deposit|how\s+do\s+i\s+deposit|how\s+to\s+pay|what\s+payment|which\s+payment|payment\s+methods?|deposit\s+methods?|how\s+does\s+deposit)\b/i;

const DEPOSIT_CONTEXT_CUE_REGEX =
  /\b(deposit\s+account|ready\s+for\s+deposit|to\s+deposit\s+on|deposit\s+accounts?\s+are\s+ready)\b/i;

function buildDepositHoldingMessage(gameName: string): string {
  return `Awesome! 🎮 To get your ${gameName} account ready for deposit, please give us just a moment while our team sets it up for you. 😊❤️`;
}

function formatDepositGamesListMessage(
  availableGames: AiFreeplayGame[],
  introMessage: string,
): string {
  if (availableGames.length === 0) {
    return 'Deposit accounts are temporarily out of stock right now. Please message our live Admin team and they will set up your account shortly!';
  }
  const intro = introMessage.trim() || DEFAULT_DEPOSIT_INTRO_MESSAGE;
  const lines = availableGames.map((g, idx) => `${idx + 1}. ${g.name}`);
  return `${intro}\n\n${lines.join('\n')}`.slice(0, 1800);
}

function detectPendingDepositGameFromHistory(
  historyDocs: FirebaseFirestore.QueryDocumentSnapshot[],
  enabledGames: AiFreeplayGame[],
  latestPlayerMsgId?: string,
  platformContext?: string,
): { hasCue: boolean; game: AiFreeplayGame | null } {
  let hasCue = false;
  let inspectedAdmin = 0;

  for (const doc of historyDocs) {
    if (doc.id === latestPlayerMsgId) continue;
    const d = doc.data();
    const text = typeof d.text === 'string' ? d.text.trim() : '';
    if (!text) continue;

    if (d.sender === 'admin') {
      inspectedAdmin += 1;
      if (DEPOSIT_CONTEXT_CUE_REGEX.test(text)) {
        hasCue = true;
        const sentences = text
          .split(/(?<=[.!?])\s+|\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        for (let i = sentences.length - 1; i >= 0; i -= 1) {
          const hits = findAllMatchingFreeplayGames(sentences[i], enabledGames);
          if (hits.length === 1) return { hasCue: true, game: hits[0] };
        }
        const allHits = findAllMatchingFreeplayGames(text, enabledGames);
        if (allHits.length === 1) return { hasCue: true, game: allHits[0] };
      }
      if (inspectedAdmin >= 3) break;
    } else if (d.sender === 'player' && DEPOSIT_ACCOUNT_INTENT_REGEX.test(text)) {
      hasCue = true;
      const hit = matchFreeplayGameFromText(text, enabledGames);
      if (hit) return { hasCue: true, game: hit };
    }
  }

  if (hasCue && platformContext) {
    const ctxHit = matchFreeplayGameFromText(platformContext, enabledGames);
    if (ctxHit) return { hasCue: true, game: ctxHit };
  }
  return { hasCue, game: null };
}

function detectDepositAccountIntent(
  messageText: string,
  config: AiTrainingConfig,
  awaitingChoice: boolean,
  offeredGameIds?: string[],
  historyFallback?: { hasCue: boolean; game: AiFreeplayGame | null },
): FreeplayIntentResult {
  if (!config.depositEnabled || config.depositGames.length === 0) {
    return { kind: 'none' };
  }
  const trimmed = messageText.trim();
  if (!trimmed) return { kind: 'none' };
  if (
    CASHOUT_INTENT_REGEX.test(trimmed) ||
    ALREADY_PAID_INTENT_REGEX.test(trimmed) ||
    FREEPLAY_INTENT_REGEX.test(trimmed) ||
    DEPOSIT_GENERAL_QUESTION_REGEX.test(trimmed)
  ) {
    return { kind: 'none' };
  }

  const enabledGames = config.depositGames.filter((g) => g.enabled);
  if (enabledGames.length === 0) return { kind: 'none' };

  const asksDeposit = DEPOSIT_ACCOUNT_INTENT_REGEX.test(trimmed);
  const isConfirmation = FREEPLAY_CONFIRM_REGEX.test(trimmed);
  const matchedGame = matchFreeplayGameFromText(
    trimmed,
    enabledGames,
    awaitingChoice ? offeredGameIds : undefined,
  );

  if (asksDeposit && matchedGame) {
    return { kind: 'game', game: matchedGame, explicitlyRequested: true };
  }
  if ((awaitingChoice || historyFallback?.hasCue) && matchedGame) {
    return { kind: 'game', game: matchedGame, explicitlyRequested: false };
  }
  if (isConfirmation) {
    if (historyFallback?.game) {
      return { kind: 'game', game: historyFallback.game, explicitlyRequested: false };
    }
    if (awaitingChoice && offeredGameIds && offeredGameIds.length === 1) {
      const onlyOffered = enabledGames.find((g) => g.id === offeredGameIds[0]);
      if (onlyOffered) {
        return { kind: 'game', game: onlyOffered, explicitlyRequested: false };
      }
    }
    if (awaitingChoice || historyFallback?.hasCue) {
      return { kind: 'list' };
    }
  }
  if (asksDeposit) {
    return { kind: 'list' };
  }
  return { kind: 'none' };
}

export function sanitizeTrainingConfig(raw: unknown): AiTrainingConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawMax = Number(obj.maxReplies);
  const maxReplies = Number.isFinite(rawMax)
    ? Math.min(5, Math.max(1, Math.round(rawMax)))
    : MAX_AI_REPLIES;

  const model: AiModelOption =
    obj.model === SMART_MODEL ? SMART_MODEL : DEFAULT_FAST_MODEL;

  const customInstructions =
    typeof obj.customInstructions === 'string'
      ? obj.customInstructions.trim().slice(0, 3000)
      : DEFAULT_AI_TRAINING_CONFIG.customInstructions;

  const handoffMessage =
    typeof obj.handoffMessage === 'string'
      ? obj.handoffMessage.trim().slice(0, 400)
      : DEFAULT_AI_TRAINING_CONFIG.handoffMessage;

  const rawRules = Array.isArray(obj.rules) ? obj.rules : [];
  const rules: AiTrainingRule[] = [];
  for (let i = 0; i < rawRules.length && rules.length < MAX_RULES; i += 1) {
    const clean = sanitizeTrainingRule(rawRules[i], i);
    if (clean) rules.push(clean);
  }

  const paymentMethods = sanitizePaymentMethods(obj.paymentMethods);
  const freeplayEnabled = obj.freeplayEnabled !== false;
  const freeplayIntroMessage =
    typeof obj.freeplayIntroMessage === 'string' && obj.freeplayIntroMessage.trim()
      ? obj.freeplayIntroMessage.trim().slice(0, 600)
      : DEFAULT_FREEPLAY_INTRO_MESSAGE;
  const freeplayGames = sanitizeFreeplayGames(obj.freeplayGames);
  const depositEnabled = obj.depositEnabled !== false;
  const depositIntroMessage =
    typeof obj.depositIntroMessage === 'string' && obj.depositIntroMessage.trim()
      ? obj.depositIntroMessage.trim().slice(0, 600)
      : DEFAULT_DEPOSIT_INTRO_MESSAGE;
  const depositGames = sanitizeFreeplayGames(obj.depositGames);

  const replyScope: AiReplyScope = obj.replyScope === 'new_only' ? 'new_only' : 'all';
  const rawPause = Number(obj.adminPauseMinutes);
  const adminPauseMinutes = Number.isFinite(rawPause)
    ? Math.min(120, Math.max(0, Math.round(rawPause)))
    : DEFAULT_ADMIN_PAUSE_MINUTES;
  const englishOnly = obj.englishOnly !== false;
  const ruleFallbackEnabled = obj.ruleFallbackEnabled !== false;
  const rawFallbackDelay = Number(obj.ruleFallbackDelaySeconds);
  const ruleFallbackDelaySeconds = Number.isFinite(rawFallbackDelay)
    ? Math.min(30, Math.max(3, Math.round(rawFallbackDelay)))
    : DEFAULT_RULE_FALLBACK_DELAY_SECONDS;

  return {
    enabled: obj.enabled !== false,
    replyScope,
    adminPauseMinutes,
    englishOnly,
    ruleFallbackEnabled,
    ruleFallbackDelaySeconds,
    maxReplies,
    model,
    customInstructions,
    handoffMessage,
    rules,
    paymentMethods,
    freeplayEnabled,
    freeplayIntroMessage,
    freeplayGames,
    depositEnabled,
    depositIntroMessage,
    depositGames,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : undefined,
  };
}

async function loadAiTrainingConfig(db: Firestore): Promise<AiTrainingConfig> {
  const now = Date.now();
  if (cachedTrainingConfig && cachedTrainingConfig.expiresAt > now) {
    return cachedTrainingConfig.value;
  }

  try {
    const snap = await db.collection(CONFIG_DOC_PATH[0]).doc(CONFIG_DOC_PATH[1]).get();
    if (!snap.exists) {
      cachedTrainingConfig = {
        value: DEFAULT_AI_TRAINING_CONFIG,
        expiresAt: now + TRAINING_CACHE_TTL_MS,
      };
      return DEFAULT_AI_TRAINING_CONFIG;
    }

    const data = snap.data() || {};
    const updatedAtIso =
      data.updatedAt instanceof Timestamp
        ? data.updatedAt.toDate().toISOString()
        : typeof data.updatedAt === 'string'
          ? data.updatedAt
          : undefined;

    const clean = sanitizeTrainingConfig({
      ...data,
      updatedAt: updatedAtIso,
    });
    cachedTrainingConfig = {
      value: clean,
      expiresAt: now + TRAINING_CACHE_TTL_MS,
    };
    return clean;
  } catch {
    return DEFAULT_AI_TRAINING_CONFIG;
  }
}

function normalizeMatchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchKeywordRule(
  messageText: string,
  rules: AiTrainingRule[],
  modeFilter?: AiRuleMode,
): AiTrainingRule | null {
  const normalizedMsg = normalizeMatchText(messageText);
  if (!normalizedMsg) return null;
  const paddedMsg = ` ${normalizedMsg} `;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (modeFilter && rule.mode !== modeFilter) continue;
    if (!rule.replyGuidance.trim()) continue;

    const keywords = rule.triggerKeywords
      .split(/[,;\n]+/)
      .map((k) => normalizeMatchText(k))
      .filter(Boolean);

    for (const kw of keywords) {
      // Exact phrase boundary match for short words (<=3 chars like "hi", "id") to avoid false hits
      if (kw.length <= 3) {
        if (paddedMsg.includes(` ${kw} `)) return rule;
      } else if (normalizedMsg.includes(kw)) {
        return rule;
      }
    }
  }
  return null;
}

async function markHandedOff(db: Firestore, playerId: string): Promise<void> {
  await db
    .collection('ai_agent_state')
    .doc(playerId)
    .set(
      {
        playerId,
        handedOff: true,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    )
    .catch(() => {});
}

async function rollbackClaimedSlot(
  db: Firestore,
  playerId: string,
  messageId: string,
  decrementCount = true,
): Promise<void> {
  const stateRef = db.collection('ai_agent_state').doc(playerId);
  await db
    .runTransaction(async (tx) => {
      const snap = await tx.get(stateRef);
      if (!snap.exists) return;
      const data = (snap.data() || {}) as AiAgentStateDoc;
      const handled = Array.isArray(data.handledMessageIds) ? data.handledMessageIds : [];
      if (!handled.includes(messageId)) return;
      const nextHandled = handled.filter((id) => id !== messageId);
      const currentCount = typeof data.replyCount === 'number' ? data.replyCount : 0;
      const patch: Record<string, unknown> = {
        playerId,
        handledMessageIds: nextHandled,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (decrementCount) {
        patch.replyCount = Math.max(0, currentCount - 1);
      }
      tx.set(stateRef, patch, { merge: true });
    })
    .catch(() => {});
}

async function loadHubGroundingContext(db: Firestore): Promise<string> {
  const now = Date.now();
  if (cachedHubContext && cachedHubContext.expiresAt > now) {
    return cachedHubContext.value;
  }

  const [platformsSnap, configSnap] = await Promise.all([
    db.collection('platforms').limit(40).get().catch(() => null),
    db.collection('app_settings').doc('public_config').get().catch(() => null),
  ]);

  const lines: string[] = [];

  if (platformsSnap && !platformsSnap.empty) {
    const activePlatforms: string[] = [];
    for (const doc of platformsSnap.docs) {
      const d = doc.data();
      if (d.enabled === false || d.hidden === true || d.active === false) continue;
      const name = typeof d.name === 'string' ? d.name.trim() : '';
      if (name) activePlatforms.push(name);
    }
    if (activePlatforms.length > 0) {
      lines.push(`Available gaming platforms: ${activePlatforms.slice(0, 25).join(', ')}.`);
    }
  }

  if (configSnap?.exists) {
    const cfg = configSnap.data() || {};
    const details: string[] = [];
    if (typeof cfg.installBonusPercent === 'number') {
      details.push(`App install bonus: ${cfg.installBonusPercent}%`);
    }
    if (typeof cfg.standardCashoutMinutes === 'number') {
      details.push(`Standard cashout window: ~${cfg.standardCashoutMinutes} minutes`);
    }
    if (typeof cfg.bonusCashoutMinutes === 'number') {
      details.push(`Bonus cashout window: ~${cfg.bonusCashoutMinutes} minutes`);
    }
    if (details.length > 0) {
      lines.push(`Hub info: ${details.join('; ')}.`);
    }
  }

  const value = lines.join('\n');
  cachedHubContext = { value, expiresAt: now + HUB_CACHE_TTL_MS };
  return value;
}

const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const MAX_AI_IMAGE_BYTES = 4 * 1024 * 1024;

interface AiImageAttachment {
  mimeType: string;
  data: string;
}

function isImageMessageData(msgData: Record<string, unknown>): boolean {
  const msgType = typeof msgData.messageType === 'string' ? msgData.messageType.toLowerCase() : '';
  const mime = typeof msgData.attachmentMime === 'string' ? msgData.attachmentMime.toLowerCase() : '';
  if (msgType === 'image') return true;
  return mime.startsWith('image/');
}

function normalizeImageMime(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (SUPPORTED_IMAGE_MIME_TYPES.has(lower)) return lower;
  return 'image/jpeg';
}

async function loadImageAttachmentForAi(
  db: Firestore,
  msgData: Record<string, unknown>,
): Promise<AiImageAttachment | null> {
  const attachmentUrl =
    typeof msgData.attachmentUrl === 'string' ? msgData.attachmentUrl.trim() : '';
  const attachmentId =
    typeof msgData.attachmentId === 'string' ? msgData.attachmentId.trim() : '';
  const declaredMime =
    typeof msgData.attachmentMime === 'string' ? msgData.attachmentMime.trim() : '';

  // 1. Firebase Storage / HTTPS URL
  if (attachmentUrl && /^https:\/\//i.test(attachmentUrl)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(attachmentUrl, { signal: controller.signal });
      if (!res.ok) return null;
      const contentLength = Number(res.headers.get('content-length') || 0);
      if (contentLength > MAX_AI_IMAGE_BYTES) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0 || buf.length > MAX_AI_IMAGE_BYTES) return null;
      const mimeType = normalizeImageMime(
        res.headers.get('content-type')?.split(';')[0] || declaredMime || 'image/jpeg',
      );
      return {
        mimeType,
        data: buf.toString('base64'),
      };
    } catch {
      // Fall through to Firestore chunks fallback if attachmentId is present
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. Bounded Firestore chunked attachment (chat_attachments/{attachmentId}/chunks)
  if (attachmentId && /^att_[a-zA-Z0-9]{10,64}$/.test(attachmentId)) {
    try {
      const headerRef = db.collection('chat_attachments').doc(attachmentId);
      const [headerSnap, chunksSnap] = await Promise.all([
        headerRef.get(),
        headerRef.collection('chunks').orderBy('index', 'asc').get(),
      ]);
      if (!headerSnap.exists || chunksSnap.empty) return null;
      const header = headerSnap.data() || {};
      const base64 = chunksSnap.docs.map((d) => String(d.data().data || '')).join('');
      if (!base64) return null;
      const estimatedBytes = Math.floor((base64.length * 3) / 4);
      if (estimatedBytes > MAX_AI_IMAGE_BYTES) return null;
      const mimeType = normalizeImageMime(
        typeof header.mimeType === 'string' && header.mimeType
          ? header.mimeType
          : declaredMime || 'image/jpeg',
      );
      return {
        mimeType,
        data: base64,
      };
    } catch {
      return null;
    }
  }

  return null;
}

function buildConversationTranscript(
  docs: FirebaseFirestore.QueryDocumentSnapshot[],
): string {
  const chronological = [...docs].reverse();
  const lines: string[] = [];

  for (const doc of chronological) {
    const d = doc.data();
    const sender = d.sender === 'admin' ? 'Support' : 'Player';
    const text = typeof d.text === 'string' ? d.text.trim() : '';
    const msgType = typeof d.messageType === 'string' ? d.messageType : 'text';
    const platformCtx = typeof d.platformContext === 'string' ? d.platformContext.trim() : '';

    let content = text;
    if (!content) {
      if (msgType === 'image') content = '[Player sent an image attachment]';
      else if (msgType === 'file') content = '[Player sent a file attachment]';
      else continue;
    }

    const prefix =
      sender === 'Player' && platformCtx && platformCtx !== AI_AGENT_CONTEXT
        ? `Player (about ${platformCtx})`
        : sender;

    lines.push(`${prefix}: ${content.slice(0, 600)}`);
  }

  return lines.join('\n');
}

type ImageInspectionState = 'none' | 'attached' | 'unavailable';

function buildSystemInstruction(
  config: AiTrainingConfig,
  replyNumber: number,
  groundingContext: string,
  priorityAiRule: AiTrainingRule | null,
  isRuleFallback = false,
  imageState: ImageInspectionState = 'none',
): string {
  const maxReplies = config.maxReplies;
  const isFinalReply = !isRuleFallback && replyNumber >= maxReplies;

  const languageRule = config.englishOnly
    ? 'LANGUAGE RULE (STRICT): ALWAYS reply in clear, natural ENGLISH ONLY. NEVER reply in Urdu, Roman Urdu, Hindi, or any other language — even if the player writes in another language or any training note uses another language. Always translate your reply into English.'
    : 'Reply in the same language and style the player used (English, Roman Urdu, Urdu, etc.).';

  const parts = [
    'You are the friendly MILON Gaming Hub Live Chat AI Support Assistant.',
    languageRule,
    'Keep every reply short, clear, and helpful — maximum 2 concise sentences.',
    'Never ask for passwords, card numbers, OTPs, CVVs, or private account credentials.',
    'Never claim a deposit, bonus, account creation, or cashout is already approved or credited — live human Admin handles processing.',
  ];

  if (imageState === 'attached') {
    parts.push(
      [
        'IMAGE VERIFICATION RULE (CRITICAL — OVERRIDES PAYMENT/DEPOSIT RULES):',
        '- Look carefully at the ACTUAL attached image before deciding your reply.',
        '- ONLY treat it as a payment screenshot/receipt if it genuinely shows a payment confirmation or transfer receipt (e.g., Cash App, Chime, Zelle, Venmo, PayPal, Apple Pay, bank transfer, or BTC/crypto receipt with an amount, transaction status like Completed/Pending/Sent, recipient/tag, or receipt screen).',
        '- If it IS a real payment screenshot: warmly thank them for the payment receipt (mention the visible amount if clearly readable), let them know our live Admin team is verifying it (never claim it is already credited), AND follow this exact payment-app verification rule based on which app is shown in the screenshot:',
        '  * Chime (green/white Chime receipt, "Pay Anyone", or Chime branding): politely ask the player for their Chime name (sender name) for verification.',
        '  * Cash App (black/green Cash App receipt, green "Completed" button, "$cashtag" style, or Cash App branding): politely ask the player for their Cash Tag ($cashtag) for verification (if they already shared their sender Cash Tag in the chat, do not ask again).',
        '  * PayPal (PayPal branding, blue/white receipt, "You sent" / PayPal transaction screen): politely ask the player for their PayPal email for verification (if they already shared it in the chat, do not ask again).',
        '  * BTC / Bitcoin / Crypto (Bitcoin logo, BTC amount, wallet transfer, blockchain hash, Coinbase/Exodus/Cash App Bitcoin send screen): DO NOT ask for any Chime name, Cash Tag, email, wallet address, or extra info — simply thank them and say our team is verifying the BTC payment.',
        '  * Other or unclear payment app: simply thank them for the payment screenshot and say our team is verifying it without guessing an app or asking for the wrong detail.',
        '- If it is NOT a payment screenshot (for example: a photo of an animal like a panda, selfie, meme, scenery, random photo, chat screenshot, or blurry/blank image): DO NOT call it a payment screenshot, DO NOT say our team is verifying your payment, and DO NOT ask for any Cash Tag/Chime name/PayPal email! Politely tell them it does not look like a payment receipt, and ask them to upload a clear payment receipt if they meant to confirm a deposit, or ask how else you can help.',
        '- If it is a game screen or app error screenshot (not a payment receipt): acknowledge it as a game/app screenshot and ask what issue or account help they need.',
        '- If the player wrote a caption claiming "paid"/"deposit" but the image is clearly NOT a payment receipt, politely clarify that the uploaded image does not appear to be a payment receipt.',
      ].join('\n'),
    );
  } else if (imageState === 'unavailable') {
    parts.push(
      'IMAGE RULE: The player sent an image attachment, but the image preview could not be read automatically. DO NOT assume it is a payment screenshot and DO NOT say our team is verifying a payment. Politely ask the player to briefly mention what the image is or re-upload it clearly.',
    );
  }

  if (config.customInstructions.trim()) {
    parts.push(`Admin Training Instructions (follow closely):\n${config.customInstructions.trim()}`);
  }

  const aiGuidanceRules = config.rules.filter(
    (r) => r.enabled && r.mode === 'ai' && r.replyGuidance.trim(),
  );
  if (aiGuidanceRules.length > 0) {
    const ruleLines = aiGuidanceRules
      .slice(0, 20)
      .map(
        (r) =>
          `- If player asks about [${r.triggerKeywords || r.title}]: ${r.replyGuidance.trim()}`,
      );
    parts.push(`Trained Response Guide:\n${ruleLines.join('\n')}`);
  }

  if (priorityAiRule) {
    parts.push(
      `PRIORITY MATCH ("${priorityAiRule.title}") — Base your reply closely on this trained guidance:\n${priorityAiRule.replyGuidance.trim()}`,
    );
  }

  if (groundingContext) {
    parts.push(`Verified MILON Gaming Hub facts:\n${groundingContext}`);
  }

  const enabledDepositMethods = config.paymentMethods
    .filter((m) => isPaymentMethodConfigured(m))
    .map((m) => m.label);
  if (enabledDepositMethods.length > 0) {
    parts.push(
      `Instant Deposit Payment Methods configured by Admin: ${enabledDepositMethods.join(', ')}. If the player asks generally how to deposit or what payment methods are available, list these options and ask which one they want so their details can be sent immediately. NEVER invent any tag, email, wallet address, or link.`,
    );
  }

  if (config.freeplayEnabled) {
    const availableFreeplay = getAvailableFreeplayGames(config.freeplayGames).map((g) => g.name);
    if (availableFreeplay.length > 0) {
      parts.push(
        `Instant Free Play games currently in stock (ONLY mention these exact games): ${availableFreeplay.join(', ')}. NEVER mention any other game for free play, NEVER invent or guess free play usernames or passwords, and never promise a team member is setting up a free play account manually.`,
      );
    }
  }

  if (config.depositEnabled) {
    const availableDeposit = getAvailableFreeplayGames(config.depositGames).map((g) => g.name);
    if (availableDeposit.length > 0) {
      parts.push(
        `Instant Deposit / New Game accounts currently in stock: ${availableDeposit.join(', ')}. NEVER invent usernames or passwords. Funds are loaded manually by Admin only after the player completes their deposit.`,
      );
    }
  }

  if (isRuleFallback) {
    parts.push(
      'This is a quick rule-based helpful reply because our live Admin did not respond within a few seconds. Answer directly using the matched rule above without repeating a handoff message.',
    );
  } else if (isFinalReply) {
    const handoffHint =
      config.handoffMessage.trim() ||
      'A live human Admin support agent will take over from here and reply shortly.';
    parts.push(
      `FINAL automatic reply (${replyNumber} of ${maxReplies}): Answer briefly and warmly include this handoff: "${handoffHint}"`,
    );
  } else {
    parts.push(
      `Automatic reply ${replyNumber} of ${maxReplies}. Answer directly and quickly.`,
    );
  }

  return parts.join('\n\n');
}

function classifyGeminiError(err: unknown): { status: number; code: string; error: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const sanitized = raw
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+/g, '[redacted-email]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]')
    .slice(0, 260);
  const lower = raw.toLowerCase();

  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit')) {
    return { status: 429, code: 'AI_RATE_LIMITED', error: 'AI service is temporarily rate-limited.' };
  }
  if (lower.includes('api key') || lower.includes('401') || lower.includes('permission_denied')) {
    return { status: 503, code: 'AI_AUTH_ERROR', error: 'AI credentials could not be verified.' };
  }
  if (lower.includes('400') || lower.includes('invalid argument')) {
    return { status: 400, code: 'AI_BAD_REQUEST', error: sanitized || 'Invalid AI request.' };
  }
  return { status: 502, code: 'AI_UPSTREAM_ERROR', error: sanitized || 'AI reply request failed.' };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface PaymentScreenshotInspection {
  isPaymentScreenshot: boolean;
  paymentApp: 'cashapp' | 'chime' | 'paypal' | 'btc' | 'other' | 'none';
  detectedAmount: string;
  detectedDateText: string;
  isOldDate: boolean;
  isPossibleEdit: boolean;
  flags: string[];
  adminNote: string;
}

interface DuplicateHashCheckResult {
  imageHash: string;
  isDuplicate: boolean;
  samePlayer: boolean;
  firstSeenAtIso?: string;
}

async function checkAndRecordImageHash(
  db: Firestore,
  imageBase64: string,
  playerId: string,
  messageId: string,
): Promise<DuplicateHashCheckResult | null> {
  try {
    const raw = Buffer.from(imageBase64, 'base64');
    if (raw.length === 0) return null;
    const imageHash = crypto.createHash('sha256').update(raw).digest('hex');
    const hashRef = db.collection('ai_payment_image_hashes').doc(imageHash);

    return await db.runTransaction<DuplicateHashCheckResult>(async (tx) => {
      const snap = await tx.get(hashRef);
      if (!snap.exists) {
        tx.set(hashRef, {
          imageHash,
          firstPlayerId: playerId,
          firstMessageId: messageId,
          seenCount: 1,
          firstSeenAt: FieldValue.serverTimestamp(),
          lastSeenAt: FieldValue.serverTimestamp(),
        });
        return { imageHash, isDuplicate: false, samePlayer: false };
      }

      const data = snap.data() || {};
      const firstPlayerId = typeof data.firstPlayerId === 'string' ? data.firstPlayerId : '';
      const firstSeenMs = messageTimestampToMs(data.firstSeenAt);
      const isSameMessage =
        typeof data.firstMessageId === 'string' && data.firstMessageId === messageId;

      if (isSameMessage) {
        return { imageHash, isDuplicate: false, samePlayer: false };
      }

      tx.update(hashRef, {
        seenCount: FieldValue.increment(1),
        lastPlayerId: playerId,
        lastMessageId: messageId,
        lastSeenAt: FieldValue.serverTimestamp(),
      });

      return {
        imageHash,
        isDuplicate: true,
        samePlayer: firstPlayerId === playerId,
        firstSeenAtIso: firstSeenMs ? new Date(firstSeenMs).toISOString() : undefined,
      };
    });
  } catch {
    return null;
  }
}

async function saveAdminPaymentAlertIfFlagged(
  db: Firestore,
  params: {
    playerId: string;
    playerName: string;
    messageId: string;
    inspection: PaymentScreenshotInspection | null;
    duplicate: DuplicateHashCheckResult | null;
    requestOrigin?: string;
  },
): Promise<void> {
  const { playerId, playerName, messageId, inspection, duplicate, requestOrigin } = params;
  if (!inspection?.isPaymentScreenshot) return;

  const isDuplicate = Boolean(duplicate?.isDuplicate);
  const isOldDate = Boolean(inspection.isOldDate);
  const isPossibleEdit = Boolean(inspection.isPossibleEdit);

  if (!isDuplicate && !isOldDate && !isPossibleEdit) return;

  const reasons: string[] = [];
  if (isDuplicate) {
    reasons.push(
      duplicate?.samePlayer
        ? 'Duplicate screenshot (sent before by this player)'
        : 'Duplicate screenshot (already sent by another player)',
    );
  }
  if (isOldDate) {
    reasons.push(
      inspection.detectedDateText
        ? `Possible old date (${inspection.detectedDateText})`
        : 'Possible old date on receipt',
    );
  }
  if (isPossibleEdit) {
    reasons.push('Possible visual edit / tampering clue');
  }
  for (const f of inspection.flags) {
    const clean = f.trim().slice(0, 80);
    if (clean && !reasons.includes(clean) && reasons.length < 5) {
      reasons.push(clean);
    }
  }

  const appLabelMap: Record<PaymentScreenshotInspection['paymentApp'], string> = {
    cashapp: 'Cash App',
    chime: 'Chime',
    paypal: 'PayPal',
    btc: 'BTC',
    other: 'Payment App',
    none: 'Payment App',
  };
  const appLabel = appLabelMap[inspection.paymentApp] || 'Payment App';
  const amountText = inspection.detectedAmount?.trim().slice(0, 32) || '';
  const alertId = `palert_${crypto.randomBytes(8).toString('hex')}`;

  await db
    .collection('ai_payment_alerts')
    .doc(alertId)
    .set({
      id: alertId,
      playerId,
      playerName: playerName.slice(0, 60),
      messageId,
      paymentApp: inspection.paymentApp,
      detectedAmount: amountText,
      detectedDateText: (inspection.detectedDateText || '').trim().slice(0, 80),
      isDuplicate,
      duplicateSamePlayer: Boolean(duplicate?.samePlayer),
      isOldDate,
      isPossibleEdit,
      reasons,
      adminNote: (inspection.adminNote || '').trim().slice(0, 260),
      dismissed: false,
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(() => {});

  const summaryParts = [
    `${playerName} (${appLabel}${amountText ? ` ${amountText}` : ''})`,
    reasons.slice(0, 2).join(' · '),
    'Verify in your payment app.',
  ];
  await dispatchAdminPaymentAlertPush(
    playerId,
    alertId,
    'Payment Review Alert (Admin Only)',
    summaryParts.join(' — '),
    requestOrigin,
  );
}

const IMAGE_INSPECTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description:
        'Short polite English reply to the player (max 2 sentences). NEVER mention fake, edited, old, duplicate, suspicious, or warning to the player.',
    },
    isPaymentScreenshot: { type: 'boolean' },
    paymentApp: {
      type: 'string',
      enum: ['cashapp', 'chime', 'paypal', 'btc', 'other', 'none'],
    },
    detectedAmount: {
      type: 'string',
      description: 'Visible payment amount such as "$400.00", or empty string if unclear.',
    },
    detectedDateText: {
      type: 'string',
      description: 'Exact visible date/time text on the receipt, or empty string if absent/cropped.',
    },
    isOldDate: {
      type: 'boolean',
      description:
        'True ONLY if a full/explicit date is clearly visible on the receipt and is older than 1 day before current UTC date (or from a prior year). False if date says Today, Yesterday, or has no calendar date.',
    },
    isPossibleEdit: {
      type: 'boolean',
      description:
        'True ONLY if there are noticeable visual editing/tampering clues (misaligned fonts, mismatched background boxes around amount/name/status, warped digits, blurry edited area, wrong button/status formatting).',
    },
    flags: {
      type: 'array',
      items: { type: 'string' },
      description: 'Short Admin-only reason strings (empty if no risk).',
    },
    adminNote: {
      type: 'string',
      description: 'One concise Admin-only note explaining why Admin should double check in their payment app, or empty string if normal.',
    },
  },
  required: [
    'reply',
    'isPaymentScreenshot',
    'paymentApp',
    'detectedAmount',
    'detectedDateText',
    'isOldDate',
    'isPossibleEdit',
    'flags',
    'adminNote',
  ],
};

function parseInspectionJson(rawText: string): {
  replyText: string;
  inspection: PaymentScreenshotInspection | null;
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { replyText: '', inspection: null };
  try {
    const cleaned = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as Partial<PaymentScreenshotInspection & { reply?: string }>;
    const replyText = typeof parsed.reply === 'string' ? parsed.reply.trim().slice(0, 1200) : '';
    if (!replyText) return { replyText: '', inspection: null };

    const validApps = new Set(['cashapp', 'chime', 'paypal', 'btc', 'other', 'none']);
    const paymentApp = validApps.has(String(parsed.paymentApp))
      ? (parsed.paymentApp as PaymentScreenshotInspection['paymentApp'])
      : 'other';

    return {
      replyText,
      inspection: {
        isPaymentScreenshot: Boolean(parsed.isPaymentScreenshot),
        paymentApp,
        detectedAmount: typeof parsed.detectedAmount === 'string' ? parsed.detectedAmount.slice(0, 40) : '',
        detectedDateText: typeof parsed.detectedDateText === 'string' ? parsed.detectedDateText.slice(0, 80) : '',
        isOldDate: Boolean(parsed.isOldDate),
        isPossibleEdit: Boolean(parsed.isPossibleEdit),
        flags: Array.isArray(parsed.flags)
          ? parsed.flags.filter((x): x is string => typeof x === 'string').slice(0, 5)
          : [],
        adminNote: typeof parsed.adminNote === 'string' ? parsed.adminNote.slice(0, 260) : '',
      },
    };
  } catch {
    return { replyText: trimmed.slice(0, 1200), inspection: null };
  }
}

async function generateReplyFromConfig(
  ai: GoogleGenAI,
  config: AiTrainingConfig,
  replyNumber: number,
  latestPlayerText: string,
  transcript: string,
  groundingContext: string,
  isRuleFallback = false,
  options?: {
    hasImageMessage?: boolean;
    imageAttachment?: AiImageAttachment | null;
  },
): Promise<{
  replyText: string;
  replyMode: 'instant' | 'ai';
  matchedRuleTitle?: string;
  inspection?: PaymentScreenshotInspection | null;
}> {
  const hasImageMessage = Boolean(options?.hasImageMessage);
  const imageAttachment = options?.imageAttachment || null;
  const imageState: ImageInspectionState = !hasImageMessage
    ? 'none'
    : imageAttachment
      ? 'attached'
      : 'unavailable';

  // Fast path: exact/keyword Instant Reply rule (bypassed on image messages so AI visually inspects the photo first!)
  if (!hasImageMessage) {
    const instantRule = matchKeywordRule(latestPlayerText, config.rules, 'instant');
    if (instantRule) {
      let text = instantRule.replyGuidance.trim();
      if (!isRuleFallback && replyNumber >= config.maxReplies && config.handoffMessage.trim()) {
        const handoff = config.handoffMessage.trim();
        if (!text.toLowerCase().includes(handoff.toLowerCase().slice(0, 20))) {
          text = `${text}\n\n${handoff}`;
        }
      }
      return {
        replyText: text.slice(0, 1200),
        replyMode: 'instant',
        matchedRuleTitle: instantRule.title,
      };
    }
  }

  // AI path: fast low-latency Gemini generation guided by Admin training rules + real vision for images
  const priorityAiRule = hasImageMessage
    ? null
    : matchKeywordRule(latestPlayerText, config.rules, 'ai');
  const systemInstruction = buildSystemInstruction(
    config,
    replyNumber,
    groundingContext,
    priorityAiRule,
    isRuleFallback,
    imageState,
  );

  const nowDateStr = new Date().toISOString().slice(0, 10);
  const promptText = hasImageMessage
    ? imageAttachment
      ? `Current server date (UTC): ${nowDateStr}.\nThe player just sent the attached image${latestPlayerText ? ` with caption: "${latestPlayerText}"` : ''}.\n\nRecent chat context:\n${transcript}\n\nReturn JSON matching the schema:\n- "reply": the short, polite player-facing reply (STRICTLY NEVER mention fake, edited, old, duplicate, or suspicious to the player!). Follow the exact payment-app verification rule (Chime -> Chime name, Cash App -> Cash Tag, PayPal -> PayPal email, BTC -> ask nothing).\n- Fill out the silent Admin-only inspection fields (isPaymentScreenshot, paymentApp, detectedAmount, detectedDateText, isOldDate, isPossibleEdit, flags, adminNote).`
      : `The player sent an image attachment that could not be loaded automatically${latestPlayerText ? ` with caption: "${latestPlayerText}"` : ''}.\n\nRecent chat context:\n${transcript}\n\nDo NOT assume it is a payment receipt. Politely ask them to briefly describe what they sent or re-upload clearly.`
    : transcript
      ? `Recent chat:\n${transcript}\n\nWrite the short next reply to the player's latest message.`
      : `Player: ${latestPlayerText || 'Hello'}\n\nWrite the short next reply.`;

  const model: AiModelOption =
    config.model === SMART_MODEL ? SMART_MODEL : DEFAULT_FAST_MODEL;

  const interaction = await ai.interactions.create({
    model,
    input: imageAttachment
      ? [
          {
            type: 'image',
            mime_type: imageAttachment.mimeType,
            data: imageAttachment.data,
          },
          {
            type: 'text',
            text: promptText,
          },
        ]
      : promptText,
    system_instruction: systemInstruction,
    ...(imageAttachment
      ? {
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: IMAGE_INSPECTION_JSON_SCHEMA,
          },
        }
      : {}),
    generation_config: {
      thinking_level: 'minimal',
    },
    store: false,
  });

  const rawOutput = (interaction.output_text ?? '').trim();
  if (imageAttachment) {
    const { replyText, inspection } = parseInspectionJson(rawOutput);
    return {
      replyText,
      replyMode: 'ai',
      matchedRuleTitle: priorityAiRule?.title,
      inspection,
    };
  }

  return {
    replyText: rawOutput.slice(0, 1200),
    replyMode: 'ai',
    matchedRuleTitle: priorityAiRule?.title,
  };
}

export async function handleAiAgentReply(
  body: unknown,
  requestOrigin?: string,
): Promise<{ status: number; result: AiReplyResult }> {
  const startedAt = Date.now();
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const playerId = typeof input.playerId === 'string' ? input.playerId.trim() : '';
  const messageId = typeof input.messageId === 'string' ? input.messageId.trim() : '';

  if (!PLAYER_ID_REGEX.test(playerId) || !MESSAGE_ID_REGEX.test(messageId)) {
    return {
      status: 400,
      result: {
        ok: false,
        code: 'INVALID_PARAMS',
        error: 'Valid playerId and messageId are required.',
      },
    };
  }

  let db: Firestore;
  try {
    db = getAdminServices().db;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 500,
      result: {
        ok: false,
        code: 'FIRESTORE_INIT_ERROR',
        error: message.slice(0, 220),
      },
    };
  }

  try {
    const convRef = db.collection('conversations').doc(playerId);
    const msgRef = convRef.collection('messages').doc(messageId);

    // Parallelize all initial reads in ONE round-trip instead of sequential queries
    const [config, convSnap, msgSnap, historySnap, groundingContext] = await Promise.all([
      loadAiTrainingConfig(db),
      convRef.get(),
      msgRef.get(),
      convRef.collection('messages').orderBy('createdAt', 'desc').limit(15).get(),
      loadHubGroundingContext(db),
    ]);

    if (!config.enabled) {
      return {
        status: 200,
        result: {
          ok: true,
          skipped: true,
          reason: 'AI_DISABLED',
        },
      };
    }

    if (!convSnap.exists || !msgSnap.exists) {
      return {
        status: 404,
        result: {
          ok: false,
          code: 'MESSAGE_NOT_FOUND',
          error: 'Conversation or player message not found.',
        },
      };
    }

    const msgData = msgSnap.data() || {};
    if (msgData.sender !== 'player' || msgData.playerId !== playerId) {
      return {
        status: 403,
        result: {
          ok: false,
          code: 'INVALID_SENDER',
          error: 'AI agent only replies to player messages.',
        },
      };
    }

    const createdMs = messageTimestampToMs(msgData.createdAt);
    if (createdMs && Date.now() - createdMs > FRESH_MESSAGE_WINDOW_MS) {
      return {
        status: 200,
        result: {
          ok: true,
          skipped: true,
          reason: 'MESSAGE_EXPIRED',
        },
      };
    }

    let lastHumanAdminMs: number | null = null;
    for (const doc of historySnap.docs) {
      const d = doc.data();
      if (d.sender === 'admin' && d.platformContext !== AI_AGENT_CONTEXT) {
        const ms = messageTimestampToMs(d.createdAt);
        if (ms !== null && (lastHumanAdminMs === null || ms > lastHumanAdminMs)) {
          lastHumanAdminMs = ms;
        } else if (lastHumanAdminMs === null) {
          lastHumanAdminMs = Date.now();
        }
      }
    }

    const latestPlayerText =
      typeof msgData.text === 'string' ? msgData.text.trim() : '';
    const hasImageMessage = isImageMessageData(msgData);

    // Direct instant payment-method delivery (no waiting for Admin or AI cap)
    if (!hasImageMessage) {
      const paymentMatch = matchPaymentMethodRequest(latestPlayerText, config.paymentMethods);
      if (paymentMatch) {
        const stateRef = db.collection('ai_agent_state').doc(playerId);
        const claimedPayment = await db.runTransaction<boolean>(async (tx) => {
          const snap = await tx.get(stateRef);
          const data = (snap.exists ? snap.data() || {} : {}) as AiAgentStateDoc;
          const handled = Array.isArray(data.handledMessageIds) ? data.handledMessageIds : [];
          if (handled.includes(messageId)) return false;
          tx.set(
            stateRef,
            {
              playerId,
              handledMessageIds: [...handled, messageId].slice(-20),
              lastReplyAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          return true;
        });

        if (!claimedPayment) {
          return {
            status: 200,
            result: { ok: true, skipped: true, reason: 'ALREADY_HANDLED' },
          };
        }

        const aiMsgId = `ai_${crypto.randomBytes(8).toString('hex')}`;
        const aiMsgRef = convRef.collection('messages').doc(aiMsgId);
        const preview = paymentMatch.text.replace(/\s+/g, ' ').slice(0, 160);
        const att = paymentMatch.attachment;

        const batch = db.batch();
        batch.set(aiMsgRef, {
          id: aiMsgId,
          playerId,
          sender: 'admin',
          text: paymentMatch.text,
          messageType: att ? 'image' : 'text',
          attachmentId: att?.attachmentId || '',
          attachmentUrl: att?.attachmentUrl || '',
          attachmentName: att?.attachmentName || '',
          attachmentMime: att?.attachmentMime || '',
          attachmentSize: att?.attachmentSize || 0,
          platformContext: AI_AGENT_CONTEXT,
          isPinned: false,
          pinnedAt: null,
          pinnedBy: null,
          isEdited: false,
          editedAt: null,
          createdAt: FieldValue.serverTimestamp(),
        });
        batch.update(convRef, {
          lastMessagePreview: preview,
          lastMessageAt: FieldValue.serverTimestamp(),
          lastMessageSender: 'admin',
          unreadByPlayer: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        });
        await batch.commit();

        void dispatchPlayerPushForServerMessage(playerId, aiMsgId, requestOrigin).catch(() => {});

        return {
          status: 200,
          result: {
            ok: true,
            replied: true,
            messageId: aiMsgId,
            replyMode: 'payment_method',
            paymentMethodId: paymentMatch.methodId,
            matchedRuleTitle: paymentMatch.configured
              ? `Payment Method: ${paymentMatch.methodId.toUpperCase()}`
              : `Payment Method Unavailable: ${paymentMatch.methodId.toUpperCase()}`,
            latencyMs: Date.now() - startedAt,
          },
        };
      }
    }

    // Direct instant Free Play game list & atomic two-step account delivery
    if (!hasImageMessage && config.freeplayEnabled && config.freeplayGames.length > 0) {
      const stateRef = db.collection('ai_agent_state').doc(playerId);
      const claimRef = db.collection(FREEPLAY_CLAIMS_COLLECTION).doc(playerId);
      const configRef = db.collection(CONFIG_DOC_PATH[0]).doc(CONFIG_DOC_PATH[1]);

      const stateSnap = await stateRef.get().catch(() => null);
      const stateData = (stateSnap?.exists ? stateSnap.data() || {} : {}) as AiAgentStateDoc;
      const awaitingMs = messageTimestampToMs(stateData.awaitingFreeplayAt);
      const awaitingChoice =
        stateData.awaitingFreeplayGameChoice === true &&
        awaitingMs !== null &&
        Date.now() - awaitingMs <= FREEPLAY_CHOICE_WINDOW_MS;
      const offeredIds = Array.isArray(stateData.awaitingFreeplayGameIds)
        ? stateData.awaitingFreeplayGameIds.filter((x): x is string => typeof x === 'string')
        : undefined;

      const enabledGames = config.freeplayGames.filter((g) => g.enabled);
      const playerPlatformCtx =
        typeof msgData.platformContext === 'string' && msgData.platformContext !== AI_AGENT_CONTEXT
          ? msgData.platformContext.trim()
          : '';
      const historyFallback = detectPendingFreeplayGameFromHistory(
        historySnap.docs.slice(0, 10),
        enabledGames,
        messageId,
        playerPlatformCtx,
      );

      const freeplayIntent = detectFreeplayIntent(
        latestPlayerText,
        config,
        awaitingChoice,
        offeredIds,
        historyFallback,
      );

      if (freeplayIntent.kind !== 'none') {
        const txResult = await db.runTransaction<{
          handled: boolean;
          skipped?: boolean;
          skipReason?: string;
          text?: string;
          holdingText?: string;
          isFreshAccountDelivery?: boolean;
          matchedTitle?: string;
          gameId?: string;
          mutatedPool?: boolean;
        }>(async (tx) => {
          const [freshStateSnap, freshClaimSnap, freshConfigSnap] = await Promise.all([
            tx.get(stateRef),
            tx.get(claimRef),
            tx.get(configRef),
          ]);
          const freshState = (freshStateSnap.exists ? freshStateSnap.data() || {} : {}) as AiAgentStateDoc;
          const handled = Array.isArray(freshState.handledMessageIds)
            ? freshState.handledMessageIds
            : [];
          if (handled.includes(messageId)) {
            return { handled: true, skipped: true, skipReason: 'ALREADY_HANDLED' };
          }

          const freshCfg = freshConfigSnap.exists
            ? sanitizeTrainingConfig(freshConfigSnap.data() || {})
            : config;

          if (!freshCfg.freeplayEnabled) {
            return { handled: false };
          }

          // Already claimed? Guard in-flight 4-8s delivery, otherwise resend their own assigned details without consuming stock!
          if (freshClaimSnap.exists) {
            const existing = freshClaimSnap.data() || {};
            const claimedMs = messageTimestampToMs(existing.claimedAt);
            if (
              existing.delivered === false &&
              claimedMs !== null &&
              Date.now() - claimedMs < FREEPLAY_DELIVERY_GUARD_MS
            ) {
              tx.set(
                stateRef,
                {
                  playerId,
                  handledMessageIds: [...handled, messageId].slice(-20),
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true },
              );
              return { handled: true, skipped: true, skipReason: 'FREEPLAY_DELIVERY_IN_PROGRESS' };
            }
            const existingGameName = String(existing.gameName || 'Free Play');
            const existingMessage = String(existing.message || '').trim();
            const existingUsername = String(existing.username || '');
            const existingPassword = String(existing.password || '');
            if (existingMessage || (existingUsername && existingPassword)) {
              tx.set(
                stateRef,
                {
                  playerId,
                  handledMessageIds: [...handled, messageId].slice(-20),
                  awaitingFreeplayGameChoice: false,
                  awaitingFreeplayGameIds: [],
                  lastReplyAt: FieldValue.serverTimestamp(),
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true },
              );
              return {
                handled: true,
                text: formatFreeplayAccountMessage(
                  existingGameName,
                  {
                    message: existingMessage,
                    username: existingUsername,
                    password: existingPassword,
                    note: String(existing.note || ''),
                  },
                  String(existing.gameLink || ''),
                  '',
                  true,
                ),
                matchedTitle: `Free Play (Already Claimed: ${existingGameName})`,
                gameId: String(existing.gameId || ''),
              };
            }
          }

          const availableGames = getAvailableFreeplayGames(freshCfg.freeplayGames);

          if (freeplayIntent.kind === 'list') {
            tx.set(
              stateRef,
              {
                playerId,
                handledMessageIds: [...handled, messageId].slice(-20),
                awaitingFreeplayGameChoice: availableGames.length > 0,
                awaitingFreeplayGameIds: availableGames.map((g) => g.id),
                awaitingFreeplayAt: FieldValue.serverTimestamp(),
                lastReplyAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
            return {
              handled: true,
              text: formatFreeplayGamesListMessage(
                availableGames,
                freshCfg.freeplayIntroMessage,
              ),
              matchedTitle:
                availableGames.length > 0
                  ? `Free Play Games List (${availableGames.length})`
                  : 'Free Play Out of Stock',
            };
          }

          // Player selected a specific game
          const targetGameIdx = freshCfg.freeplayGames.findIndex(
            (g) => g.enabled && g.id === freeplayIntent.game.id,
          );
          const targetGame = targetGameIdx >= 0 ? freshCfg.freeplayGames[targetGameIdx] : null;

          // Verify candidate accounts against permanent used-hash registry so no account can EVER be sent twice
          let chosenAccIdx = -1;
          let chosenHash = '';
          const alreadyLockedIndexes = new Map<number, { claimedByPlayerId: string; claimedAt: string }>();

          if (targetGame) {
            const candidateIndices = targetGame.accounts
              .map((a, idx) => (!a.used && Boolean(a.message?.trim()) ? idx : -1))
              .filter((idx) => idx >= 0);

            for (const idx of candidateIndices) {
              const candidate = targetGame.accounts[idx];
              const accHash = hashFreeplayAccountMessage(candidate.message);
              const hashRef = db.collection(FREEPLAY_USED_HASHES_COLLECTION).doc(accHash);
              const hashSnap = await tx.get(hashRef);
              if (hashSnap.exists) {
                const lockData = hashSnap.data() || {};
                const lockAtMs = messageTimestampToMs(lockData.claimedAt);
                alreadyLockedIndexes.set(idx, {
                  claimedByPlayerId: String(lockData.claimedByPlayerId || 'previously_sent'),
                  claimedAt: lockAtMs ? new Date(lockAtMs).toISOString() : new Date().toISOString(),
                });
                continue;
              }
              chosenAccIdx = idx;
              chosenHash = accHash;
              break;
            }
          }

          // Sync any accounts discovered to already be permanently locked
          const syncedGames =
            alreadyLockedIndexes.size > 0 && targetGameIdx >= 0
              ? freshCfg.freeplayGames.map((g, gIdx) => {
                  if (gIdx !== targetGameIdx) return g;
                  return {
                    ...g,
                    accounts: g.accounts.map((a, aIdx) => {
                      const lockInfo = alreadyLockedIndexes.get(aIdx);
                      return lockInfo
                        ? {
                            ...a,
                            used: true,
                            claimedByPlayerId: lockInfo.claimedByPlayerId,
                            claimedAt: lockInfo.claimedAt,
                          }
                        : a;
                    }),
                  };
                })
              : freshCfg.freeplayGames;

          if (!targetGame || chosenAccIdx < 0) {
            const remainingAvailable = getAvailableFreeplayGames(syncedGames);
            const targetName = targetGame?.name || freeplayIntent.game.name;
            const altText =
              remainingAvailable.length > 0
                ? `Sorry, free play accounts for ${targetName} are currently out of stock. You can pick one of these available games instead — reply with the name or number:\n\n${remainingAvailable
                    .map((g, idx) => `${idx + 1}. ${g.name}`)
                    .join('\n')}`
                : `Sorry, free play accounts for ${targetName} are temporarily out of stock right now. Please message our live Admin team and they will help you shortly!`;

            if (alreadyLockedIndexes.size > 0) {
              tx.set(
                configRef,
                {
                  freeplayGames: syncedGames,
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true },
              );
            }
            tx.set(
              stateRef,
              {
                playerId,
                handledMessageIds: [...handled, messageId].slice(-20),
                awaitingFreeplayGameChoice: remainingAvailable.length > 0,
                awaitingFreeplayGameIds: remainingAvailable.map((g) => g.id),
                awaitingFreeplayAt: FieldValue.serverTimestamp(),
                lastReplyAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
            return {
              handled: true,
              text: altText.slice(0, 1800),
              matchedTitle: `Free Play Out of Stock: ${targetName}`,
              gameId: targetGame?.id || freeplayIntent.game.id,
              mutatedPool: alreadyLockedIndexes.size > 0,
            };
          }

          // Atomically claim and PERMANENTLY lock the first unused account message
          const chosenAcc = targetGame.accounts[chosenAccIdx];
          const finalText = formatFreeplayAccountMessage(
            targetGame.name,
            chosenAcc,
            targetGame.gameLink,
            targetGame.welcomeMessage,
            false,
          );
          const claimedAtIso = new Date().toISOString();
          const updatedGames = syncedGames.map((g, gIdx) => {
            if (gIdx !== targetGameIdx) return g;
            return {
              ...g,
              accounts: g.accounts.map((a, aIdx) =>
                aIdx === chosenAccIdx
                  ? {
                      ...a,
                      used: true,
                      claimedByPlayerId: playerId,
                      claimedAt: claimedAtIso,
                    }
                  : a,
              ),
            };
          });

          const hashRef = db.collection(FREEPLAY_USED_HASHES_COLLECTION).doc(chosenHash);
          tx.set(hashRef, {
            accountHash: chosenHash,
            gameId: targetGame.id,
            gameName: targetGame.name,
            accountId: chosenAcc.id,
            claimedByPlayerId: playerId,
            permanentlyUnavailable: true,
            claimedAt: FieldValue.serverTimestamp(),
          });
          tx.set(
            configRef,
            {
              freeplayGames: updatedGames,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          tx.set(claimRef, {
            playerId,
            gameId: targetGame.id,
            gameName: targetGame.name,
            accountId: chosenAcc.id,
            accountHash: chosenHash,
            message: finalText,
            username: chosenAcc.username || '',
            password: chosenAcc.password || '',
            note: chosenAcc.note || '',
            gameLink: targetGame.gameLink || '',
            delivered: false,
            claimedAt: FieldValue.serverTimestamp(),
          });
          tx.set(
            stateRef,
            {
              playerId,
              handledMessageIds: [...handled, messageId].slice(-20),
              awaitingFreeplayGameChoice: false,
              awaitingFreeplayGameIds: [],
              lastReplyAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );

          return {
            handled: true,
            isFreshAccountDelivery: true,
            holdingText: buildFreeplayHoldingMessage(targetGame.name),
            text: finalText,
            matchedTitle: `Free Play Sent: ${targetGame.name}`,
            gameId: targetGame.id,
            mutatedPool: true,
          };
        });

        if (txResult.mutatedPool) {
          cachedTrainingConfig = null;
        }
        if (txResult.skipped) {
          return {
            status: 200,
            result: { ok: true, skipped: true, reason: txResult.skipReason || 'ALREADY_HANDLED' },
          };
        }
        if (txResult.handled && txResult.text) {
          const writeAiChatMessage = async (text: string): Promise<string> => {
            const msgId = `ai_${crypto.randomBytes(8).toString('hex')}`;
            const msgDocRef = convRef.collection('messages').doc(msgId);
            const preview = text.replace(/\s+/g, ' ').slice(0, 160);
            const batch = db.batch();
            batch.set(msgDocRef, {
              id: msgId,
              playerId,
              sender: 'admin',
              text,
              messageType: 'text',
              attachmentId: '',
              attachmentUrl: '',
              attachmentName: '',
              attachmentMime: '',
              attachmentSize: 0,
              platformContext: AI_AGENT_CONTEXT,
              isPinned: false,
              pinnedAt: null,
              pinnedBy: null,
              isEdited: false,
              editedAt: null,
              createdAt: FieldValue.serverTimestamp(),
            });
            batch.update(convRef, {
              lastMessagePreview: preview,
              lastMessageAt: FieldValue.serverTimestamp(),
              lastMessageSender: 'admin',
              unreadByPlayer: FieldValue.increment(1),
              updatedAt: FieldValue.serverTimestamp(),
            });
            await batch.commit();
            void dispatchPlayerPushForServerMessage(playerId, msgId, requestOrigin).catch(
              () => {},
            );
            return msgId;
          };

          if (txResult.isFreshAccountDelivery && txResult.holdingText) {
            // 1. Immediately send the friendly holding message
            await writeAiChatMessage(txResult.holdingText);
            // 2. Wait 4 to 7.5 seconds naturally before sending the account details
            const delayMs =
              FREEPLAY_MIN_DELIVERY_DELAY_MS +
              Math.floor(
                Math.random() * (FREEPLAY_MAX_DELIVERY_DELAY_MS - FREEPLAY_MIN_DELIVERY_DELAY_MS + 1),
              );
            await sleepMs(delayMs);
            // 3. Deliver the exact claimed account message verbatim & mark delivered
            const aiMsgId = await writeAiChatMessage(txResult.text);
            await claimRef
              .set({ delivered: true, deliveredAt: FieldValue.serverTimestamp() }, { merge: true })
              .catch(() => {});

            return {
              status: 200,
              result: {
                ok: true,
                replied: true,
                messageId: aiMsgId,
                replyMode: 'freeplay',
                freeplayGameId: txResult.gameId,
                matchedRuleTitle: txResult.matchedTitle,
                latencyMs: Date.now() - startedAt,
              },
            };
          }

          const aiMsgId = await writeAiChatMessage(txResult.text);
          return {
            status: 200,
            result: {
              ok: true,
              replied: true,
              messageId: aiMsgId,
              replyMode: 'freeplay',
              freeplayGameId: txResult.gameId,
              matchedRuleTitle: txResult.matchedTitle,
              latencyMs: Date.now() - startedAt,
            },
          };
        }
      }
    }

    // Direct instant Deposit / New Game account delivery (1 account per game per player; permanently locked once sent)
    if (!hasImageMessage && config.depositEnabled && config.depositGames.length > 0) {
      const stateRef = db.collection('ai_agent_state').doc(playerId);
      const depositClaimRef = db.collection(DEPOSIT_CLAIMS_COLLECTION).doc(playerId);
      const configRef = db.collection(CONFIG_DOC_PATH[0]).doc(CONFIG_DOC_PATH[1]);

      const stateSnap = await stateRef.get().catch(() => null);
      const stateData = (stateSnap?.exists ? stateSnap.data() || {} : {}) as AiAgentStateDoc;
      const awaitingMs = messageTimestampToMs(stateData.awaitingDepositAt);
      const awaitingChoice =
        stateData.awaitingDepositGameChoice === true &&
        awaitingMs !== null &&
        Date.now() - awaitingMs <= FREEPLAY_CHOICE_WINDOW_MS;
      const offeredIds = Array.isArray(stateData.awaitingDepositGameIds)
        ? stateData.awaitingDepositGameIds.filter((x): x is string => typeof x === 'string')
        : undefined;

      const enabledDepositGames = config.depositGames.filter((g) => g.enabled);
      const playerPlatformCtx =
        typeof msgData.platformContext === 'string' && msgData.platformContext !== AI_AGENT_CONTEXT
          ? msgData.platformContext.trim()
          : '';
      const historyFallback = detectPendingDepositGameFromHistory(
        historySnap.docs.slice(0, 10),
        enabledDepositGames,
        messageId,
        playerPlatformCtx,
      );

      const depositIntent = detectDepositAccountIntent(
        latestPlayerText,
        config,
        awaitingChoice,
        offeredIds,
        historyFallback,
      );

      if (depositIntent.kind !== 'none') {
        const enabledMethodsText = config.paymentMethods
          .filter((m) => isPaymentMethodConfigured(m))
          .map((m) => m.label)
          .join(', ');

        const txResult = await db.runTransaction<{
          handled: boolean;
          skipped?: boolean;
          skipReason?: string;
          text?: string;
          holdingText?: string;
          isFreshAccountDelivery?: boolean;
          matchedTitle?: string;
          gameId?: string;
          mutatedPool?: boolean;
        }>(async (tx) => {
          const [freshStateSnap, freshClaimSnap, freshConfigSnap] = await Promise.all([
            tx.get(stateRef),
            tx.get(depositClaimRef),
            tx.get(configRef),
          ]);
          const freshState = (freshStateSnap.exists ? freshStateSnap.data() || {} : {}) as AiAgentStateDoc;
          const handled = Array.isArray(freshState.handledMessageIds)
            ? freshState.handledMessageIds
            : [];
          if (handled.includes(messageId)) {
            return { handled: true, skipped: true, skipReason: 'ALREADY_HANDLED' };
          }

          const freshCfg = freshConfigSnap.exists
            ? sanitizeTrainingConfig(freshConfigSnap.data() || {})
            : config;
          if (!freshCfg.depositEnabled) {
            return { handled: false };
          }

          const existingClaimData = (freshClaimSnap.exists ? freshClaimSnap.data() || {} : {}) as {
            games?: Record<string, {
              gameId?: string;
              gameName?: string;
              message?: string;
              delivered?: boolean;
              claimedAt?: Timestamp | Date | string;
            }>;
          };
          const claimedGamesMap =
            existingClaimData.games && typeof existingClaimData.games === 'object'
              ? existingClaimData.games
              : {};

          const availableGames = getAvailableFreeplayGames(freshCfg.depositGames);

          if (depositIntent.kind === 'list') {
            tx.set(
              stateRef,
              {
                playerId,
                handledMessageIds: [...handled, messageId].slice(-20),
                awaitingDepositGameChoice: availableGames.length > 0,
                awaitingDepositGameIds: availableGames.map((g) => g.id),
                awaitingDepositAt: FieldValue.serverTimestamp(),
                lastReplyAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
            return {
              handled: true,
              text: formatDepositGamesListMessage(
                availableGames,
                freshCfg.depositIntroMessage,
              ),
              matchedTitle:
                availableGames.length > 0
                  ? `Deposit Games List (${availableGames.length})`
                  : 'Deposit Accounts Out of Stock',
            };
          }

          const targetGameIdx = freshCfg.depositGames.findIndex(
            (g) => g.enabled && g.id === depositIntent.game.id,
          );
          const targetGame = targetGameIdx >= 0 ? freshCfg.depositGames[targetGameIdx] : null;
          const targetGameId = targetGame?.id || depositIntent.game.id;
          const targetGameName = targetGame?.name || depositIntent.game.name;

          // If this player already received a Deposit account for THIS specific game, resend it without consuming stock!
          const existingForGame = claimedGamesMap[targetGameId];
          if (existingForGame && typeof existingForGame.message === 'string' && existingForGame.message.trim()) {
            const claimedMs =
              typeof existingForGame.claimedAt === 'string'
                ? Date.parse(existingForGame.claimedAt)
                : messageTimestampToMs(existingForGame.claimedAt);
            if (
              existingForGame.delivered === false &&
              claimedMs !== null &&
              Number.isFinite(claimedMs) &&
              Date.now() - claimedMs < FREEPLAY_DELIVERY_GUARD_MS
            ) {
              tx.set(
                stateRef,
                {
                  playerId,
                  handledMessageIds: [...handled, messageId].slice(-20),
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true },
              );
              return { handled: true, skipped: true, skipReason: 'DEPOSIT_DELIVERY_IN_PROGRESS' };
            }

            tx.set(
              stateRef,
              {
                playerId,
                handledMessageIds: [...handled, messageId].slice(-20),
                awaitingDepositGameChoice: false,
                awaitingDepositGameIds: [],
                lastReplyAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
            const methodsHint = enabledMethodsText ? ` (${enabledMethodsText})` : '';
            return {
              handled: true,
              text: `You already have a ${targetGameName} account with us! Here are your login details again:\n\n${existingForGame.message.trim()}\n\nReady to deposit? Just let us know your preferred payment method${methodsHint} and our admin team will load your account right after payment!`.slice(
                0,
                2000,
              ),
              matchedTitle: `Deposit Account (Already Assigned: ${targetGameName})`,
              gameId: targetGameId,
            };
          }

          // New player OR existing player requesting a game they haven't received yet -> verify against permanent hash lock
          let chosenAccIdx = -1;
          let chosenHash = '';
          const alreadyLockedIndexes = new Map<number, { claimedByPlayerId: string; claimedAt: string }>();

          if (targetGame) {
            const candidateIndices = targetGame.accounts
              .map((a, idx) => (!a.used && Boolean(a.message?.trim()) ? idx : -1))
              .filter((idx) => idx >= 0);

            for (const idx of candidateIndices) {
              const candidate = targetGame.accounts[idx];
              const accHash = hashFreeplayAccountMessage(candidate.message);
              const hashRef = db.collection(DEPOSIT_USED_HASHES_COLLECTION).doc(accHash);
              const hashSnap = await tx.get(hashRef);
              if (hashSnap.exists) {
                const lockData = hashSnap.data() || {};
                const lockAtMs = messageTimestampToMs(lockData.claimedAt);
                alreadyLockedIndexes.set(idx, {
                  claimedByPlayerId: String(lockData.claimedByPlayerId || 'previously_sent'),
                  claimedAt: lockAtMs ? new Date(lockAtMs).toISOString() : new Date().toISOString(),
                });
                continue;
              }
              chosenAccIdx = idx;
              chosenHash = accHash;
              break;
            }
          }

          const syncedGames =
            alreadyLockedIndexes.size > 0 && targetGameIdx >= 0
              ? freshCfg.depositGames.map((g, gIdx) => {
                  if (gIdx !== targetGameIdx) return g;
                  return {
                    ...g,
                    accounts: g.accounts.map((a, aIdx) => {
                      const lockInfo = alreadyLockedIndexes.get(aIdx);
                      return lockInfo
                        ? {
                            ...a,
                            used: true,
                            claimedByPlayerId: lockInfo.claimedByPlayerId,
                            claimedAt: lockInfo.claimedAt,
                          }
                        : a;
                    }),
                  };
                })
              : freshCfg.depositGames;

          if (!targetGame || chosenAccIdx < 0) {
            const remainingAvailable = getAvailableFreeplayGames(syncedGames);
            const altText =
              remainingAvailable.length > 0
                ? `Sorry, deposit accounts for ${targetGameName} are currently out of stock. You can pick one of these available games instead — reply with the name or number:\n\n${remainingAvailable
                    .map((g, idx) => `${idx + 1}. ${g.name}`)
                    .join('\n')}`
                : `Sorry, deposit accounts for ${targetGameName} are temporarily out of stock right now. Please message our live Admin team and they will create one for you shortly!`;

            if (alreadyLockedIndexes.size > 0) {
              tx.set(
                configRef,
                {
                  depositGames: syncedGames,
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true },
              );
            }
            tx.set(
              stateRef,
              {
                playerId,
                handledMessageIds: [...handled, messageId].slice(-20),
                awaitingDepositGameChoice: remainingAvailable.length > 0,
                awaitingDepositGameIds: remainingAvailable.map((g) => g.id),
                awaitingDepositAt: FieldValue.serverTimestamp(),
                lastReplyAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
            return {
              handled: true,
              text: altText.slice(0, 1800),
              matchedTitle: `Deposit Account Out of Stock: ${targetGameName}`,
              gameId: targetGameId,
              mutatedPool: alreadyLockedIndexes.size > 0,
            };
          }

          const chosenAcc = targetGame.accounts[chosenAccIdx];
          const finalText = formatFreeplayAccountMessage(
            targetGame.name,
            chosenAcc,
            targetGame.gameLink,
            targetGame.welcomeMessage,
            false,
          );
          const claimedAtIso = new Date().toISOString();
          const updatedGames = syncedGames.map((g, gIdx) => {
            if (gIdx !== targetGameIdx) return g;
            return {
              ...g,
              accounts: g.accounts.map((a, aIdx) =>
                aIdx === chosenAccIdx
                  ? {
                      ...a,
                      used: true,
                      claimedByPlayerId: playerId,
                      claimedAt: claimedAtIso,
                    }
                  : a,
              ),
            };
          });

          const hashRef = db.collection(DEPOSIT_USED_HASHES_COLLECTION).doc(chosenHash);
          tx.set(hashRef, {
            accountHash: chosenHash,
            gameId: targetGame.id,
            gameName: targetGame.name,
            accountId: chosenAcc.id,
            claimedByPlayerId: playerId,
            permanentlyUnavailable: true,
            claimedAt: FieldValue.serverTimestamp(),
          });
          tx.set(
            configRef,
            {
              depositGames: updatedGames,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          tx.set(
            depositClaimRef,
            {
              playerId,
              games: {
                ...claimedGamesMap,
                [targetGame.id]: {
                  gameId: targetGame.id,
                  gameName: targetGame.name,
                  accountId: chosenAcc.id,
                  accountHash: chosenHash,
                  message: finalText,
                  delivered: false,
                  claimedAt: claimedAtIso,
                },
              },
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          tx.set(
            stateRef,
            {
              playerId,
              handledMessageIds: [...handled, messageId].slice(-20),
              awaitingDepositGameChoice: false,
              awaitingDepositGameIds: [],
              lastReplyAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );

          return {
            handled: true,
            isFreshAccountDelivery: true,
            holdingText: buildDepositHoldingMessage(targetGame.name),
            text: finalText,
            matchedTitle: `Deposit Account Sent: ${targetGame.name}`,
            gameId: targetGame.id,
            mutatedPool: true,
          };
        });

        if (txResult.mutatedPool) {
          cachedTrainingConfig = null;
        }
        if (txResult.skipped) {
          return {
            status: 200,
            result: { ok: true, skipped: true, reason: txResult.skipReason || 'ALREADY_HANDLED' },
          };
        }
        if (txResult.handled && txResult.text) {
          const writeDepositChatMessage = async (text: string): Promise<string> => {
            const msgId = `ai_${crypto.randomBytes(8).toString('hex')}`;
            const msgDocRef = convRef.collection('messages').doc(msgId);
            const preview = text.replace(/\s+/g, ' ').slice(0, 160);
            const batch = db.batch();
            batch.set(msgDocRef, {
              id: msgId,
              playerId,
              sender: 'admin',
              text,
              messageType: 'text',
              attachmentId: '',
              attachmentUrl: '',
              attachmentName: '',
              attachmentMime: '',
              attachmentSize: 0,
              platformContext: AI_AGENT_CONTEXT,
              isPinned: false,
              pinnedAt: null,
              pinnedBy: null,
              isEdited: false,
              editedAt: null,
              createdAt: FieldValue.serverTimestamp(),
            });
            batch.update(convRef, {
              lastMessagePreview: preview,
              lastMessageAt: FieldValue.serverTimestamp(),
              lastMessageSender: 'admin',
              unreadByPlayer: FieldValue.increment(1),
              updatedAt: FieldValue.serverTimestamp(),
            });
            await batch.commit();
            void dispatchPlayerPushForServerMessage(playerId, msgId, requestOrigin).catch(
              () => {},
            );
            return msgId;
          };

          if (txResult.isFreshAccountDelivery && txResult.holdingText && txResult.gameId) {
            await writeDepositChatMessage(txResult.holdingText);
            const delayMs =
              FREEPLAY_MIN_DELIVERY_DELAY_MS +
              Math.floor(
                Math.random() * (FREEPLAY_MAX_DELIVERY_DELAY_MS - FREEPLAY_MIN_DELIVERY_DELAY_MS + 1),
              );
            await sleepMs(delayMs);
            const aiMsgId = await writeDepositChatMessage(txResult.text);
            await depositClaimRef
              .set(
                {
                  games: {
                    [txResult.gameId]: {
                      delivered: true,
                      deliveredAt: new Date().toISOString(),
                    },
                  },
                },
                { merge: true },
              )
              .catch(() => {});

            return {
              status: 200,
              result: {
                ok: true,
                replied: true,
                messageId: aiMsgId,
                replyMode: 'deposit_account',
                depositGameId: txResult.gameId,
                matchedRuleTitle: txResult.matchedTitle,
                latencyMs: Date.now() - startedAt,
              },
            };
          }

          const aiMsgId = await writeDepositChatMessage(txResult.text);
          return {
            status: 200,
            result: {
              ok: true,
              replied: true,
              messageId: aiMsgId,
              replyMode: 'deposit_account',
              depositGameId: txResult.gameId,
              matchedRuleTitle: txResult.matchedTitle,
              latencyMs: Date.now() - startedAt,
            },
          };
        }
      }
    }

    // Check if the player's message matches any enabled training rule (instant or AI guidance)
    const matchedAnyRule = matchKeywordRule(latestPlayerText, config.rules);
    const instantCandidate = matchKeywordRule(latestPlayerText, config.rules, 'instant');
    const canUseRuleFallback = config.ruleFallbackEnabled && Boolean(matchedAnyRule);

    const nowMs = Date.now();
    const pauseWindowMs = config.adminPauseMinutes * 60 * 1000;
    const blockedByNewOnlyScope = config.replyScope === 'new_only' && lastHumanAdminMs !== null;
    const blockedByAdminPause =
      config.replyScope === 'all' &&
      pauseWindowMs > 0 &&
      lastHumanAdminMs !== null &&
      nowMs - lastHumanAdminMs < pauseWindowMs;

    // If paused/handed off and NO rule fallback applies, skip immediately
    if ((blockedByNewOnlyScope || blockedByAdminPause) && !canUseRuleFallback) {
      if (blockedByNewOnlyScope) {
        void markHandedOff(db, playerId);
      }
      return {
        status: 200,
        result: {
          ok: true,
          skipped: true,
          reason: 'HUMAN_ADMIN_ACTIVE',
        },
      };
    }

    const ai = getGeminiClient();
    if ((hasImageMessage || !instantCandidate) && !ai) {
      return {
        status: 503,
        result: {
          ok: false,
          code: 'AI_UNCONFIGURED',
          error: 'GEMINI_API_KEY is not configured on the server.',
        },
      };
    }

    const stateRef = db.collection('ai_agent_state').doc(playerId);
    const claim = await db.runTransaction<{
      claimed: boolean;
      isFallback?: boolean;
      reason?: string;
      replyNumber?: number;
    }>(async (tx) => {
      const snap = await tx.get(stateRef);
      const data = (snap.exists ? snap.data() || {} : {}) as AiAgentStateDoc;

      const handled = Array.isArray(data.handledMessageIds) ? data.handledMessageIds : [];
      if (handled.includes(messageId)) {
        return { claimed: false, reason: 'ALREADY_HANDLED' };
      }

      const lastReplyMs =
        messageTimestampToMs(data.lastReplyAt) ?? messageTimestampToMs(data.updatedAt);
      const adminRepliedSinceLastAi =
        lastHumanAdminMs !== null && lastReplyMs !== null && lastHumanAdminMs > lastReplyMs;
      const inactiveRoundExpired =
        lastReplyMs !== null && nowMs - lastReplyMs > ROUND_RESET_MS;

      const shouldResetRound =
        config.replyScope === 'all' &&
        (adminRepliedSinceLastAi || inactiveRoundExpired);

      const count = shouldResetRound
        ? 0
        : typeof data.replyCount === 'number'
          ? data.replyCount
          : 0;

      const normalAllowed =
        !blockedByNewOnlyScope &&
        !blockedByAdminPause &&
        !(config.replyScope === 'new_only' && data.handedOff === true) &&
        count < config.maxReplies;

      if (!normalAllowed) {
        if (!canUseRuleFallback) {
          return {
            claimed: false,
            reason:
              blockedByNewOnlyScope ||
              blockedByAdminPause ||
              (config.replyScope === 'new_only' && data.handedOff === true)
                ? 'HUMAN_ADMIN_ACTIVE'
                : 'LIMIT_REACHED',
          };
        }

        // Claim this messageId for delayed rule fallback without incrementing the normal 3-reply cap
        tx.set(
          stateRef,
          {
            playerId,
            handledMessageIds: [...handled, messageId].slice(-20),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        return { claimed: true, isFallback: true, replyNumber: count };
      }

      const nextCount = count + 1;
      tx.set(
        stateRef,
        {
          playerId,
          replyCount: nextCount,
          handledMessageIds: [...handled, messageId].slice(-20),
          handedOff: false,
          lastReplyAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      return { claimed: true, isFallback: false, replyNumber: nextCount };
    });

    if (!claim.claimed) {
      return {
        status: 200,
        result: {
          ok: true,
          skipped: true,
          reason: claim.reason || 'SKIPPED',
        },
      };
    }

    const isRuleFallback = Boolean(claim.isFallback);
    const replyNumber = claim.replyNumber || 1;

    // Delayed Rule Fallback: wait 5-7 seconds (configurable) to give live Admin first chance to reply
    if (isRuleFallback) {
      const waitMs = config.ruleFallbackDelaySeconds * 1000;
      await sleepMs(waitMs);

      const postWaitSnap = await convRef
        .collection('messages')
        .orderBy('createdAt', 'desc')
        .limit(8)
        .get()
        .catch(() => null);

      const anchorMs = createdMs ?? startedAt;
      const alreadyRepliedAfterPlayerMsg = Boolean(
        postWaitSnap?.docs.some((doc) => {
          const d = doc.data();
          if (d.sender !== 'admin') return false;
          const ms = messageTimestampToMs(d.createdAt);
          return ms !== null && ms >= anchorMs;
        }),
      );

      if (alreadyRepliedAfterPlayerMsg) {
        return {
          status: 200,
          result: {
            ok: true,
            skipped: true,
            reason: 'ADMIN_REPLIED_IN_TIME',
          },
        };
      }
    }

    const transcript = buildConversationTranscript(historySnap.docs.slice(0, 10));
    const imageAttachment = hasImageMessage
      ? await loadImageAttachmentForAi(db, msgData)
      : null;

    let generated: {
      replyText: string;
      replyMode: 'instant' | 'ai';
      matchedRuleTitle?: string;
      inspection?: PaymentScreenshotInspection | null;
    };

    try {
      generated = await generateReplyFromConfig(
        ai as GoogleGenAI,
        config,
        replyNumber,
        latestPlayerText,
        transcript,
        groundingContext,
        isRuleFallback,
        {
          hasImageMessage,
          imageAttachment,
        },
      );
      if (!generated.replyText) {
        await rollbackClaimedSlot(db, playerId, messageId, !isRuleFallback);
        return {
          status: 502,
          result: {
            ok: false,
            code: 'AI_EMPTY_OUTPUT',
            error: 'AI model returned an empty reply.',
          },
        };
      }
    } catch (err) {
      await rollbackClaimedSlot(db, playerId, messageId, !isRuleFallback);
      const classified = classifyGeminiError(err);
      return {
        status: classified.status,
        result: {
          ok: false,
          code: classified.code,
          error: classified.error,
        },
      };
    }

    // Silent Admin-only payment risk & duplicate check (NEVER mentioned to the player!)
    if (hasImageMessage && imageAttachment && generated.inspection?.isPaymentScreenshot) {
      const convData = convSnap.data() || {};
      const playerName =
        typeof convData.displayName === 'string' && convData.displayName.trim()
          ? convData.displayName.trim().slice(0, 40)
          : 'MILON Player';
      const duplicate = await checkAndRecordImageHash(
        db,
        imageAttachment.data,
        playerId,
        messageId,
      );
      void saveAdminPaymentAlertIfFlagged(db, {
        playerId,
        playerName,
        messageId,
        inspection: generated.inspection,
        duplicate,
        requestOrigin,
      }).catch(() => {});
    }

    // Re-check right before writing in case a human Admin replied while Gemini was thinking
    if (generated.replyMode === 'ai' && (isRuleFallback || config.replyScope === 'new_only' || pauseWindowMs > 0)) {
      const checkSnap = await convRef
        .collection('messages')
        .orderBy('createdAt', 'desc')
        .limit(6)
        .get()
        .catch(() => null);
      const anchorMs = createdMs ?? startedAt;
      const adminTookOver = Boolean(
        checkSnap?.docs.some((doc) => {
          const d = doc.data();
          if (d.sender !== 'admin') return false;
          if (isRuleFallback) {
            const ms = messageTimestampToMs(d.createdAt);
            return ms !== null && ms >= anchorMs;
          }
          if (d.platformContext === AI_AGENT_CONTEXT) return false;
          if (config.replyScope === 'new_only') return true;
          const ms = messageTimestampToMs(d.createdAt);
          return ms !== null && Date.now() - ms < pauseWindowMs;
        }),
      );
      if (adminTookOver) {
        if (!isRuleFallback && config.replyScope === 'new_only') {
          await markHandedOff(db, playerId);
        }
        return {
          status: 200,
          result: {
            ok: true,
            skipped: true,
            reason: isRuleFallback ? 'ADMIN_REPLIED_IN_TIME' : 'HUMAN_ADMIN_ACTIVE',
          },
        };
      }
    }

    const aiMsgId = `ai_${crypto.randomBytes(8).toString('hex')}`;
    const aiMsgRef = convRef.collection('messages').doc(aiMsgId);
    const preview = generated.replyText.slice(0, 160);

    const batch = db.batch();
    batch.set(aiMsgRef, {
      id: aiMsgId,
      playerId,
      sender: 'admin',
      text: generated.replyText,
      messageType: 'text',
      attachmentId: '',
      attachmentUrl: '',
      attachmentName: '',
      attachmentMime: '',
      attachmentSize: 0,
      platformContext: AI_AGENT_CONTEXT,
      isPinned: false,
      pinnedAt: null,
      pinnedBy: null,
      isEdited: false,
      editedAt: null,
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.update(convRef, {
      lastMessagePreview: preview,
      lastMessageAt: FieldValue.serverTimestamp(),
      lastMessageSender: 'admin',
      unreadByPlayer: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    // Non-blocking push delivery if the player already minimized/closed the site
    void dispatchPlayerPushForServerMessage(playerId, aiMsgId, requestOrigin).catch(() => {});

    return {
      status: 200,
      result: {
        ok: true,
        replied: true,
        replyNumber,
        messageId: aiMsgId,
        replyMode: generated.replyMode,
        matchedRuleTitle: generated.matchedRuleTitle,
        reason: isRuleFallback ? 'RULE_FALLBACK_AFTER_WAIT' : undefined,
        latencyMs: Date.now() - startedAt,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 500,
      result: {
        ok: false,
        code: 'AI_AGENT_ERROR',
        error: message
          .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+/g, '[redacted-email]')
          .slice(0, 260),
      },
    };
  }
}

async function verifyChatAdminRequest(
  authHeader: string | undefined,
): Promise<
  | { ok: true; db: Firestore; email: string }
  | { ok: false; status: number; code: string; error: string }
> {
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);
  const idToken = bearerMatch?.[1]?.trim();
  if (!idToken) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', error: 'Missing Admin Bearer token.' };
  }

  try {
    const { app, db } = getAdminServices();
    const decoded = await getAuth(app).verifyIdToken(idToken);
    if (!decoded.email_verified || !decoded.email) {
      return { ok: false, status: 403, code: 'FORBIDDEN', error: 'Verified admin email is required.' };
    }
    const allowed = await isAuthorizedChatAdmin(db, decoded.email);
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        error: 'Admin does not have Live Chat permission.',
      };
    }
    return { ok: true, db, email: decoded.email.toLowerCase() };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      error: message.slice(0, 200),
    };
  }
}

export async function handleGetAiTrainingConfig(
  authHeader: string | undefined,
): Promise<{ status: number; result: Record<string, unknown> }> {
  const auth = await verifyChatAdminRequest(authHeader);
  if (!auth.ok) {
    return { status: auth.status, result: { ok: false, code: auth.code, error: auth.error } };
  }

  cachedTrainingConfig = null;
  const config = await loadAiTrainingConfig(auth.db);
  return {
    status: 200,
    result: {
      ok: true,
      config,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
  };
}

export async function handleSaveAiTrainingConfig(
  authHeader: string | undefined,
  body: unknown,
): Promise<{ status: number; result: Record<string, unknown> }> {
  const auth = await verifyChatAdminRequest(authHeader);
  if (!auth.ok) {
    return { status: auth.status, result: { ok: false, code: auth.code, error: auth.error } };
  }

  const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const rawConfig = payload.config ?? payload;
  const clean = sanitizeTrainingConfig(rawConfig);

  try {
    const nowIso = new Date().toISOString();
    const configRef = auth.db.collection(CONFIG_DOC_PATH[0]).doc(CONFIG_DOC_PATH[1]);

    // Permanently enforce that once a Free Play OR Deposit account has been sent, it can NEVER become available again
    const mergeLockedPool = async (
      tx: FirebaseFirestore.Transaction,
      existingRaw: unknown,
      incomingGames: AiFreeplayGame[],
      hashCollection: string,
    ): Promise<AiFreeplayGame[]> => {
      const existingGames = sanitizeFreeplayGames(existingRaw);
      const existingAccMap = new Map<string, AiFreeplayAccount>();
      for (const g of existingGames) {
        for (const a of g.accounts) {
          existingAccMap.set(`${g.id}::${a.id}`, a);
        }
      }

      const hashToCheck = new Set<string>();
      for (const g of incomingGames) {
        for (const a of g.accounts) {
          if (a.message?.trim()) {
            hashToCheck.add(hashFreeplayAccountMessage(a.message));
          }
        }
      }
      const hashArray = [...hashToCheck];
      const lockedByHash = new Map<string, { claimedByPlayerId: string; claimedAt: string }>();
      const CHUNK = 100;
      for (let i = 0; i < hashArray.length; i += CHUNK) {
        const refs = hashArray
          .slice(i, i + CHUNK)
          .map((h) => auth.db.collection(hashCollection).doc(h));
        if (refs.length === 0) continue;
        const snaps = await tx.getAll(...refs);
        for (const snap of snaps) {
          if (!snap.exists) continue;
          const d = snap.data() || {};
          const atMs = messageTimestampToMs(d.claimedAt);
          lockedByHash.set(snap.id, {
            claimedByPlayerId: String(d.claimedByPlayerId || 'previously_sent'),
            claimedAt: atMs ? new Date(atMs).toISOString() : nowIso,
          });
        }
      }

      return incomingGames.map((g) => ({
        ...g,
        accounts: g.accounts.map((a) => {
          const key = `${g.id}::${a.id}`;
          const prev = existingAccMap.get(key);
          if (prev && prev.used) {
            return {
              ...prev,
              used: true,
              claimedByPlayerId: prev.claimedByPlayerId,
              claimedAt: prev.claimedAt,
            };
          }
          const accHash = a.message?.trim() ? hashFreeplayAccountMessage(a.message) : '';
          const locked = accHash ? lockedByHash.get(accHash) : undefined;
          if (locked) {
            return {
              ...a,
              used: true,
              claimedByPlayerId: locked.claimedByPlayerId,
              claimedAt: locked.claimedAt,
            };
          }
          return a;
        }),
      }));
    };

    const { mergedFreeplayGames, mergedDepositGames } = await auth.db.runTransaction<{
      mergedFreeplayGames: AiFreeplayGame[];
      mergedDepositGames: AiFreeplayGame[];
    }>(async (tx) => {
      const existingSnap = await tx.get(configRef);
      const existingData = existingSnap.exists ? existingSnap.data() || {} : {};
      const [finalFreeplayGames, finalDepositGames] = await Promise.all([
        mergeLockedPool(tx, existingData.freeplayGames, clean.freeplayGames, FREEPLAY_USED_HASHES_COLLECTION),
        mergeLockedPool(tx, existingData.depositGames, clean.depositGames, DEPOSIT_USED_HASHES_COLLECTION),
      ]);

      tx.set(configRef, {
        enabled: clean.enabled,
        replyScope: clean.replyScope,
        adminPauseMinutes: clean.adminPauseMinutes,
        englishOnly: clean.englishOnly,
        ruleFallbackEnabled: clean.ruleFallbackEnabled,
        ruleFallbackDelaySeconds: clean.ruleFallbackDelaySeconds,
        maxReplies: clean.maxReplies,
        model: clean.model,
        customInstructions: clean.customInstructions,
        handoffMessage: clean.handoffMessage,
        rules: clean.rules,
        paymentMethods: clean.paymentMethods,
        freeplayEnabled: clean.freeplayEnabled,
        freeplayIntroMessage: clean.freeplayIntroMessage,
        freeplayGames: finalFreeplayGames,
        depositEnabled: clean.depositEnabled,
        depositIntroMessage: clean.depositIntroMessage,
        depositGames: finalDepositGames,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: auth.email,
      });
      return {
        mergedFreeplayGames: finalFreeplayGames,
        mergedDepositGames: finalDepositGames,
      };
    });

    const savedConfig: AiTrainingConfig = {
      ...clean,
      freeplayGames: mergedFreeplayGames,
      depositGames: mergedDepositGames,
      updatedAt: nowIso,
      updatedBy: auth.email,
    };
    cachedTrainingConfig = {
      value: savedConfig,
      expiresAt: Date.now() + TRAINING_CACHE_TTL_MS,
    };

    return {
      status: 200,
      result: {
        ok: true,
        config: savedConfig,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 500,
      result: {
        ok: false,
        code: 'TRAINING_SAVE_ERROR',
        error: message.slice(0, 220),
      },
    };
  }
}

export async function handleTestAiTrainingReply(
  authHeader: string | undefined,
  body: unknown,
): Promise<{ status: number; result: Record<string, unknown> }> {
  const auth = await verifyChatAdminRequest(authHeader);
  if (!auth.ok) {
    return { status: auth.status, result: { ok: false, code: auth.code, error: auth.error } };
  }

  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const sampleMessage =
    typeof input.message === 'string' ? input.message.trim().slice(0, 600) : '';
  if (!sampleMessage) {
    return {
      status: 400,
      result: { ok: false, code: 'EMPTY_MESSAGE', error: 'Enter a sample player message to test.' },
    };
  }

  const replyNumberRaw = Number(input.replyNumber);
  const config = input.draftConfig
    ? sanitizeTrainingConfig(input.draftConfig)
    : await loadAiTrainingConfig(auth.db);
  const replyNumber = Number.isFinite(replyNumberRaw)
    ? Math.min(config.maxReplies, Math.max(1, Math.round(replyNumberRaw)))
    : 1;

  const startedAt = Date.now();
  const paymentMatch = matchPaymentMethodRequest(sampleMessage, config.paymentMethods);
  if (paymentMatch) {
    return {
      status: 200,
      result: {
        ok: true,
        reply: paymentMatch.text,
        mode: 'payment_method',
        paymentMethodId: paymentMatch.methodId,
        matchedRuleTitle: paymentMatch.configured
          ? `Payment Method: ${paymentMatch.methodId.toUpperCase()}`
          : `Payment Method Not Configured: ${paymentMatch.methodId.toUpperCase()}`,
        attachmentId: paymentMatch.attachment?.attachmentId || '',
        attachmentUrl: paymentMatch.attachment?.attachmentUrl || '',
        attachmentName: paymentMatch.attachment?.attachmentName || '',
        model: 'instant-payment-method',
        latencyMs: Date.now() - startedAt,
      },
    };
  }

  // Live preview for Free Play list / game selection (NEVER consumes an account!)
  const fpIntent = detectFreeplayIntent(
    sampleMessage,
    config,
    input.simulateAwaitingFreeplay === true,
    getAvailableFreeplayGames(config.freeplayGames).map((g) => g.id),
  );
  if (fpIntent.kind !== 'none') {
    const available = getAvailableFreeplayGames(config.freeplayGames);
    if (fpIntent.kind === 'list') {
      return {
        status: 200,
        result: {
          ok: true,
          reply: formatFreeplayGamesListMessage(available, config.freeplayIntroMessage),
          mode: 'freeplay',
          matchedRuleTitle: `Free Play Games List (${available.length} available)`,
          model: 'instant-freeplay',
          latencyMs: Date.now() - startedAt,
        },
      };
    }
    const target = fpIntent.game;
    const nextAcc = target.accounts.find((a) => !a.used && Boolean(a.message?.trim()));
    if (!nextAcc) {
      return {
        status: 200,
        result: {
          ok: true,
          reply: `Sorry, free play accounts for ${target.name} are temporarily out of stock right now.`,
          mode: 'freeplay',
          matchedRuleTitle: `Free Play Out of Stock: ${target.name}`,
          model: 'instant-freeplay',
          latencyMs: Date.now() - startedAt,
        },
      };
    }
    return {
      status: 200,
      result: {
        ok: true,
        reply: formatFreeplayAccountMessage(
          target.name,
          nextAcc,
          target.gameLink,
          target.welcomeMessage,
          false,
        ),
        mode: 'freeplay',
        matchedRuleTitle: `Free Play Preview: ${target.name} (Account NOT consumed)`,
        model: 'instant-freeplay',
        latencyMs: Date.now() - startedAt,
      },
    };
  }

  // Live preview for Deposit / New Game account list or account message (NEVER consumes an account!)
  const depIntent = detectDepositAccountIntent(
    sampleMessage,
    config,
    input.simulateAwaitingDeposit === true,
    getAvailableFreeplayGames(config.depositGames).map((g) => g.id),
  );
  if (depIntent.kind !== 'none') {
    const available = getAvailableFreeplayGames(config.depositGames);
    if (depIntent.kind === 'list') {
      return {
        status: 200,
        result: {
          ok: true,
          reply: formatDepositGamesListMessage(available, config.depositIntroMessage),
          mode: 'deposit_account',
          matchedRuleTitle: `Deposit Games List (${available.length} available)`,
          model: 'instant-deposit-account',
          latencyMs: Date.now() - startedAt,
        },
      };
    }
    const target = depIntent.game;
    const nextAcc = target.accounts.find((a) => !a.used && Boolean(a.message?.trim()));
    if (!nextAcc) {
      return {
        status: 200,
        result: {
          ok: true,
          reply: `Sorry, deposit accounts for ${target.name} are temporarily out of stock right now.`,
          mode: 'deposit_account',
          matchedRuleTitle: `Deposit Account Out of Stock: ${target.name}`,
          model: 'instant-deposit-account',
          latencyMs: Date.now() - startedAt,
        },
      };
    }
    return {
      status: 200,
      result: {
        ok: true,
        reply: formatFreeplayAccountMessage(
          target.name,
          nextAcc,
          target.gameLink,
          target.welcomeMessage,
          false,
        ),
        mode: 'deposit_account',
        matchedRuleTitle: `Deposit Account Preview: ${target.name} (Account NOT consumed)`,
        model: 'instant-deposit-account',
        latencyMs: Date.now() - startedAt,
      },
    };
  }

  const ai = getGeminiClient();
  const instantCandidate = matchKeywordRule(sampleMessage, config.rules, 'instant');
  if (!instantCandidate && !ai) {
    return {
      status: 503,
      result: {
        ok: false,
        code: 'AI_UNCONFIGURED',
        error: 'GEMINI_API_KEY is not configured on the server.',
      },
    };
  }
  try {
    const groundingContext = await loadHubGroundingContext(auth.db);
    const generated = await generateReplyFromConfig(
      ai as GoogleGenAI,
      config,
      replyNumber,
      sampleMessage,
      `Player: ${sampleMessage}`,
      groundingContext,
    );
    return {
      status: 200,
      result: {
        ok: true,
        reply: generated.replyText,
        mode: generated.replyMode,
        matchedRuleTitle: generated.matchedRuleTitle || null,
        model: generated.replyMode === 'instant' ? 'instant-rule' : config.model,
        latencyMs: Date.now() - startedAt,
      },
    };
  } catch (err) {
    const classified = classifyGeminiError(err);
    return {
      status: classified.status,
      result: {
        ok: false,
        code: classified.code,
        error: classified.error,
      },
    };
  }
}

export async function handleGetPaymentAlerts(
  authHeader: string | undefined,
): Promise<{ status: number; result: Record<string, unknown> }> {
  const auth = await verifyChatAdminRequest(authHeader);
  if (!auth.ok) {
    return { status: auth.status, result: { ok: false, code: auth.code, error: auth.error } };
  }

  try {
    const snap = await auth.db
      .collection('ai_payment_alerts')
      .where('dismissed', '==', false)
      .limit(40)
      .get();

    const alerts = snap.docs
      .map((d) => {
        const data = d.data() || {};
        const createdMs = messageTimestampToMs(data.createdAt);
        return {
          id: d.id,
          playerId: String(data.playerId || ''),
          playerName: String(data.playerName || 'MILON Player'),
          messageId: String(data.messageId || ''),
          paymentApp: String(data.paymentApp || 'other'),
          detectedAmount: String(data.detectedAmount || ''),
          detectedDateText: String(data.detectedDateText || ''),
          isDuplicate: Boolean(data.isDuplicate),
          duplicateSamePlayer: Boolean(data.duplicateSamePlayer),
          isOldDate: Boolean(data.isOldDate),
          isPossibleEdit: Boolean(data.isPossibleEdit),
          reasons: Array.isArray(data.reasons) ? data.reasons.slice(0, 5) : [],
          adminNote: String(data.adminNote || ''),
          createdAt: createdMs ? new Date(createdMs).toISOString() : null,
        };
      })
      .sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });

    return {
      status: 200,
      result: { ok: true, alerts },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 500,
      result: { ok: false, code: 'ALERTS_FETCH_ERROR', error: message.slice(0, 220) },
    };
  }
}

export async function handleDismissPaymentAlert(
  authHeader: string | undefined,
  body: unknown,
): Promise<{ status: number; result: Record<string, unknown> }> {
  const auth = await verifyChatAdminRequest(authHeader);
  if (!auth.ok) {
    return { status: auth.status, result: { ok: false, code: auth.code, error: auth.error } };
  }

  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const alertId = typeof input.alertId === 'string' ? input.alertId.trim() : '';
  if (!/^palert_[a-zA-Z0-9_-]{8,48}$/.test(alertId)) {
    return {
      status: 400,
      result: { ok: false, code: 'INVALID_ALERT_ID', error: 'Valid alertId is required.' },
    };
  }

  try {
    await auth.db.collection('ai_payment_alerts').doc(alertId).set(
      {
        dismissed: true,
        dismissedBy: auth.email,
        dismissedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    return { status: 200, result: { ok: true, alertId } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 500,
      result: { ok: false, code: 'ALERT_DISMISS_ERROR', error: message.slice(0, 220) },
    };
  }
}
