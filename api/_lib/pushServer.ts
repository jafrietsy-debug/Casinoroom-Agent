import fs from 'fs';
import path from 'path';
import {
  applicationDefault,
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
} from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

interface AppletFirebaseConfig {
  projectId: string;
  firestoreDatabaseId?: string;
  webPushVapidKey?: string;
}

export interface PushDispatchResult {
  ok: boolean;
  sentCount: number;
  failedCount: number;
  removedInvalidCount: number;
  errorCodes?: string[];
  deduplicated?: boolean;
  code?: string;
  error?: string;
}

const OWNER_EMAIL = 'jafrietsy@gmail.com';
const PLAYER_ID_REGEX = /^milon_[a-zA-Z0-9]{18,48}$/;
const MESSAGE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

let cachedConfig: AppletFirebaseConfig | null = null;

const FALLBACK_PUBLIC_CONFIG: AppletFirebaseConfig = {
  projectId: 'gen-lang-client-0874034779',
  firestoreDatabaseId: 'ai-studio-2c6eb080-0bb0-411d-bf9b-3f68b6bc1a43',
  webPushVapidKey:
    'BMtgcYJOp_A7f_8MTPdfcswlQ5jzcUqCpkj7sl5fpaVQS9ylXctCYri2BuPbZnX7f4U-xGBzcWlB3jL1hPNxUG0',
};

function readAppletConfig(): AppletFirebaseConfig {
  if (cachedConfig) return cachedConfig;
  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../firebase-applet-config.json'),
  ];
  for (const configPath of candidatePaths) {
    try {
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, 'utf8');
        const parsed = JSON.parse(raw) as AppletFirebaseConfig;
        if (parsed.projectId) {
          cachedConfig = parsed;
          return parsed;
        }
      }
    } catch {
      // Try next path or public fallback
    }
  }
  cachedConfig = {
    projectId: process.env.FIREBASE_PROJECT_ID?.trim() || FALLBACK_PUBLIC_CONFIG.projectId,
    firestoreDatabaseId:
      process.env.FIREBASE_DATABASE_ID?.trim() || FALLBACK_PUBLIC_CONFIG.firestoreDatabaseId,
    webPushVapidKey:
      process.env.VITE_FIREBASE_VAPID_KEY?.trim() || FALLBACK_PUBLIC_CONFIG.webPushVapidKey,
  };
  return cachedConfig;
}

function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
}

function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
}

function parseServiceAccountFromEnv(): {
  projectId?: string;
  clientEmail: string;
  privateKey: string;
} | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    let decoded = rawJson;
    if (
      (decoded.startsWith("'") && decoded.endsWith("'")) ||
      (decoded.startsWith('"') && decoded.endsWith('"'))
    ) {
      try {
        const unquoted = JSON.parse(decoded);
        if (typeof unquoted === 'string') {
          decoded = unquoted.trim();
        }
      } catch {
        decoded = decoded.slice(1, -1).trim();
      }
    }
    if (!decoded.startsWith('{')) {
      decoded = Buffer.from(decoded, 'base64').toString('utf8').trim();
    }
    const parsed = JSON.parse(decoded) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    if (!parsed.client_email || !parsed.private_key) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing client_email or private_key.');
    }
    return {
      projectId: parsed.project_id,
      clientEmail: parsed.client_email.trim(),
      privateKey: normalizePrivateKey(parsed.private_key),
    };
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
  if (clientEmail && privateKey) {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID?.trim(),
      clientEmail,
      privateKey: normalizePrivateKey(privateKey),
    };
  }

  return null;
}

