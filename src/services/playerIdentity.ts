const PLAYER_ID_KEY = 'milon_anonymous_player_id';
const PLAYER_COOKIE_NAME = 'milon_pid';
const PLAYER_ID_REGEX = /^milon_[a-zA-Z0-9]{18,48}$/;

function generateSecureToken(length = 24): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
}

function readCookie(name: string): string | null {
  try {
    const match = document.cookie
      .split('; ')
      .find((row) => row.startsWith(`${name}=`));
    if (!match) return null;
    return decodeURIComponent(match.split('=')[1] || '');
  } catch {
    return null;
  }
}

function writeCookie(name: string, value: string): void {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; SameSite=Lax`;
  } catch {
    // Ignore cookie errors in restricted iframes
  }
}

export function isValidPlayerId(value: string | null | undefined): boolean {
  return Boolean(value && PLAYER_ID_REGEX.test(value));
}

let inMemoryPlayerId: string | null = null;

export function getExistingPlayerId(): string | null {
  try {
    if (inMemoryPlayerId && PLAYER_ID_REGEX.test(inMemoryPlayerId)) {
      return inMemoryPlayerId;
    }

    if (typeof localStorage !== 'undefined') {
      const fromStorage = localStorage.getItem(PLAYER_ID_KEY);
      if (fromStorage && PLAYER_ID_REGEX.test(fromStorage)) {
        inMemoryPlayerId = fromStorage;
        writeCookie(PLAYER_COOKIE_NAME, fromStorage);
        return fromStorage;
      }
    }

    if (typeof document !== 'undefined') {
      const fromCookie = readCookie(PLAYER_COOKIE_NAME);
      if (fromCookie && PLAYER_ID_REGEX.test(fromCookie)) {
        inMemoryPlayerId = fromCookie;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(PLAYER_ID_KEY, fromCookie);
        }
        return fromCookie;
      }
    }

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const deepLinked = params.get('playerId');
      if (
        deepLinked &&
        PLAYER_ID_REGEX.test(deepLinked) &&
        !window.location.pathname.startsWith('/admin')
      ) {
        inMemoryPlayerId = deepLinked;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(PLAYER_ID_KEY, deepLinked);
        }
        writeCookie(PLAYER_COOKIE_NAME, deepLinked);
        return deepLinked;
      }
    }
  } catch {
    if (inMemoryPlayerId && PLAYER_ID_REGEX.test(inMemoryPlayerId)) {
      return inMemoryPlayerId;
    }
  }

  return null;
}

export function getOrCreatePlayerId(): string {
  const existing = getExistingPlayerId();
  if (existing) {
    return existing;
  }

  const freshId = `milon_${generateSecureToken(24)}`;
  inMemoryPlayerId = freshId;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PLAYER_ID_KEY, freshId);
    }
    if (typeof document !== 'undefined') {
      writeCookie(PLAYER_COOKIE_NAME, freshId);
    }
  } catch {
    // Fallback to in-memory player ID when storage is restricted
  }
  return freshId;
}

export function getPlayerDisplayName(playerId: string): string {
  const suffix = playerId.replace(/^milon_/, '').slice(0, 6).toUpperCase();
  return `Player #${suffix}`;
}

export function isDefaultPlayerDisplayName(displayName?: string | null): boolean {
  if (!displayName) return true;
  return /^Player #[A-Z0-9]{4,10}$/i.test(displayName.trim());
}

const NON_NAME_WORDS = new Set([
  'hi',
  'hello',
  'hey',
  'yo',
  'sup',
  'ok',
  'okay',
  'yes',
  'no',
  'yeah',
  'yep',
  'nope',
  'thanks',
  'thank',
  'ty',
  'pls',
  'please',
  'help',
  'support',
  'admin',
  'deposit',
  'cashout',
  'withdraw',
  'account',
  'create',
  'link',
  'download',
  'web',
]);

function normalizeExtractedName(raw: string): string | null {
  const cleaned = raw
    .replace(/^[.,!?:;"'\s]+|[.,!?:;"'\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > 40) return null;
  if (/https?:\/\/|www\./i.test(cleaned)) return null;
  if (/[0-9@#$/\\[\]{}()<>?]/.test(cleaned)) return null;

  const words = cleaned.split(' ').filter(Boolean);
  if (words.length === 0 || words.length > 3) return null;
  if (words.every((w) => NON_NAME_WORDS.has(w.toLowerCase()))) return null;
  if (!words.every((w) => /^[A-Za-z][A-Za-z'\-]{0,24}$/.test(w))) return null;

  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 40);
}

export function extractNameFromPlayerReply(
  text: string,
  allowDirectShortName = false,
): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 100) return null;

  const explicitPatterns = [
    /(?:^|\b)(?:my name is|name\s*[:\-]|i\s*am|i['’]m|call me|this is)\s+([A-Za-z][A-Za-z'\-\s]{0,38})/i,
  ];
  for (const regex of explicitPatterns) {
    const match = trimmed.match(regex);
    if (match && match[1]) {
      const candidate = normalizeExtractedName(match[1]);
      if (candidate) return candidate;
    }
  }

  if (allowDirectShortName) {
    return normalizeExtractedName(trimmed);
  }

  return null;
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(ua);
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  return `${browser} · ${isMobile ? 'Mobile' : 'Desktop'}`;
}

