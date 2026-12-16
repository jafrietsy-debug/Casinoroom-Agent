import { useEffect, useState } from 'react';
import type { PushRole } from './pushNotificationService';

export const NOTIFICATION_SOUND_URL = '/assets/aistudio/messenger_c2fe8416.mp3';

const SOUND_PREF_PREFIX = 'milon_notif_sound_';
const EVENT_DEDUP_TTL_MS = 180_000;
const MIN_PLAY_INTERVAL_MS = 450;

let sharedAudioCtx: AudioContext | null = null;
let decodedBuffer: AudioBuffer | null = null;
let decodePromise: Promise<AudioBuffer | null> | null = null;
let fallbackAudioEl: HTMLAudioElement | null = null;

let audioUnlocked = false;
let blockedByAutoplay = false;
let lastPlayedAtMs = 0;

const playedEvents = new Map<string, number>();
const playedScopes = new Map<string, number>();
const stateListeners = new Set<() => void>();

function notifyListeners() {
  stateListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber error
    }
  });
}

function pruneMaps(now: number) {
  for (const [key, ts] of playedEvents.entries()) {
    if (now - ts > EVENT_DEDUP_TTL_MS) {
      playedEvents.delete(key);
    }
  }
  for (const [key, ts] of playedScopes.entries()) {
    if (now - ts > 30_000) {
      playedScopes.delete(key);
    }
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    sharedAudioCtx = new Ctx();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function ensureFallbackAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (fallbackAudioEl) return fallbackAudioEl;
  try {
    const audio = new Audio(NOTIFICATION_SOUND_URL);
    audio.preload = 'auto';
    audio.volume = 0.95;
    audio.setAttribute('playsinline', 'true');
    fallbackAudioEl = audio;
    return fallbackAudioEl;
  } catch {
    return null;
  }
}

async function ensureDecodedBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (decodedBuffer) return decodedBuffer;
  if (decodePromise) return decodePromise;

  decodePromise = (async () => {
    try {
      const response = await fetch(NOTIFICATION_SOUND_URL, { cache: 'force-cache' });
      if (!response.ok) return null;
      const arrayBuf = await response.arrayBuffer();
      const audioBuf = await new Promise<AudioBuffer>((resolve, reject) => {
        const res = ctx.decodeAudioData(
          arrayBuf.slice(0),
          (decoded) => resolve(decoded),
          (err) => reject(err),
        );
        if (res && typeof (res as Promise<AudioBuffer>).then === 'function') {
          (res as Promise<AudioBuffer>).then(resolve, reject);
        }
      });
      decodedBuffer = audioBuf;
      return audioBuf;
    } catch {
      decodePromise = null;
      return null;
    }
  })();

  return decodePromise;
}

export function isNotificationSoundEnabled(role: PushRole): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const stored = window.localStorage.getItem(`${SOUND_PREF_PREFIX}${role}`);
    if (stored === '0' || stored === 'false' || stored === 'off') return false;
    return true;
  } catch {
    return true;
  }
}

const PREFS_CACHE_NAME = 'milon-prefs-v1';
const HIDE_PREVIEW_PREFIX = 'milon_notif_hide_preview_';

export async function writeSwRolePushPrefs(
  role: PushRole,
  overrides?: { soundEnabled?: boolean; hidePreview?: boolean },
): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const soundEnabled = overrides?.soundEnabled ?? isNotificationSoundEnabled(role);
    let hidePreview = overrides?.hidePreview;
    if (hidePreview === undefined) {
      const raw = window.localStorage.getItem(`${HIDE_PREVIEW_PREFIX}${role}`);
      hidePreview = raw === '1' || raw === 'true';
    }
    const cache = await caches.open(PREFS_CACHE_NAME);
    await cache.put(
      `/__milon_push_prefs_${role}`,
      new Response(JSON.stringify({ soundEnabled, hidePreview }), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  } catch {
    // Non-fatal if Cache API unavailable
  }
}

