import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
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

export type AiModelOption = typeof DEFAULT_FAST_MODEL | typeof SMART_MODEL;
export type AiRuleMode = 'instant' | 'ai';
export type AiReplyScope = 'all' | 'new_only';

export interface AiTrainingRule {
  id: string;
  enabled: boolean;
  title: string;
  triggerKeywords: string;
  replyGuidance: string;
  mode: AiRuleMode;
}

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
};

export interface AiReplyResult {
  ok: boolean;
  replied?: boolean;
  skipped?: boolean;
  reason?: string;
  replyNumber?: number;
  messageId?: string;
  replyMode?: 'instant' | 'ai';
  matchedRuleTitle?: string;
  latencyMs?: number;
  code?: string;
  error?: string;
}

interface AiAgentStateDoc {
  playerId?: string;
  replyCount?: number;
  handledMessageIds?: string[];
  handedOff?: boolean;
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
      if (msgType === 'image') content = '[Player sent an image screenshot]';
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

function buildSystemInstruction(
  config: AiTrainingConfig,
  replyNumber: number,
  groundingContext: string,
  priorityAiRule: AiTrainingRule | null,
  isRuleFallback = false,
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

async function generateReplyFromConfig(
  ai: GoogleGenAI,
  config: AiTrainingConfig,
  replyNumber: number,
  latestPlayerText: string,
  transcript: string,
  groundingContext: string,
  isRuleFallback = false,
): Promise<{
  replyText: string;
  replyMode: 'instant' | 'ai';
  matchedRuleTitle?: string;
}> {
  // Fast path: exact/keyword Instant Reply rule (zero LLM latency!)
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

  // AI path: fast low-latency Gemini generation guided by Admin training rules
  const priorityAiRule = matchKeywordRule(latestPlayerText, config.rules, 'ai');
  const systemInstruction = buildSystemInstruction(
    config,
    replyNumber,
    groundingContext,
    priorityAiRule,
    isRuleFallback,
  );

  const promptInput = transcript
    ? `Recent chat:\n${transcript}\n\nWrite the short next reply to the player's latest message.`
    : `Player: ${latestPlayerText || 'Hello'}\n\nWrite the short next reply.`;

  const model: AiModelOption =
    config.model === SMART_MODEL ? SMART_MODEL : DEFAULT_FAST_MODEL;

  const interaction = await ai.interactions.create({
    model,
    input: promptInput,
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: 'minimal',
    },
    store: false,
  });

  const replyText = (interaction.output_text ?? '').trim().slice(0, 1200);
  return {
    replyText,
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

    let generated: {
      replyText: string;
      replyMode: 'instant' | 'ai';
      matchedRuleTitle?: string;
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
    await auth.db
      .collection(CONFIG_DOC_PATH[0])
      .doc(CONFIG_DOC_PATH[1])
      .set({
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
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: auth.email,
      });

    const savedConfig: AiTrainingConfig = {
      ...clean,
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

  const startedAt = Date.now();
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