export function getPushConfigurationStatus(): {
  configured: boolean;
  credentialsPresent: boolean;
  mode: 'service_account' | 'adc' | 'unconfigured';
  projectId: string;
  vapidConfigured: boolean;
  saProjectMatches: boolean | null;
} {
  const cfg = readAppletConfig();
  const vapidConfigured = Boolean(
    cfg.webPushVapidKey?.trim() || process.env.VITE_FIREBASE_VAPID_KEY?.trim(),
  );
  try {
    const sa = parseServiceAccountFromEnv();
    if (sa) {
      return {
        configured: true,
        credentialsPresent: true,
        mode: 'service_account',
        projectId: cfg.projectId,
        vapidConfigured,
        saProjectMatches: sa.projectId ? sa.projectId === cfg.projectId : null,
      };
    }
  } catch {
    return {
      configured: false,
      credentialsPresent: false,
      mode: 'unconfigured',
      projectId: cfg.projectId,
      vapidConfigured,
      saProjectMatches: null,
    };
  }

  if (process.env.K_SERVICE || process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return {
      configured: true,
      credentialsPresent: true,
      mode: 'adc',
      projectId: cfg.projectId,
      vapidConfigured,
      saProjectMatches: null,
    };
  }

  return {
    configured: false,
    credentialsPresent: false,
    mode: 'unconfigured',
    projectId: cfg.projectId,
    vapidConfigured,
    saProjectMatches: null,
  };
}

function classifyDiagnosticReason(err: unknown): { code: string; detail: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const sanitized = raw
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+/g, '[redacted-email]')
    .slice(0, 220);
  const lower = raw.toLowerCase();
  if (lower.includes('could not load the default credentials') || lower.includes('default credentials')) {
    return { code: 'NO_CREDENTIALS', detail: 'No Firebase Admin SDK credentials loaded on server.' };
  }
  if (lower.includes('invalid_grant') || lower.includes('invalid jwt') || lower.includes('decoder') || lower.includes('pem')) {
    return { code: 'INVALID_SERVICE_ACCOUNT_KEY', detail: 'Service account private key could not be verified or was revoked.' };
  }
  if (lower.includes('permission_denied') || lower.includes('permission denied') || lower.includes('insufficient')) {
    return {
      code: 'PERMISSION_DENIED',
      detail: `Service account lacks IAM permission on project gen-lang-client-0874034779 (${sanitized}).`,
    };
  }
  if (lower.includes('not_found') || lower.includes('database')) {
    return { code: 'DATABASE_NOT_FOUND', detail: 'Configured Firestore database ID was not accessible.' };
  }
  return { code: 'ADMIN_SDK_ERROR', detail: sanitized };
}

export async function getPushConfigurationStatusAsync(): Promise<{
  configured: boolean;
  credentialsPresent: boolean;
  firestoreReachable: boolean;
  mode: 'service_account' | 'adc' | 'unconfigured';
  projectId: string;
  vapidConfigured: boolean;
  saProjectMatches: boolean | null;
  diagnosticCode?: string;
  diagnosticDetail?: string;
}> {
  const base = getPushConfigurationStatus();
  if (!base.credentialsPresent) {
    return {
      ...base,
      configured: false,
      firestoreReachable: false,
      diagnosticCode: 'UNCONFIGURED',
      diagnosticDetail: 'FIREBASE_SERVICE_ACCOUNT_JSON is missing or invalid.',
    };
  }

  try {
    const { db } = getAdminServices();
    await db.collection('platforms').limit(1).get();
    return {
      ...base,
      configured: true,
      firestoreReachable: true,
    };
  } catch (err) {
    const diag = classifyDiagnosticReason(err);
    return {
      ...base,
      configured: false,
      firestoreReachable: false,
      diagnosticCode: diag.code,
      diagnosticDetail: diag.detail,
    };
  }
}

