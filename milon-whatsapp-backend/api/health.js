import { getFirebaseEnvSummary, getSupportDb } from '../lib/firebase.js';
import { getWhatsAppEnvSummary } from '../lib/whatsapp.js';
import { getAllowedAdmins } from '../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }

  const firebaseEnv = getFirebaseEnvSummary();
  const whatsappEnv = getWhatsAppEnvSummary();
  const bridgeConfigured = Boolean(process.env.BRIDGE_SHARED_SECRET?.trim());

  let firestoreStatus = { connected: false, error: null };
  let activeAdminCount = 0;

  if (firebaseEnv.configured) {
    try {
      const db = getSupportDb();
      await db.collection('_health').doc('ping').get();
      const admins = await getAllowedAdmins(db);
      activeAdminCount = admins.length;
      firestoreStatus = { connected: true, error: null };
    } catch (err) {
      firestoreStatus = {
        connected: false,
        error: err instanceof Error ? err.message : 'Unable to connect to Firestore.',
      };
    }
  } else {
    firestoreStatus = {
      connected: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured.',
    };
  }

  const ok =
    firebaseEnv.configured &&
    firestoreStatus.connected &&
    whatsappEnv.configured &&
    bridgeConfigured;

  return res.status(ok ? 200 : 200).json({
    ok,
    service: 'milon-whatsapp-backend',
    firebase: {
      ...firebaseEnv,
      ...firestoreStatus,
    },
    whatsapp: whatsappEnv,
    bridge: {
      configured: bridgeConfigured,
    },
    admins: {
      activeCount: activeAdminCount,
    },
    timestamp: new Date().toISOString(),
  });
}
