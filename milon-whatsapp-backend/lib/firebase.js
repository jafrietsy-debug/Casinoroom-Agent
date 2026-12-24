import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

function parseServiceAccount(raw) {
  let decoded = raw.trim();
  if (
    (decoded.startsWith("'") && decoded.endsWith("'")) ||
    (decoded.startsWith('"') && decoded.endsWith('"'))
  ) {
    try {
      const unquoted = JSON.parse(decoded);
      if (typeof unquoted === 'string') decoded = unquoted.trim();
    } catch {
      decoded = decoded.slice(1, -1).trim();
    }
  }
  if (!decoded.startsWith('{')) {
    decoded = Buffer.from(decoded, 'base64').toString('utf8').trim();
  }
  const parsed = JSON.parse(decoded);
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing client_email or private_key.');
  }
  return {
    projectId: parsed.project_id,
    clientEmail: String(parsed.client_email).trim(),
    privateKey: String(parsed.private_key)
      .replace(/\\\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\r\n/g, '\n'),
  };
}

let cachedDb = null;

/**
 * Returns the Firestore Admin instance for `milon-whatsapp-support`.
 * Uses FIREBASE_SERVICE_ACCOUNT_JSON exclusively from server environment variables.
 */
export function getSupportDb() {
  if (cachedDb) return cachedDb;

  const targetProjectId = (process.env.FIREBASE_PROJECT_ID || 'milon-whatsapp-support').trim();
  const databaseId = (process.env.FIREBASE_DATABASE_ID || '').trim();
  const rawCreds = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (!rawCreds || !rawCreds.trim()) {
    throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.');
  }

  const serviceAccount = parseServiceAccount(rawCreds);

  // Guard against accidentally pointing at the wrong Firebase project
  if (serviceAccount.projectId && serviceAccount.projectId !== targetProjectId) {
    throw new Error(
      `Project mismatch: service account belongs to "${serviceAccount.projectId}" but FIREBASE_PROJECT_ID is "${targetProjectId}".`,
    );
  }

  const appName = 'milon-whatsapp-support-admin';
  const existing = getApps().find((a) => a.name === appName);
  const app =
    existing ||
    initializeApp(
      {
        credential: cert(serviceAccount),
        projectId: targetProjectId,
      },
      appName,
    );

  cachedDb = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  return cachedDb;
}

export function getFirebaseEnvSummary() {
  const hasServiceAccount = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim());
  const projectId = (process.env.FIREBASE_PROJECT_ID || 'milon-whatsapp-support').trim();
  const databaseId = (process.env.FIREBASE_DATABASE_ID || '(default)').trim();
  return {
    configured: hasServiceAccount,
    projectId,
    databaseId,
  };
}