export function getAdminServices(): { app: App; db: Firestore } {
  const cfg = readAppletConfig();
  let app: App;

  if (getApps().length > 0) {
    app = getApp();
  } else {
    const sa = parseServiceAccountFromEnv();
    if (sa) {
      app = initializeApp({
        credential: cert({
          projectId: sa.projectId || cfg.projectId,
          clientEmail: sa.clientEmail,
          privateKey: sa.privateKey,
        }),
        projectId: cfg.projectId,
      });
    } else {
      app = initializeApp({
        credential: applicationDefault(),
        projectId: cfg.projectId,
      });
    }
  }

  const dbId = cfg.firestoreDatabaseId?.trim();
  const db =
    dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);

  return { app, db };
}

function buildMessagePreview(raw: Record<string, unknown>): string {
  const text = typeof raw.text === 'string' ? raw.text.trim() : '';
  if (text) return text.slice(0, 160);
  const messageType = typeof raw.messageType === 'string' ? raw.messageType : 'text';
  const attachmentName = typeof raw.attachmentName === 'string' ? raw.attachmentName : '';
  if (messageType === 'image') {
    return attachmentName ? `Sent an image: ${attachmentName}` : 'Sent an image screenshot';
  }
  if (attachmentName) {
    return `Sent a file: ${attachmentName}`;
  }
  return 'New message received';
}

export async function isAuthorizedChatAdmin(db: Firestore, email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === OWNER_EMAIL) return true;

  const adminKey = normalizeEmailKey(normalized);
  if (adminKey.length < 3 || adminKey.length > 128) return false;
  const snap = await db.collection('admins').doc(adminKey).get();
  if (!snap.exists) return false;
  const data = snap.data();
  if (!data) return false;
  return (
    data.role === 'admin' &&
    data.status === 'active' &&
    String(data.email || '').toLowerCase() === normalized &&
    Boolean(data.permissions?.manageChat)
  );
}

async function claimReceiptLock(
  db: Firestore,
  receiptId: string,
  role: 'admin' | 'player',
  playerId: string,
  messageId: string,
): Promise<boolean> {
  try {
    await db.collection('push_receipts').doc(receiptId).create({
      id: receiptId,
      role,
      playerId,
      messageId,
      sentCount: 0,
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    const message = err instanceof Error ? err.message : '';
    if (code === 6 || code === 'already-exists' || message.includes('ALREADY_EXISTS')) {
      return false;
    }
    throw err;
  }
}

const DEFAULT_PUBLIC_ORIGIN = 'https://www.milongaminghub.online';

function resolveHttpsOrigin(candidate?: string): string {
  const rawList = [candidate, process.env.APP_URL, DEFAULT_PUBLIC_ORIGIN];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
      if (parsed.protocol === 'https:' && parsed.hostname) {
        return parsed.origin;
      }
    } catch {
      // Try next candidate
    }
  }
  return DEFAULT_PUBLIC_ORIGIN;
}

