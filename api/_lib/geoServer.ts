import type { IncomingHttpHeaders } from 'http';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminServices } from './pushServer.js';

const PLAYER_ID_REGEX = /^milon_[a-zA-Z0-9]{18,48}$/;
const ISO_COUNTRY_REGEX = /^[A-Z]{2}$/;
const RESERVED_COUNTRY_CODES = new Set(['XX', 'ZZ', 'T1', 'A1', 'A2', 'O1', 'EU', 'AP']);
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 1000;
const LOOKUP_TIMEOUT_MS = 3500;

interface DetectedCountry {
  countryCode: string;
  countryName: string;
  source: 'header' | 'ipwho.is' | 'country.is' | 'ipinfo.io';
}

interface CacheEntry {
  value: DetectedCountry;
  expiresAt: number;
}

const ipCache = new Map<string, CacheEntry>();

let regionNames: Intl.DisplayNames | null = null;
try {
  regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
} catch {
  regionNames = null;
}

function getHeaderValue(headers: IncomingHttpHeaders, name: string): string {
  const raw = headers[name.toLowerCase()];
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === 'string') {
    return raw[0].trim();
  }
  return '';
}

function resolveCountryName(code: string, providedName?: string): string | null {
  const cleanCode = code.trim().toUpperCase();
  if (!ISO_COUNTRY_REGEX.test(cleanCode) || RESERVED_COUNTRY_CODES.has(cleanCode)) {
    return null;
  }
  if (regionNames) {
    try {
      const display = regionNames.of(cleanCode);
      if (display && display !== cleanCode && display.length >= 2 && display.length <= 80) {
        return display;
      }
    } catch {
      // Fallback below
    }
  }
  const fallback = typeof providedName === 'string' ? providedName.trim().slice(0, 80) : '';
  if (fallback.length >= 2) {
    return fallback;
  }
  return null;
}

function normalizeIp(raw: string): string {
  let ip = raw.trim();
  if (!ip) return '';
  if (ip.startsWith('[') && ip.includes(']')) {
    ip = ip.slice(1, ip.indexOf(']'));
  }
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  // Strip IPv4 port if present (e.g. 203.0.113.10:12345)
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.slice(0, ip.lastIndexOf(':'));
  }
  return ip;
}

function isPublicIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b, c] = nums;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 169 && b === 254) return false; // Link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // Private RFC1918
  if (a === 192 && b === 168) return false; // Private RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // Reserved / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return false; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // TEST-NET-3
  if (a >= 224) return false; // Multicast & reserved
  return true;
}

function isPublicIpv6(ip: string): boolean {
  if (!ip.includes(':') || ip.includes(' ')) return false;
  if (!/^[0-9a-fA-F:]+$/.test(ip)) return false;
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return false;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return false; // ULA
  if (/^fe[89ab]/.test(lower)) return false; // Link-local
  if (lower.startsWith('ff')) return false; // Multicast
  if (lower.startsWith('2001:db8:')) return false; // Documentation
  return true;
}

function isPublicIp(raw: string): boolean {
  const ip = normalizeIp(raw);
  if (!ip) return false;
  return ip.includes(':') ? isPublicIpv6(ip) : isPublicIpv4(ip);
}

function extractTrustedHeaderCountry(headers: IncomingHttpHeaders): DetectedCountry | null {
  const candidates = [
    'x-vercel-ip-country',
    'cf-ipcountry',
    'x-appengine-country',
    'cloudfront-viewer-country',
    'fastly-client-country',
    'fly-client-country',
    'x-country-code',
  ];
  for (const headerName of candidates) {
    const code = getHeaderValue(headers, headerName).toUpperCase();
    const countryName = resolveCountryName(code);
    if (countryName) {
      return {
        countryCode: code,
        countryName,
        source: 'header',
      };
    }
  }
  return null;
}

function extractClientPublicIp(headers: IncomingHttpHeaders, remoteAddress?: string): string | null {
  const singleHeaders = ['cf-connecting-ip', 'true-client-ip', 'fastly-client-ip', 'x-real-ip'];
  for (const name of singleHeaders) {
    const val = normalizeIp(getHeaderValue(headers, name));
    if (val && isPublicIp(val)) return val;
  }

  const forwarded = getHeaderValue(headers, 'x-forwarded-for');
  if (forwarded) {
    for (const part of forwarded.split(',')) {
      const ip = normalizeIp(part);
      if (ip && isPublicIp(ip)) return ip;
    }
  }

  if (remoteAddress) {
    const ip = normalizeIp(remoteAddress);
    if (ip && isPublicIp(ip)) return ip;
  }

  return null;
}

