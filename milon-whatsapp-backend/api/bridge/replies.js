import { Timestamp } from 'firebase-admin/firestore';
import { getSupportDb } from '../../lib/firebase.js';
import {
  applyCors,
  checkRateLimit,
  isValidPlayerId,
  verifyBridgeSecret,
} from '../../lib/security.js';

export default async function handler(req, res) {
  if (applyCors(req, res, 'GET,OPTIONS')) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }

  const auth = verifyBridgeSecret(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const playerId = typeof req.query?.playerId === 'string' ? req.query.playerId.trim() : '';
  if (!isValidPlayerId(playerId)) {
    return res.status(400).json({ ok: false, error: 'Invalid or missing playerId.' });
  }

  if (!checkRateLimit(`bridge_replies:${playerId}`, 120)) {
    return res.status(429).json({ ok: false, error: 'Rate limit exceeded.' });
  }

  const afterRaw = typeof req.query?.after === 'string' ? req.query.after.trim() : '';
  let afterDate = null;
  if (afterRaw) {
    const parsed = new Date(afterRaw);
    if (!Number.isNaN(parsed.getTime())) {
      afterDate = parsed;
    }
  }

  try {
    const db = getSupportDb();
    let q = db
      .collection('messages')
      .where('playerId', '==', playerId)
      .where('sender', '==', 'admin');

    if (afterDate) {
      q = q.where('createdAt', '>', Timestamp.fromDate(afterDate));
    }

    const snap = await q.orderBy('createdAt', 'asc').limit(50).get();

    // Strip adminPhone strictly so players/website never see admin personal numbers
    const replies = snap.docs.map((docSnap) => {
      const data = docSnap.data() || {};
      const createdAt =
        data.createdAt && typeof data.createdAt.toDate === 'function'
          ? data.createdAt.toDate().toISOString()
          : null;
      return {
        id: docSnap.id,
        playerId: data.playerId || playerId,
        sender: 'admin',
        text: String(data.text || ''),
        adminName: String(data.adminName || 'Support Admin'),
        status: String(data.status || 'sent_to_web'),
        createdAt,
      };
    });

    return res.status(200).json({
      ok: true,
      playerId,
      replies,
    });
  } catch (err) {
    console.error('Bridge replies error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ ok: false, error: 'Failed to load replies.' });
  }
}