async function sendMulticastAndPrune(
  app: App,
  db: Firestore,
  subscriptionDocs: FirebaseFirestore.QueryDocumentSnapshot[],
  payload: {
    title: string;
    body: string;
    role: 'admin' | 'player';
    playerId: string;
    messageId: string;
    url: string;
    icon?: string;
    badge?: string;
    origin?: string;
  },
): Promise<{
  sentCount: number;
  failedCount: number;
  removedInvalidCount: number;
  errorCodes: string[];
}> {
  const tokenToDocIds = new Map<string, string[]>();
  for (const docSnap of subscriptionDocs) {
    const token = String(docSnap.get('token') || '').trim();
    if (!token || token.length < 20) continue;
    const list = tokenToDocIds.get(token) || [];
    list.push(docSnap.id);
    tokenToDocIds.set(token, list);
  }

  const tokens = Array.from(tokenToDocIds.keys());
  if (tokens.length === 0) {
    return { sentCount: 0, failedCount: 0, removedInvalidCount: 0, errorCodes: [] };
  }

  const messaging = getMessaging(app);
  const tag = `milon-msg-${payload.messageId}`;
  const nowTs = Date.now();
  const icon =
    payload.icon || (payload.role === 'admin' ? '/admin-pwa-192x192.png' : '/pwa-192x192.png');
  const badge = payload.badge || '/milon-notif-badge.png';
  const httpsOrigin = resolveHttpsOrigin(payload.origin);
  const absoluteUrl = new URL(payload.url, httpsOrigin).href;
  const absoluteIcon = new URL(icon, httpsOrigin).href;
  const absoluteBadge = new URL(badge, httpsOrigin).href;

  const response = await messaging.sendEachForMulticast({
    tokens,
    data: {
      title: payload.title,
      body: payload.body,
      role: payload.role,
      playerId: payload.playerId,
      messageId: payload.messageId,
      url: payload.url,
      tag,
      icon,
      badge,
      timestamp: String(nowTs),
    },
    webpush: {
      headers: {
        Urgency: 'high',
        TTL: '86400',
      },
      notification: {
        title: payload.title,
        body: payload.body,
        icon: absoluteIcon,
        badge: absoluteBadge,
        tag,
        renotify: true,
        requireInteraction: payload.role === 'admin',
        vibrate: [200, 100, 200],
        timestamp: nowTs,
      },
      fcmOptions: {
        link: absoluteUrl,
      },
    },
  });

  const invalidDocIds: string[] = [];
  const errorCodeSet = new Set<string>();
  response.responses.forEach((res, idx) => {
    if (!res.success) {
      const code = res.error?.code || 'messaging/unknown-error';
      errorCodeSet.add(code);
      if (INVALID_TOKEN_CODES.has(code)) {
        const badToken = tokens[idx];
        const docIds = tokenToDocIds.get(badToken) || [];
        invalidDocIds.push(...docIds);
      }
    }
  });

  if (invalidDocIds.length > 0) {
    const batch = db.batch();
    for (const id of invalidDocIds) {
      batch.delete(db.collection('push_subscriptions').doc(id));
    }
    await batch.commit().catch(() => {});
  }

  return {
    sentCount: response.successCount,
    failedCount: response.failureCount,
    removedInvalidCount: invalidDocIds.length,
    errorCodes: Array.from(errorCodeSet).slice(0, 5),
  };
}

function classifyServerError(err: unknown): { status: number; result: PushDispatchResult } {
  const diag = classifyDiagnosticReason(err);
  if (diag.code === 'NO_CREDENTIALS' || diag.code === 'PERMISSION_DENIED' || diag.code === 'INVALID_SERVICE_ACCOUNT_KEY') {
    return {
      status: 503,
      result: {
        ok: false,
        sentCount: 0,
        failedCount: 0,
        removedInvalidCount: 0,
        code: diag.code,
        error: diag.detail,
      },
    };
  }
  return {
    status: 500,
    result: {
      ok: false,
      sentCount: 0,
      failedCount: 0,
      removedInvalidCount: 0,
      code: 'PUSH_DISPATCH_FAILED',
      error: diag.detail,
    },
  };
}