async function fetchJsonWithTimeout(url: string): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function setCache(ip: string, value: DetectedCountry) {
  if (ipCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = ipCache.keys().next().value;
    if (typeof oldestKey === 'string') ipCache.delete(oldestKey);
  }
  ipCache.set(ip, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function lookupCountryByPublicIp(ip: string): Promise<DetectedCountry | null> {
  const cached = ipCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const encodedIp = encodeURIComponent(ip);

  // Provider 1: ipwho.is (returns success + country_code + country name)
  const ipwho = await fetchJsonWithTimeout(`https://ipwho.is/${encodedIp}?fields=success,country,country_code`);
  if (ipwho && ipwho.success === true && typeof ipwho.country_code === 'string') {
    const code = ipwho.country_code.trim().toUpperCase();
    const countryName = resolveCountryName(
      code,
      typeof ipwho.country === 'string' ? ipwho.country : undefined,
    );
    if (countryName) {
      const detected: DetectedCountry = { countryCode: code, countryName, source: 'ipwho.is' };
      setCache(ip, detected);
      return detected;
    }
  }

  // Provider 2: api.country.is (Cloudflare-backed country lookup)
  const countryIs = await fetchJsonWithTimeout(`https://api.country.is/${encodedIp}`);
  if (countryIs && typeof countryIs.country === 'string') {
    const code = countryIs.country.trim().toUpperCase();
    const countryName = resolveCountryName(code);
    if (countryName) {
      const detected: DetectedCountry = { countryCode: code, countryName, source: 'country.is' };
      setCache(ip, detected);
      return detected;
    }
  }

  // Provider 3: ipinfo.io
  const ipinfo = await fetchJsonWithTimeout(`https://ipinfo.io/${encodedIp}/json`);
  if (ipinfo && ipinfo.bogon !== true && typeof ipinfo.country === 'string') {
    const code = ipinfo.country.trim().toUpperCase();
    const countryName = resolveCountryName(code);
    if (countryName) {
      const detected: DetectedCountry = { countryCode: code, countryName, source: 'ipinfo.io' };
      setCache(ip, detected);
      return detected;
    }
  }

  return null;
}

export async function handleSyncPlayerCountry(
  body: unknown,
  headers: IncomingHttpHeaders,
  remoteAddress?: string,
): Promise<{ status: number; result: Record<string, unknown> }> {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const playerId = typeof input.playerId === 'string' ? input.playerId.trim() : '';

  if (!PLAYER_ID_REGEX.test(playerId)) {
    return {
      status: 400,
      result: { ok: false, error: 'Valid playerId is required.' },
    };
  }

  // Never trust client-supplied country/IP fields; detect strictly on the server.
  let detected = extractTrustedHeaderCountry(headers);
  if (!detected) {
    const publicIp = extractClientPublicIp(headers, remoteAddress);
    if (!publicIp) {
      return {
        status: 200,
        result: { ok: false, reason: 'no_public_ip' },
      };
    }
    detected = await lookupCountryByPublicIp(publicIp);
  }

  if (!detected) {
    return {
      status: 200,
      result: { ok: false, reason: 'lookup_failed' },
    };
  }

  try {
    const { db } = getAdminServices();
    const convRef = db.collection('conversations').doc(playerId);
    const snap = await convRef.get();
    if (!snap.exists) {
      return {
        status: 200,
        result: {
          ok: true,
          updated: false,
          reason: 'conversation_not_created',
          countryCode: detected.countryCode,
          countryName: detected.countryName,
        },
      };
    }

    const existing = snap.data() || {};
    if (
      existing.countryCode === detected.countryCode &&
      existing.countryName === detected.countryName
    ) {
      return {
        status: 200,
        result: {
          ok: true,
          updated: false,
          countryCode: detected.countryCode,
          countryName: detected.countryName,
        },
      };
    }

    await convRef.update({
      countryCode: detected.countryCode,
      countryName: detected.countryName,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      status: 200,
      result: {
        ok: true,
        updated: true,
        countryCode: detected.countryCode,
        countryName: detected.countryName,
      },
    };
  } catch (err) {
    return {
      status: 500,
      result: {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to save player country.',
      },
    };
  }
}
