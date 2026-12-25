import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { dispatchPlayerPushForServerMessage, getAdminServices } from './pushServer.js';

export const AI_AGENT_CONTEXT = 'MILON AI Assistant';
export const MAX_AI_REPLIES = 3;
const AI_MODEL = 'gemini-helium';
const FRESH_MESSAGE_WINDOW_MS = 5 * 60 * 1000;
const PLAYER_ID_REGEX = /^milon_[a-zA-Z0-9]{18,48}$/;
const MESSAGE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export interface AiReplyResult {
  ok: boolean;
  replied?: boolean;
  skipped?: boolean;
  reason?: string;
  replyNumber?: number;
  messageId?: string;
  code?: string;
  error?: string;
}

interface AiAgentStateDoc {
  playerId?: string;
  replyCount?: number;
  handledMessageIds?: string[];
  handedOff?: boolean;
}

let cachedAiClient: GoogleGenAI | null = null;
let cachedAiKey: string | null = null;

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

async function hasHumanAdminReplied(db: Firestore, playerId: string): Promise<boolean> {
  const recentSnap = await db
    .collection('conversations')
    .doc(playerId)
    .collection('messages')
    .orderBy('createdAt', 'desc')
    .limit(30)
    .get();

  return recentSnap.docs.some((doc) => {
    const data = doc.data();
    return data.sender === 'admin' && data.platformContext !== AI_AGENT_CONTEXT;
  });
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
      tx.set(
        stateRef,
        {
          playerId,
          replyCount: Math.max(0, currentCount - 1),
          handledMessageIds: nextHandled,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    })
    .catch(() => {});
}

async function loadHubGroundingContext(db: Firestore): Promise<string> {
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

  return lines.join('\n');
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

    lines.push(`${prefix}: ${content.slice(0, 800)}`);
  }

  return lines.join('\n');
}

function buildSystemInstruction(replyNumber: number, groundingContext: string): string {
  const isFinalReply = replyNumber >= MAX_AI_REPLIES;

  const parts = [
    'You are the friendly MILON Gaming Hub Live Chat AI Support Assistant.',
    'Always reply in the exact same language and style the player used (for example: Roman Urdu if they write in Roman Urdu, English if English, Urdu if Urdu).',
    'Keep every reply short, warm, and helpful — maximum 2 to 3 concise sentences.',
    'Never ask for passwords, card numbers, OTPs, CVVs, or private account credentials.',
    'Never claim that a deposit, bonus, account creation, or cashout has already been approved, sent, or credited — those require the live human Admin team.',
    'If the player asks for account creation, deposit, cashout, or sends a payment screenshot, acknowledge politely and note that the live Admin team will review and process it.',
  ];

  if (groundingContext) {
    parts.push(`Verified MILON Gaming Hub facts:\n${groundingContext}`);
  }

  if (isFinalReply) {
    parts.push(
      `This is your FINAL automatic reply (reply ${replyNumber} of ${MAX_AI_REPLIES}). Briefly answer the player's message and warmly let them know that a live human Admin support agent will take over from here and reply shortly.`,
    );
  } else {
    parts.push(
      `This is automatic reply ${replyNumber} of ${MAX_AI_REPLIES}. Answer briefly and invite the player to share any quick detail (like which game platform or what help they need) so our team can assist faster.`,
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

export async function handleAiAgentReply(
  body: unknown,
  requestOrigin?: string,
): Promise<{ status: number; result: AiReplyResult }> {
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

  const ai = getGeminiClient();
  if (!ai) {
    return {
      status: 503,
      result: {
        ok: false,
        code: 'AI_UNCONFIGURED',
        error: 'GEMINI_API_KEY is not configured on the server.',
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
    const [convSnap, msgSnap] = await Promise.all([convRef.get(), msgRef.get()]);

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

    if (await hasHumanAdminReplied(db, playerId)) {
      await markHandedOff(db, playerId);
      return {
        status: 200,
        result: {
          ok: true,
          skipped: true,
          reason: 'HUMAN_ADMIN_ACTIVE',
        },
      };
    }

    const stateRef = db.collection('ai_agent_state').doc(playerId);
    const claim = await db.runTransaction<{
      claimed: boolean;
      reason?: string;
      replyNumber?: number;
    }>(async (tx) => {
      const snap = await tx.get(stateRef);
      const data = (snap.exists ? snap.data() || {} : {}) as AiAgentStateDoc;

      if (data.handedOff === true) {
        return { claimed: false, reason: 'HUMAN_ADMIN_ACTIVE' };
      }

      const handled = Array.isArray(data.handledMessageIds) ? data.handledMessageIds : [];
      if (handled.includes(messageId)) {
        return { claimed: false, reason: 'ALREADY_HANDLED' };
      }

      const count = typeof data.replyCount === 'number' ? data.replyCount : 0;
      if (count >= MAX_AI_REPLIES) {
        return { claimed: false, reason: 'LIMIT_REACHED' };
      }

      const nextCount = count + 1;
      const nextHandled = [...handled, messageId].slice(-10);

      tx.set(
        stateRef,
        {
          playerId,
          replyCount: nextCount,
          handledMessageIds: nextHandled,
          handedOff: false,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      return { claimed: true, replyNumber: nextCount };
    });

    if (!claim.claimed || !claim.replyNumber) {
      return {
        status: 200,
        result: {
          ok: true,
          skipped: true,
          reason: claim.reason || 'SKIPPED',
        },
      };
    }

    const replyNumber = claim.replyNumber;

    let replyText = '';
    try {
      const [historySnap, groundingContext] = await Promise.all([
        convRef.collection('messages').orderBy('createdAt', 'desc').limit(12).get(),
        loadHubGroundingContext(db),
      ]);

      const transcript = buildConversationTranscript(historySnap.docs);
      const systemInstruction = buildSystemInstruction(replyNumber, groundingContext);

      const promptInput = transcript
        ? `Conversation history (most recent message last):\n${transcript}\n\nWrite the next concise MILON support reply to the player's latest message.`
        : 'The player just started a Live Chat message. Greet them warmly and ask how we can help.';

      const interaction = await ai.interactions.create({
        model: AI_MODEL,
        input: promptInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      replyText = (interaction.output_text ?? '').trim().slice(0, 1200);
      if (!replyText) {
        await rollbackClaimedSlot(db, playerId, messageId);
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
      await rollbackClaimedSlot(db, playerId, messageId);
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
    if (await hasHumanAdminReplied(db, playerId)) {
      await markHandedOff(db, playerId);
      return {
        status: 200,
        result: {
          ok: true,
          skipped: true,
          reason: 'HUMAN_ADMIN_ACTIVE',
        },
      };
    }

    const aiMsgId = `ai_${crypto.randomBytes(8).toString('hex')}`;
    const aiMsgRef = convRef.collection('messages').doc(aiMsgId);
    const preview = replyText.slice(0, 160);

    const batch = db.batch();
    batch.set(aiMsgRef, {
      id: aiMsgId,
      playerId,
      sender: 'admin',
      text: replyText,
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