export async function handleNotifyAdmin(
  body: unknown,
  requestOrigin?: string,
): Promise<{
  status: number;
  result: PushDispatchResult;
}> {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const playerId = typeof input.playerId === 'string' ? input.playerId.trim() : '';
  const messageId = typeof input.messageId === 'string' ? input.messageId.trim() : '';

  if (!PLAYER_ID_REGEX.test(playerId) || !MESSAGE_ID_REGEX.test(messageId)) {
    return {
      status: 400,
      result: {
        ok: false,
        sentCount: 0,
        failedCount: 0,
        removedInvalidCount: 0,
        code: 'INVALID_PARAMS',
        error: 'Valid playerId and messageId are required.',
      },
    };
  }

  try {
    const { app, db } = getAdminServices();
    const convRef = db.collection('conversations').doc(playerId);
    const msgRef = convRef.collection('messages').doc(messageId);
    const [convSnap, msgSnap] = await Promise.all([convRef.get(), msgRef.get()]);

    if (!convSnap.exists || !msgSnap.exists) {
      return {
        status: 404,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'MESSAGE_NOT_FOUND',
          error: 'Message not found.',
        },
      };
    }

    const msgData = msgSnap.data() || {};
    if (msgData.sender !== 'player' || msgData.playerId !== playerId) {
      return {
        status: 403,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'INVALID_SENDER',
          error: 'Message does not match a player chat entry.',
        },
      };
    }

    const createdAt = msgData.createdAt instanceof Timestamp ? msgData.createdAt.toMillis() : Date.now();
    if (Date.now() - createdAt > 15 * 60 * 1000) {
      return {
        status: 400,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'EXPIRED_MESSAGE',
          error: 'Notification window expired for this message.',
        },
      };
    }

    const subSnap = await db
      .collection('push_subscriptions')
      .where('role', '==', 'admin')
      .where('enabled', '==', true)
      .limit(100)
      .get();

    const authorizedDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    const revokedDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    const authCache = new Map<string, boolean>();

    for (const d of subSnap.docs) {
      const adminEmail = String(d.get('adminEmail') || '').trim().toLowerCase();
      let allowed = authCache.get(adminEmail);
      if (allowed === undefined) {
        allowed = await isAuthorizedChatAdmin(db, adminEmail);
        authCache.set(adminEmail, allowed);
      }
      if (allowed) {
        authorizedDocs.push(d);
      } else {
        revokedDocs.push(d);
      }
    }

    if (revokedDocs.length > 0) {
      const batch = db.batch();
      for (const badDoc of revokedDocs) {
        batch.delete(badDoc.ref);
      }
      await batch.commit().catch(() => {});
    }

    if (authorizedDocs.length === 0) {
      return {
        status: 200,
        result: {
          ok: true,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: revokedDocs.length,
          code: 'NO_DEVICES',
        },
      };
    }

    const receiptId = `admin_${playerId}_${messageId}`;
    const claimed = await claimReceiptLock(db, receiptId, 'admin', playerId, messageId);
    if (!claimed) {
      return {
        status: 200,
        result: {
          ok: true,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          deduplicated: true,
        },
      };
    }

    const convData = convSnap.data() || {};
    const playerName =
      typeof convData.displayName === 'string' && convData.displayName.trim()
        ? convData.displayName.trim().slice(0, 40)
        : 'MILON Player';
    const preview = buildMessagePreview(msgData);

    const dispatch = await sendMulticastAndPrune(app, db, authorizedDocs, {
      title: 'MILON Gaming Hub Admin – You have received a new player message.',
      body: `${playerName}: ${preview}`.slice(0, 180),
      role: 'admin',
      playerId,
      messageId,
      url: `/admin?playerId=${encodeURIComponent(playerId)}`,
      icon: '/admin-pwa-192x192.png',
      badge: '/milon-notif-badge.png',
      origin: requestOrigin,
    });

    await db
      .collection('push_receipts')
      .doc(receiptId)
      .update({ sentCount: dispatch.sentCount })
      .catch(() => {});

    return {
      status: 200,
      result: {
        ok: true,
        ...dispatch,
      },
    };
  } catch (err) {
    return classifyServerError(err);
  }
}