export function setNotificationSoundEnabled(role: PushRole, enabled: boolean): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${SOUND_PREF_PREFIX}${role}`, enabled ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    void writeSwRolePushPrefs(role, { soundEnabled: enabled });
  }
  if (!enabled) {
    blockedByAutoplay = false;
  }
  notifyListeners();
}

export function isSoundBlockedByAutoplay(): boolean {
  return blockedByAutoplay;
}

/**
 * Unlocks browser audio playback inside a genuine user interaction
 * (works on iPhone/iPad Safari & PWA, Android Chrome, Windows, and Mac).
 */
export async function unlockNotificationAudio(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  ensureFallbackAudioElement();
  const ctx = getAudioContext();

  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      void ensureDecodedBuffer(ctx);
      if (ctx.state === 'running') {
        audioUnlocked = true;
        if (blockedByAutoplay) {
          blockedByAutoplay = false;
          notifyListeners();
        }
        return true;
      }
    } catch {
      // Continue to fallback check
    }
  }

  const audio = ensureFallbackAudioElement();
  if (audio) {
    try {
      const prevMuted = audio.muted;
      audio.muted = true;
      await audio.play();
      audio.pause();
      audio.currentTime = 0;
      audio.muted = prevMuted;
      audioUnlocked = true;
      if (blockedByAutoplay) {
        blockedByAutoplay = false;
        notifyListeners();
      }
      return true;
    } catch {
      audio.muted = false;
    }
  }

  return audioUnlocked;
}

if (typeof window !== 'undefined') {
  const handleFirstUserGesture = () => {
    void unlockNotificationAudio();
  };
  window.addEventListener('pointerdown', handleFirstUserGesture, { passive: true, capture: true });
  window.addEventListener('touchstart', handleFirstUserGesture, { passive: true, capture: true });
  window.addEventListener('keydown', handleFirstUserGesture, { passive: true, capture: true });
}

export interface PlaySoundParams {
  role: PushRole;
  /**
   * Unique identifier for this notification event (e.g. `msg:<id>`, `cashout:<id>`, `bonus:<id>`).
   * Guarantees the sound never plays twice for the same notification.
   */
  eventKey: string;
  /**
   * Optional secondary scope cooldown key (e.g. `adm_chat:<playerId>`) with a short window
   * to prevent Firestore snapshot + FCM push overlap from playing two chimes for one event.
   */
  scopeKey?: string;
  scopeCooldownMs?: number;
  forcePreview?: boolean;
}

async function performPlay(): Promise<boolean> {
  const ctx = getAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const buffer = await ensureDecodedBuffer(ctx);
      if (ctx.state === 'running' && buffer) {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const gain = ctx.createGain();
        gain.gain.value = 0.95;
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start(0);
        audioUnlocked = true;
        if (blockedByAutoplay) {
          blockedByAutoplay = false;
          notifyListeners();
        }
        return true;
      }
    } catch {
      // Fall through to HTMLAudioElement
    }
  }

  const audio = ensureFallbackAudioElement();
  if (!audio) return false;

  try {
    audio.pause();
    audio.currentTime = 0;
    await audio.play();
    audioUnlocked = true;
    if (blockedByAutoplay) {
      blockedByAutoplay = false;
      notifyListeners();
    }
    return true;
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || !audioUnlocked) {
      blockedByAutoplay = true;
      notifyListeners();
    }
    return false;
  }
}

export async function playNotificationSound(params: PlaySoundParams): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (!params.forcePreview && !isNotificationSoundEnabled(params.role)) {
    return false;
  }

  const now = Date.now();
  pruneMaps(now);

  if (!params.forcePreview) {
    if (playedEvents.has(params.eventKey)) {
      return false;
    }

    if (params.scopeKey) {
      const cooldown = params.scopeCooldownMs ?? 3000;
      const lastScopeAt = playedScopes.get(params.scopeKey);
      if (lastScopeAt !== undefined && now - lastScopeAt < cooldown) {
        playedEvents.set(params.eventKey, now);
        return false;
      }
      playedScopes.set(params.scopeKey, now);
    }

    playedEvents.set(params.eventKey, now);

    if (now - lastPlayedAtMs < MIN_PLAY_INTERVAL_MS) {
      return false;
    }
  }

  lastPlayedAtMs = now;
  return performPlay();
}

export async function previewNotificationSound(role: PushRole): Promise<boolean> {
  await unlockNotificationAudio();
  return playNotificationSound({
    role,
    eventKey: `preview:${Date.now()}`,
    forcePreview: true,
  });
}

export function useNotificationSoundState(role: PushRole) {
  const [enabled, setEnabledState] = useState<boolean>(() => isNotificationSoundEnabled(role));
  const [blocked, setBlocked] = useState<boolean>(() => isSoundBlockedByAutoplay());

  useEffect(() => {
    const sync = () => {
      setEnabledState(isNotificationSoundEnabled(role));
      setBlocked(isSoundBlockedByAutoplay());
    };
    sync();
    stateListeners.add(sync);

    const onStorage = (e: StorageEvent) => {
      if (e.key === `${SOUND_PREF_PREFIX}${role}`) {
        sync();
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      stateListeners.delete(sync);
      window.removeEventListener('storage', onStorage);
    };
  }, [role]);

  const toggleEnabled = async (next?: boolean) => {
    const target = typeof next === 'boolean' ? next : !isNotificationSoundEnabled(role);
    setNotificationSoundEnabled(role, target);
    if (target) {
      await unlockNotificationAudio();
    }
  };

  const enableAndPreview = async () => {
    setNotificationSoundEnabled(role, true);
    return previewNotificationSound(role);
  };

  return {
    soundEnabled: enabled,
    soundBlockedByAutoplay: blocked,
    toggleSound: toggleEnabled,
    testSound: enableAndPreview,
    unlockSound: unlockNotificationAudio,
  };
}
