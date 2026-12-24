import { FieldValue } from 'firebase-admin/firestore';
import { getSupportDb } from '../../lib/firebase.js';
import {
  applyCors,
  checkRateLimit,
  getAllowedAdmins,
  isValidPlayerId,
  readJsonBody,
  sanitizeText,
  verifyBridgeSecret,
} from '../../lib/security.js';
import {
  isWithin24HourWindow,
  sendWhatsAppTemplate,
  sendWhatsAppText,
} from '../../lib/whatsapp.js';

export default async function handler(req, res) {
  if (applyCors(req, res, 'POST,OPTIONS')) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }

  const auth = verifyBridgeSecret(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  let body;
  try {
    body = await readJsonBody(req, 32 * 1024);
  } catch {
    return res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
  }

  const playerId = typeof body.playerId === 'string' ? body.playerId.trim() : '';
  const playerName = sanitizeText(body.playerName, 60) || 'Player';
  const text = sanitizeText(body.text, 2000);
  const clientMessageId = sanitizeText(body.clientMessageId, 80).replace(/[^a-zA-Z0-9_-]/g, '');

  if (!isValidPlayerId(playerId)) {
    return res.status(400).json({ ok: false, error: 'Invalid or missing playerId.' });
  }
  if (!text) {
    return res.status(400).json({ ok: false, error: 'Message text is required.' });
  }

  if (!checkRateLimit(`bridge_msg:${playerId}`, 30)) {
    return res.status(429).json({ ok: false, error: 'Too many messages. Please slow down.' });
  }

  try {
    const db = getSupportDb();

    // Prevent duplicate bridge forwards when client retries
    const docId = clientMessageId
      ? `plr_${playerId}_${clientMessageId}`.slice(0, 120)
      : db.collection('messages').doc().id;
    const msgRef = db.collection('messages').doc(docId);

    if (clientMessageId) {
      const existing = await msgRef.get();
      if (existing.exists) {
        return res.status(200).json({
          ok: true,
          deduplicated: true,
          messageId: docId,
          notifiedCount: 0,
        });
      }
    }

    const batch = db.batch();
    batch.set(msgRef, {
      id: docId,
      playerId,
      playerName,
      sender: 'player',
      text,
      status: 'received_from_web',
      whatsappDeliveryStatus: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.set(
      db.collection('conversations').doc(playerId),
      {
        playerId,
        playerName,
        lastMessagePreview: text.slice(0, 140),
        lastMessageSender: 'player',
        lastMessageAt: FieldValue.serverTimestamp(),
        status: 'open',
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    await batch.commit();

    const admins = await getAllowedAdmins(db);
    if (admins.length === 0) {
      await msgRef.update({ whatsappDeliveryStatus: 'no_active_admins' }).catch(() => {});
      return res.status(200).json({
        ok: true,
        messageId: docId,
        notifiedCount: 0,
        failedCount: 0,
        warning: 'No active admin WhatsApp numbers configured.',
      });
    }

    let notifiedCount = 0;
    let failedCount = 0;
    const warnings = [];

    for (const admin of admins) {
      const insideWindow = isWithin24HourWindow(admin.lastInboundAt);
      const formattedBody = `💬 ${playerName}\n${text}\n\n↩️ Swipe-reply to answer`;

      const sendRes = insideWindow
        ? await sendWhatsAppText({ to: admin.phone, body: formattedBody })
        : await sendWhatsAppTemplate({
            to: admin.phone,
            parameters: [playerName, text.slice(0, 500)],
          });

      if (sendRes.ok && sendRes.metaMessageId) {
        notifiedCount += 1;
        await db.collection('whatsapp_message_map').doc(sendRes.metaMessageId).set({
          metaMessageId: sendRes.metaMessageId,
          localMessageId: docId,
          playerId,
          playerName,
          adminPhone: admin.phone,
          deliveryMode: insideWindow ? 'text' : 'template',
          deliveryStatus: 'sent',
          createdAt: FieldValue.serverTimestamp(),
        });
      } else {
        failedCount += 1;
        const reason = insideWindow
          ? sendRes.error || 'Failed to send WhatsApp text alert.'
          : `${sendRes.error || 'Template send failed.'} (Send "Hi" from admin WhatsApp to the business number to open the 24h free window.)`;
        warnings.push(reason);

        await db
          .collection('system_logs')
          .add({
            level: 'error',
            event: 'whatsapp_alert_failed',
            playerId,
            messageId: docId,
            deliveryMode: insideWindow ? 'text' : 'template',
            errorCode: sendRes.errorCode || 'unknown',
            error: sanitizeText(reason, 400),
            createdAt: FieldValue.serverTimestamp(),
          })
          .catch(() => {});
      }
    }

    await msgRef
      .update({
        whatsappDeliveryStatus:
          notifiedCount > 0 ? (failedCount > 0 ? 'partial' : 'sent') : 'failed',
        updatedAt: FieldValue.serverTimestamp(),
      })
      .catch(() => {});

    // Never expose admin personal phone numbers in the HTTP response
    return res.status(200).json({
      ok: true,
      messageId: docId,
      notifiedCount,
      failedCount,
      ...(warnings.length > 0 ? { warnings } : {}),
    });
  } catch (err) {
    console.error('Bridge player-message error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ ok: false, error: 'Failed to process player message.' });
  }
}