export async function dispatchAdminPaymentAlertPush(
  playerId: string,
  alertId: string,
  title: string,
  body: string,
  requestOrigin?: string,
): Promise<void> {
  if (!PLAYER_ID_REGEX.test(playerId)) return;
  try {
    const { app, db } = getAdminServices();
    const subSnap = await db
      .collection('push_subscriptions')
      .where('role', '==', 'admin')
      .where('enabled', '==', true)
      .limit(100)
      .get();

    const authorizedDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    const authCache = new Map<string, boolean>();
    for (const d of subSnap.docs) {
      const adminEmail = String(d.get('adminEmail') || '').trim().toLowerCase();
      let allowed = authCache.get(adminEmail);
      if (allowed === undefined) {
        allowed = await isAuthorizedChatAdmin(db, adminEmail);
        authCache.set(adminEmail, allowed);
      }
      if (allowed) {
        authorizedDocs.push(d);
      }
    }

    if (authorizedDocs.length === 0) return;

    await sendMulticastAndPrune(app, db, authorizedDocs, {
      title: title.slice(0, 120),
      body: body.slice(0, 180),
      role: 'admin',
      playerId,
      messageId: alertId,
      url: `/admin?playerId=${encodeURIComponent(playerId)}`,
      icon: '/admin-pwa-192x192.png',
      badge: '/milon-notif-badge.png',
      origin: requestOrigin,
    });
  } catch {
    // Non-blocking Admin alert notification
  }
}

export async function dispatchPlayerPushForServerMessage(
  playerId: string,
  messageId: string,
  requestOrigin?: string,
): Promise<{ status: number; result: PushDispatchResult }> {
  if (!PLAYER_ID_REGEX.test(playerId) || !MESSAGE_ID_REGEX.test(messageId)) {
    return {
      status: 400,
      result: {
        ok: false,
        sentCount: 0,
        failedCount: 0,
        removedInvalidCount: 0,
        code: 'INVALID_PARAMS',
        error: 'Valid playerId and messageId are required.',
      },
    };
  }

  try {
    const { app, db } = getAdminServices();
    const msgSnap = await db
      .collection('conversations')
      .doc(playerId)
      .collection('messages')
      .doc(messageId)
      .get();

    if (!msgSnap.exists) {
      return {
        status: 404,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'MESSAGE_NOT_FOUND',
          error: 'Reply message not found.',
        },
      };
    }

    const msgData = msgSnap.data() || {};
    if (msgData.sender !== 'admin' || msgData.playerId !== playerId) {
      return {
        status: 403,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'INVALID_SENDER',
          error: 'Target message is not an admin reply.',
        },
      };
    }

    const subSnap = await db
      .collection('push_subscriptions')
      .where('role', '==', 'player')
      .where('playerId', '==', playerId)
      .where('enabled', '==', true)
      .limit(25)
      .get();

    if (subSnap.empty) {
      return {
        status: 200,
        result: {
          ok: true,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'NO_DEVICES',
        },
      };
    }

    const receiptId = `player_${playerId}_${messageId}`;
    const claimed = await claimReceiptLock(db, receiptId, 'player', playerId, messageId);
    if (!claimed) {
      return {
        status: 200,
        result: {
          ok: true,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          deduplicated: true,
        },
      };
    }

    const preview = buildMessagePreview(msgData);
    const dispatch = await sendMulticastAndPrune(app, db, subSnap.docs, {
      title: 'MILON Gaming Hub',
      body: preview,
      role: 'player',
      playerId,
      messageId,
      url: `/?openChat=1&playerId=${encodeURIComponent(playerId)}`,
      icon: '/pwa-192x192.png',
      badge: '/milon-notif-badge.png',
      origin: requestOrigin,
    });

    await db
      .collection('push_receipts')
      .doc(receiptId)
      .update({ sentCount: dispatch.sentCount })
      .catch(() => {});

    return {
      status: 200,
      result: {
        ok: true,
        ...dispatch,
      },
    };
  } catch (err) {
    return classifyServerError(err);
  }
}

