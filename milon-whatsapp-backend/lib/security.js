import crypto from 'node:crypto';
import { normalizePhone } from './whatsapp.js';

const rateBuckets = new Map();

export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyBridgeSecret(req) {
  const configured = (process.env.BRIDGE_SHARED_SECRET || '').trim();
  if (!configured) {
    return { ok: false, status: 503, error: 'BRIDGE_SHARED_SECRET is not configured on server.' };
  }

  const headerSecret =
    typeof req.headers['x-bridge-secret'] === 'string' ? req.headers['x-bridge-secret'].trim() : '';
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  const provided = headerSecret || bearerSecret;
  if (!provided || !timingSafeEqualStr(provided, configured)) {
    return { ok: false, status: 401, error: 'Unauthorized bridge request.' };
  }
  return { ok: true };
}

export function applyCors(req, res, allowedMethods = 'GET,POST,OPTIONS') {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const allowedList = (process.env.ALLOWED_ORIGIN || 'https://milongaminghub.online')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (origin && allowedList.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', allowedMethods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-bridge-secret');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

export async function readRawBody(req, maxBytes = 65536) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        reject(new Error('Request payload exceeds maximum allowed size.'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function readJsonBody(req, maxBytes = 65536) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  const raw = await readRawBody(req, maxBytes);
  if (!raw.length) return {};
  return JSON.parse(raw.toString('utf8'));
}

export function sanitizeText(value, maxLen = 2000) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function isValidPlayerId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(value.trim());
}

/**
 * Lightweight best-effort rate limiter per serverless container instance.
 */
export function checkRateLimit(key, maxPerMinute = 60) {
  const now = Date.now();
  const windowMs = 60_000;
  const entry = rateBuckets.get(key) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  rateBuckets.set(key, entry);
  return entry.count <= maxPerMinute;
}

/**
 * Loads approved admin WhatsApp numbers from both Firestore `admins` collection
 * (where active !== false) and ADMIN_WHATSAPP_NUMBERS env var.
 */
export async function getAllowedAdmins(db) {
  const byPhone = new Map();

  const envPhones = (process.env.ADMIN_WHATSAPP_NUMBERS || '')
    .split(',')
    .map((p) => normalizePhone(p))
    .filter(Boolean);

  for (const phone of envPhones) {
    byPhone.set(phone, {
      phone,
      name: 'Admin',
      active: true,
      lastInboundAt: null,
      source: 'env',
    });
  }

  try {
    const snap = await db.collection('admins').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      const phone = normalizePhone(data.phone || docSnap.id);
      if (!phone) continue;

      if (data.active === false) {
        // Explicit Firestore deactivation overrides env fallback
        byPhone.delete(phone);
        continue;
      }

      byPhone.set(phone, {
        phone,
        name: sanitizeText(data.name, 60) || 'Admin',
        active: true,
        lastInboundAt: data.lastInboundAt || null,
        source: 'firestore',
      });
    }
  } catch {
    // Keep env allowlist if Firestore read momentarily fails
  }

  return Array.from(byPhone.values());
}
