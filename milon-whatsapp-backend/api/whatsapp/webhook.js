import { FieldValue } from 'firebase-admin/firestore';
import { getSupportDb } from '../../lib/firebase.js';
import {
  getAllowedAdmins,
  readRawBody,
  sanitizeText,
  timingSafeEqualStr,
} from '../../lib/security.js';
import {
  normalizePhone,
  sendWhatsAppReaction,
  sendWhatsAppText,
  verifyMetaSignature,
} from '../../lib/whatsapp.js';

// Keep raw bytes intact so X-Hub-Signature-256 HMAC verification succeeds on Vercel
export const config = {
  api: {
    bodyParser: false,
  },
};

const REFRESH_KEYWORDS = new Set(['hi', 'hello', 'hey', 'active', 'start', 'ok', 'online']);

async function claimWebhookEvent(db, eventId, meta) {
  const safeId = String(eventId || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  if (!safeId) return false;
  const ref = db.collection('webhook_events').doc(safeId);
  try {
    await ref.create({
      eventId: safeId,
      type: meta.type || 'message',
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  } catch (err) {
    // Firestore ALREADY_EXISTS (code 6) means this webhook delivery is a duplicate retry
    if (err && (err.code === 6 || String(err.message || '').includes('ALREADY_EXISTS'))) {
      return false;
    }
    throw err;
  }
}

async function handleDeliveryStatuses(db, statuses) {
  for (const st of statuses) {
    const metaMessageId = typeof st?.id === 'string' ? st.id.trim() : '';
    const statusValue = typeof st?.status === 'string' ? st.status.trim() : '';
    if (!metaMessageId || !statusValue) continue;

    try {
      const mapRef = db.collection('whatsapp_message_map').doc(metaMessageId);
      const mapSnap = await mapRef.get();
      if (!mapSnap.exists) continue;

      const mapData = mapSnap.data() || {};
      const errMsg = st?.errors?.[0]?.title || st?.errors?.[0]?.message || '';

      await mapRef.update({
        deliveryStatus: statusValue,
        deliveryError: errMsg ? sanitizeText(errMsg, 300) : '',
        deliveryUpdatedAt: FieldValue.serverTimestamp(),
      });

      if (mapData.localMessageId) {
        await db
          .collection('messages')
          .doc(mapData.localMessageId)
          .update({
            whatsappDeliveryStatus: statusValue,
            updatedAt: FieldValue.serverTimestamp(),
          })
          .catch(() => {});
      }
    } catch {
      // Non-fatal status tracking error
    }
  }
}

async function handleIncomingMessage(db, msg, allowedAdmins) {
  const metaMessageId = typeof msg?.id === 'string' ? msg.id.trim() : '';
  const senderPhone = normalizePhone(msg?.from);
  if (!metaMessageId || !senderPhone) return;

  // Deduplicate Meta webhook retries
  const isNew = await claimWebhookEvent(db, metaMessageId, { type: 'inbound_message' });
  if (!isNew) return;

  // Strictly reject anyone not in the approved admin allowlist
  const admin = allowedAdmins.find((a) => a.phone === senderPhone);
  if (!admin) {
    await db
      .collection('system_logs')
      .add({
        level: 'warn',
        event: 'unauthorized_whatsapp_sender',
        metaMessageId,
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => {});
    return;
  }

  // Refresh this admin's 24-hour WhatsApp customer service window
  await db
    .collection('admins')
    .doc(senderPhone)
    .set(
      {
        phone: senderPhone,
        name: admin.name,
        active: true,
        lastInboundAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

  // Extract message text (Phase 1 focuses on text replies)
  const msgType = typeof msg?.type === 'string' ? msg.type : 'unknown';
  const rawText = msgType === 'text' ? sanitizeText(msg?.text?.body, 2000) : '';

  if (msgType !== 'text' || !rawText) {
    await sendWhatsAppText({
      to: senderPhone,
      body: 'Only text swipe-replies are supported right now. Please swipe-reply with text on a player message.',
    });
    return;
  }

  // Check if the admin swipe-replied to a specific player notification
  const replyToMetaId = typeof msg?.context?.id === 'string' ? msg.context.id.trim() : '';

  if (!replyToMetaId) {
    if (REFRESH_KEYWORDS.has(rawText.toLowerCase())) {
      await sendWhatsAppText({
        to: senderPhone,
        body: 'MILON Support alerts are ACTIVE (24-hour instant window refreshed). Swipe-reply on any player message to send your answer directly to the website Live Chat.',
      });
    } else {
      await sendWhatsAppText({
        to: senderPhone,
        body: 'To prevent sending a reply to the wrong player, please swipe-reply directly on that player’s notification message.',
      });
    }
    return;
  }

  // Match the swiped message back to the exact player
  const mapSnap = await db.collection('whatsapp_message_map').doc(replyToMetaId).get();
  if (!mapSnap.exists) {
    await sendWhatsAppText({
      to: senderPhone,
      body: 'Could not find the player for that message (it may be expired or not a player alert). Please swipe-reply on a recent player message.',
    });
    return;
  }

  const mapData = mapSnap.data() || {};
  const playerId = typeof mapData.playerId === 'string' ? mapData.playerId : '';
  const playerName = typeof mapData.playerName === 'string' ? mapData.playerName : 'Player';
  if (!playerId) {
    return;
  }

  // Save the admin reply into Firestore (players read replies without ever seeing adminPhone!)
  const replyRef = db.collection('messages').doc();
  const batch = db.batch();

  batch.set(replyRef, {
    id: replyRef.id,
    playerId,
    sender: 'admin',
    text: rawText,
    adminName: admin.name || 'Support Admin',
    adminPhone: senderPhone, // Server-only internal audit; stripped in /api/bridge/replies
    metaMessageId,
    replyToMetaMessageId: replyToMetaId,
    status: 'sent_to_web',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  batch.set(
    db.collection('conversations').doc(playerId),
    {
      playerId,
      playerName,
      lastMessagePreview: rawText.slice(0, 140),
      lastMessageSender: 'admin',
      lastMessageAt: FieldValue.serverTimestamp(),
      lastAdminName: admin.name || 'Support Admin',
      status: 'open',
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  await batch.commit();

  // Confirm to admin with a clean ✅ reaction (non-fatal)
  await sendWhatsAppReaction({
    to: senderPhone,
    messageId: metaMessageId,
    emoji: '✅',
  }).catch(() => {});
}

export default async function handler(req, res) {
  // ---------------------------------------------------------------------------
  // GET: Meta Webhook Verification Challenge
  // ---------------------------------------------------------------------------
  if (req.method === 'GET') {
    const mode = req.query?.['hub.mode'];
    const token = req.query?.['hub.verify_token'];
    const challenge = req.query?.['hub.challenge'];
    const expectedToken = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

    if (!expectedToken) {
      return res.status(503).send('WHATSAPP_VERIFY_TOKEN is not configured.');
    }
    if (mode === 'subscribe' && timingSafeEqualStr(String(token || ''), expectedToken)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(String(challenge || ''));
    }
    return res.status(403).send('Forbidden');
  }

  // ---------------------------------------------------------------------------
  // POST: Incoming WhatsApp Events (Admin Swipe-Replies & Delivery Statuses)
  // ---------------------------------------------------------------------------
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }

  const appSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
  if (!appSecret) {
    return res.status(503).json({ ok: false, error: 'WHATSAPP_APP_SECRET is not configured.' });
  }

  let rawBody;
  try {
    rawBody = await readRawBody(req, 128 * 1024);
  } catch {
    return res.status(413).json({ ok: false, error: 'Payload too large.' });
  }

  const signature = req.headers['x-hub-signature-256'];
  if (!verifyMetaSignature(rawBody, String(signature || ''), appSecret)) {
    return res.status(401).json({ ok: false, error: 'Invalid webhook signature.' });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
  }

  if (payload?.object !== 'whatsapp_business_account') {
    return res.status(200).json({ ok: true, ignored: true });
  }

  try {
    const db = getSupportDb();
    const allowedAdmins = await getAllowedAdmins(db);

    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        if (change?.field !== 'messages') continue;
        const value = change?.value || {};

        if (Array.isArray(value.statuses) && value.statuses.length > 0) {
          await handleDeliveryStatuses(db, value.statuses);
        }
        if (Array.isArray(value.messages) && value.messages.length > 0) {
          for (const msg of value.messages) {
            await handleIncomingMessage(db, msg, allowedAdmins);
          }
        }
      }
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('WhatsApp webhook error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ ok: false, error: 'Webhook processing error.' });
  }
}