export async function handleNotifyPlayer(
  authHeader: string | undefined,
  body: unknown,
  requestOrigin?: string,
): Promise<{ status: number; result: PushDispatchResult }> {
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);
  const idToken = bearerMatch?.[1]?.trim();
  if (!idToken) {
    return {
      status: 401,
      result: {
        ok: false,
        sentCount: 0,
        failedCount: 0,
        removedInvalidCount: 0,
        code: 'UNAUTHORIZED',
        error: 'Missing Admin Bearer token.',
      },
    };
  }

  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const playerId = typeof input.playerId === 'string' ? input.playerId.trim() : '';
  const messageId = typeof input.messageId === 'string' ? input.messageId.trim() : '';

  if (!PLAYER_ID_REGEX.test(playerId) || !MESSAGE_ID_REGEX.test(messageId)) {
    return {
      status: 400,
      result: {
        ok: false,
        sentCount: 0,
        failedCount: 0,
        removedInvalidCount: 0,
        code: 'INVALID_PARAMS',
        error: 'Valid playerId and messageId are required.',
      },
    };
  }

  try {
    const { app, db } = getAdminServices();
    const decoded = await getAuth(app).verifyIdToken(idToken);
    if (!decoded.email_verified || !decoded.email) {
      return {
        status: 403,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'FORBIDDEN',
          error: 'Verified admin email is required.',
        },
      };
    }

    const authorized = await isAuthorizedChatAdmin(db, decoded.email);
    if (!authorized) {
      return {
        status: 403,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'FORBIDDEN',
          error: 'Admin does not have Live Chat permission.',
        },
      };
    }

    return await dispatchPlayerPushForServerMessage(playerId, messageId, requestOrigin);
  } catch (err) {
    return classifyServerError(err);
  }
}

export async function handleAdminTestPush(
  authHeader: string | undefined,
  requestOrigin?: string,
): Promise<{ status: number; result: PushDispatchResult }> {
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);
  const idToken = bearerMatch?.[1]?.trim();
  if (!idToken) {
    return {
      status: 401,
      result: {
        ok: false,
        sentCount: 0,
        failedCount: 0,
        removedInvalidCount: 0,
        code: 'UNAUTHORIZED',
        error: 'Missing Admin Bearer token.',
      },
    };
  }

  try {
    const { app, db } = getAdminServices();
    const decoded = await getAuth(app).verifyIdToken(idToken);
    if (!decoded.email_verified || !decoded.email) {
      return {
        status: 403,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'FORBIDDEN',
          error: 'Verified admin email is required.',
        },
      };
    }

    const authorized = await isAuthorizedChatAdmin(db, decoded.email);
    if (!authorized) {
      return {
        status: 403,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'FORBIDDEN',
          error: 'Admin does not have Live Chat permission.',
        },
      };
    }

    const subSnap = await db
      .collection('push_subscriptions')
      .where('role', '==', 'admin')
      .where('ownerId', '==', decoded.uid)
      .where('enabled', '==', true)
      .limit(20)
      .get();

    if (subSnap.empty) {
      return {
        status: 400,
        result: {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          removedInvalidCount: 0,
          code: 'NO_DEVICES',
          error: 'No enabled Admin devices found. Click Enable Notifications first.',
        },
      };
    }

    const testId = `test_${Date.now()}`;
    const dispatch = await sendMulticastAndPrune(app, db, subSnap.docs, {
      title: 'MILON Gaming Hub Admin – Test Notification',
      body: 'Background Admin notifications are active on this device.',
      role: 'admin',
      playerId: '',
      messageId: testId,
      url: '/admin',
      icon: '/admin-pwa-192x192.png',
      badge: '/milon-notif-badge.png',
      origin: requestOrigin,
    });

    if (dispatch.sentCount === 0 && dispatch.failedCount > 0) {
      const codeSummary = dispatch.errorCodes.length > 0 ? ` (${dispatch.errorCodes.join(', ')})` : '';
      return {
        status: 502,
        result: {
          ok: false,
          ...dispatch,
          code: dispatch.errorCodes[0] || 'FCM_SEND_FAILED',
          error: `FCM rejected the device token${codeSummary}. Click Disable then Enable Notifications to refresh your token.`,
        },
      };
    }

    return {
      status: 200,
      result: {
        ok: true,
        ...dispatch,
      },
    };
  } catch (err) {
    return classifyServerError(err);
  }
}
