import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  BonusClaimRecord,
  BonusClaimStatus,
  CashoutHistoryEntry,
  CashoutRequestRecord,
  CashoutStatus,
  HubPublicConfig,
  InstallEligibilityRule,
  InstallEventRecord,
  InstallPlatform,
  InstallStatsRecord,
} from '../types';
import {
  DEFAULT_SOCIAL_LINKS,
  SOCIAL_URL_MAX_LENGTH,
  isSafeHttpUrl,
  resolveSafeSocialUrl,
} from '../config/socialLinks';
import {
  detectBrowserName,
  detectInstallPlatform,
  getOrCreateInstallDeviceId,
  isStandaloneMode,
} from './pwaService';

export const DEFAULT_HUB_PUBLIC_CONFIG: HubPublicConfig = {
  id: 'public_config',
  playerInstallPopupEnabled: true,
  adminInstallPopupEnabled: true,
  installBonusEnabled: true,
  installBonusPercentage: 120,
  installBonusEligibilityRule: 'first_time_installed_pwa',
  installBonusTerms:
    'One-time welcome bonus exclusively for first-time MILON Gaming Hub app installations. Requires verified app claim before first qualifying deposit.',
  installBonusWageringTerms:
    'Standard platform wagering rules apply prior to cashout. Verified first-time installation bonus claimants qualify for exclusive 1–2 hour priority cashout processing.',
  standardCashoutTimeText: '24–48 hours',
  bonusCashoutTimeText: '1–2 hours',
  facebookPageUrl: DEFAULT_SOCIAL_LINKS.facebookPageUrl,
  instagramProfileUrl: DEFAULT_SOCIAL_LINKS.instagramProfileUrl,
  facebookMessengerUrl: DEFAULT_SOCIAL_LINKS.facebookMessengerUrl,
  instagramDmUrl: DEFAULT_SOCIAL_LINKS.instagramDmUrl,
  updatedByEmail: '',
  updatedAt: null,
};

export const EMPTY_INSTALL_STATS: InstallStatsRecord = {
  id: 'install_stats',
  totalPlayerInstalls: 0,
  totalAdminInstalls: 0,
  androidCount: 0,
  iosCount: 0,
  windowsCount: 0,
  macCount: 0,
  otherCount: 0,
  updatedAt: null,
};

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === 'string') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function mapHubConfig(raw: Record<string, unknown> | undefined): HubPublicConfig {
  if (!raw) return { ...DEFAULT_HUB_PUBLIC_CONFIG };
  const pct = Number(raw.installBonusPercentage);
  return {
    id: 'public_config',
    playerInstallPopupEnabled:
      typeof raw.playerInstallPopupEnabled === 'boolean'
        ? raw.playerInstallPopupEnabled
        : DEFAULT_HUB_PUBLIC_CONFIG.playerInstallPopupEnabled,
    adminInstallPopupEnabled:
      typeof raw.adminInstallPopupEnabled === 'boolean'
        ? raw.adminInstallPopupEnabled
        : DEFAULT_HUB_PUBLIC_CONFIG.adminInstallPopupEnabled,
    installBonusEnabled:
      typeof raw.installBonusEnabled === 'boolean'
        ? raw.installBonusEnabled
        : DEFAULT_HUB_PUBLIC_CONFIG.installBonusEnabled,
    installBonusPercentage:
      Number.isFinite(pct) && pct >= 1 && pct <= 500
        ? Math.round(pct)
        : DEFAULT_HUB_PUBLIC_CONFIG.installBonusPercentage,
    installBonusEligibilityRule:
      raw.installBonusEligibilityRule === 'first_time_any'
        ? ('first_time_any' as InstallEligibilityRule)
        : 'first_time_installed_pwa',
    installBonusTerms:
      typeof raw.installBonusTerms === 'string'
        ? raw.installBonusTerms
        : DEFAULT_HUB_PUBLIC_CONFIG.installBonusTerms,
    installBonusWageringTerms:
      typeof raw.installBonusWageringTerms === 'string'
        ? raw.installBonusWageringTerms
        : DEFAULT_HUB_PUBLIC_CONFIG.installBonusWageringTerms,
    standardCashoutTimeText:
      typeof raw.standardCashoutTimeText === 'string' && raw.standardCashoutTimeText.trim()
        ? raw.standardCashoutTimeText.trim()
        : DEFAULT_HUB_PUBLIC_CONFIG.standardCashoutTimeText,
    bonusCashoutTimeText:
      typeof raw.bonusCashoutTimeText === 'string' && raw.bonusCashoutTimeText.trim()
        ? raw.bonusCashoutTimeText.trim()
        : DEFAULT_HUB_PUBLIC_CONFIG.bonusCashoutTimeText,
    facebookPageUrl: resolveSafeSocialUrl(
      raw.facebookPageUrl,
      DEFAULT_SOCIAL_LINKS.facebookPageUrl,
    ),
    instagramProfileUrl: resolveSafeSocialUrl(
      raw.instagramProfileUrl,
      DEFAULT_SOCIAL_LINKS.instagramProfileUrl,
    ),
    facebookMessengerUrl: resolveSafeSocialUrl(
      raw.facebookMessengerUrl,
      DEFAULT_SOCIAL_LINKS.facebookMessengerUrl,
    ),
    instagramDmUrl: resolveSafeSocialUrl(raw.instagramDmUrl, DEFAULT_SOCIAL_LINKS.instagramDmUrl),
    updatedByEmail: String(raw.updatedByEmail || ''),
    updatedAt: toDate(raw.updatedAt),
  };
}

function mapInstallEvent(id: string, raw: Record<string, unknown>): InstallEventRecord {
  const plat = String(raw.platform || 'other');
  const platform: InstallPlatform =
    plat === 'android' || plat === 'ios' || plat === 'windows' || plat === 'mac'
      ? plat
      : 'other';
  return {
    id,
    role: raw.role === 'admin' ? 'admin' : 'player',
    platform,
    browser: String(raw.browser || 'Browser'),
    isStandalone: Boolean(raw.isStandalone),
    playerId: String(raw.playerId || ''),
    deviceLabel: String(raw.deviceLabel || `${platform} / Browser`),
    createdAt: toDate(raw.createdAt),
    updatedAt: toDate(raw.updatedAt),
  };
}

function mapBonusClaim(id: string, raw: Record<string, unknown>): BonusClaimRecord {
  const plat = String(raw.platform || 'other');
  const platform: InstallPlatform =
    plat === 'android' || plat === 'ios' || plat === 'windows' || plat === 'mac'
      ? plat
      : 'other';
  const statusRaw = String(raw.status || 'claimed');
  const status: BonusClaimStatus =
    statusRaw === 'credited' || statusRaw === 'revoked' ? statusRaw : 'claimed';
  return {
    id,
    playerId: String(raw.playerId || id),
    displayName: String(raw.displayName || 'Player'),
    bonusPercentage: Number(raw.bonusPercentage || 120),
    bonusTitle: String(raw.bonusTitle || '120% FIRST-TIME APP INSTALLATION BONUS'),
    status,
    eligibilityRule:
      raw.eligibilityRule === 'first_time_any' ? 'first_time_any' : 'first_time_installed_pwa',
    deviceId: String(raw.deviceId || ''),
    platform,
    browser: String(raw.browser || 'Browser'),
    isStandalone: Boolean(raw.isStandalone),
    termsSnapshot: String(raw.termsSnapshot || ''),
    wageringSnapshot: String(raw.wageringSnapshot || ''),
    adminNote: String(raw.adminNote || ''),
    claimedAt: toDate(raw.claimedAt),
    updatedAt: toDate(raw.updatedAt),
  };
}

function mapCashoutRequest(id: string, raw: Record<string, unknown>): CashoutRequestRecord {
  const st = String(raw.status || 'pending');
  const status: CashoutStatus =
    st === 'processing' || st === 'approved' || st === 'rejected' || st === 'completed'
      ? st
      : 'pending';
  const rawHistory = Array.isArray(raw.statusHistory) ? raw.statusHistory : [];
  const statusHistory: CashoutHistoryEntry[] = rawHistory
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => {
      const obj = entry as Record<string, unknown>;
      const est = String(obj.status || 'pending');
      const eStatus: CashoutStatus =
        est === 'processing' || est === 'approved' || est === 'rejected' || est === 'completed'
          ? est
          : 'pending';
      return {
        status: eStatus,
        note: String(obj.note || ''),
        timestamp: String(obj.timestamp || ''),
        updatedBy: String(obj.updatedBy || ''),
      };
    });

  return {
    id,
    playerId: String(raw.playerId || ''),
    displayName: String(raw.displayName || 'Player'),
    amount: Number(raw.amount || 0),
    platformName: String(raw.platformName || ''),
    payoutMethod: String(raw.payoutMethod || ''),
    accountHandle: String(raw.accountHandle || ''),
    status,
    isPaid: Boolean(raw.isPaid),
    qualifiesForFastBonusCashout: Boolean(raw.qualifiesForFastBonusCashout),
    estimatedProcessingText: String(raw.estimatedProcessingText || '24–48 hours'),
    adminNote: String(raw.adminNote || ''),
    statusHistory,
    createdAt: toDate(raw.createdAt),
    updatedAt: toDate(raw.updatedAt),
  };
}

export function subscribeHubPublicConfig(onData: (config: HubPublicConfig) => void): Unsubscribe {
  const ref = doc(db, 'app_settings', 'public_config');
  return onSnapshot(
    ref,
    (snap) => {
      onData(mapHubConfig(snap.exists() ? (snap.data() as Record<string, unknown>) : undefined));
    },
    () => {
      onData({ ...DEFAULT_HUB_PUBLIC_CONFIG });
    },
  );
}

export async function saveHubPublicConfig(
  config: Omit<HubPublicConfig, 'id' | 'updatedByEmail' | 'updatedAt'>,
  adminEmail: string,
): Promise<void> {
  const path = 'app_settings/public_config';
  const sanitizeSocialField = (raw: string, label: string, fallback: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    if (trimmed.length > SOCIAL_URL_MAX_LENGTH || !isSafeHttpUrl(trimmed)) {
      throw new Error(
        `${label} must be a valid http:// or https:// URL (max ${SOCIAL_URL_MAX_LENGTH} characters).`,
      );
    }
    return trimmed;
  };
  const facebookPageUrl = sanitizeSocialField(
    config.facebookPageUrl,
    'Facebook Page link',
    DEFAULT_SOCIAL_LINKS.facebookPageUrl,
  );
  const instagramProfileUrl = sanitizeSocialField(
    config.instagramProfileUrl,
    'Instagram Profile link',
    DEFAULT_SOCIAL_LINKS.instagramProfileUrl,
  );
  const facebookMessengerUrl = sanitizeSocialField(
    config.facebookMessengerUrl,
    'Facebook Messenger link',
    DEFAULT_SOCIAL_LINKS.facebookMessengerUrl,
  );
  const instagramDmUrl = sanitizeSocialField(
    config.instagramDmUrl,
    'Instagram DM link',
    DEFAULT_SOCIAL_LINKS.instagramDmUrl,
  );
  try {
    await setDoc(doc(db, 'app_settings', 'public_config'), {
      id: 'public_config',
      playerInstallPopupEnabled: Boolean(config.playerInstallPopupEnabled),
      adminInstallPopupEnabled: Boolean(config.adminInstallPopupEnabled),
      installBonusEnabled: Boolean(config.installBonusEnabled),
      installBonusPercentage: Math.min(500, Math.max(1, Math.round(config.installBonusPercentage))),
      installBonusEligibilityRule:
        config.installBonusEligibilityRule === 'first_time_any'
          ? 'first_time_any'
          : 'first_time_installed_pwa',
      installBonusTerms: config.installBonusTerms.trim().slice(0, 1200),
      installBonusWageringTerms: config.installBonusWageringTerms.trim().slice(0, 1200),
      standardCashoutTimeText: (config.standardCashoutTimeText.trim() || '24–48 hours').slice(
        0,
        80,
      ),
      bonusCashoutTimeText: (config.bonusCashoutTimeText.trim() || '1–2 hours').slice(0, 80),
      facebookPageUrl,
      instagramProfileUrl,
      facebookMessengerUrl,
      instagramDmUrl,
      updatedByEmail: adminEmail.trim().toLowerCase(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeInstallStats(
  onData: (stats: InstallStatsRecord) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'app_settings', 'install_stats'),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...EMPTY_INSTALL_STATS });
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      onData({
        id: 'install_stats',
        totalPlayerInstalls: Number(d.totalPlayerInstalls || 0),
        totalAdminInstalls: Number(d.totalAdminInstalls || 0),
        androidCount: Number(d.androidCount || 0),
        iosCount: Number(d.iosCount || 0),
        windowsCount: Number(d.windowsCount || 0),
        macCount: Number(d.macCount || 0),
        otherCount: Number(d.otherCount || 0),
        updatedAt: toDate(d.updatedAt),
      });
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export function subscribeInstallEvents(
  onData: (events: InstallEventRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, 'install_events'), orderBy('updatedAt', 'desc'), limit(60));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapInstallEvent(d.id, d.data() as Record<string, unknown>)));
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export function subscribeAllBonusClaims(
  onData: (claims: BonusClaimRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, 'bonus_claims'), orderBy('claimedAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapBonusClaim(d.id, d.data() as Record<string, unknown>)));
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function updateBonusClaimStatus(
  playerId: string,
  status: BonusClaimStatus,
  adminNote: string,
): Promise<void> {
  const path = `bonus_claims/${playerId}`;
  try {
    await updateDoc(doc(db, 'bonus_claims', playerId), {
      status,
      adminNote: adminNote.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeAllCashoutRequests(
  onData: (requests: CashoutRequestRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, 'cashout_requests'), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapCashoutRequest(d.id, d.data() as Record<string, unknown>)));
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function updateCashoutRequestAdmin(input: {
  request: CashoutRequestRecord;
  status: CashoutStatus;
  isPaid: boolean;
  adminNote: string;
  adminEmail: string;
}): Promise<void> {
  if (input.status === 'completed' && !input.isPaid) {
    throw new Error('Cannot mark cashout Completed until Payment Confirmed (Paid) is checked.');
  }
  const cleanNote = input.adminNote.trim().slice(0, 300);
  const nextEntry: CashoutHistoryEntry = {
    status: input.status,
    note: cleanNote || `Status updated to ${input.status}.`,
    timestamp: new Date().toISOString(),
    updatedBy: input.adminEmail.trim().toLowerCase(),
  };
  const nextHistory = [...input.request.statusHistory.slice(-18), nextEntry];

  const path = `cashout_requests/${input.request.id}`;
  try {
    await updateDoc(doc(db, 'cashout_requests', input.request.id), {
      status: input.status,
      isPaid: Boolean(input.isPaid),
      adminNote: cleanNote,
      statusHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordPwaInstallEvent(params: {
  role: 'player' | 'admin';
  isStandalone?: boolean;
  playerId?: string | null;
}): Promise<void> {
  try {
    const platform = detectInstallPlatform();
    const browser = detectBrowserName();
    await fetch('/api/install/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: getOrCreateInstallDeviceId(params.role),
        role: params.role,
        platform,
        browser,
        isStandalone: params.isStandalone ?? isStandaloneMode(),
        playerId: params.playerId || '',
        deviceLabel: `${platform.toUpperCase()} / ${browser}`,
      }),
    });
  } catch {
    // Non-fatal background telemetry
  }
}

export async function claimFirstTimeInstallBonus(params: {
  playerId: string;
  displayName?: string;
}): Promise<{ ok: boolean; claim?: BonusClaimRecord; error?: string; code?: string }> {
  const res = await fetch('/api/bonus/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      playerId: params.playerId,
      displayName: params.displayName || '',
      deviceId: getOrCreateInstallDeviceId('player'),
      platform: detectInstallPlatform(),
      browser: detectBrowserName(),
      isStandalone: isStandaloneMode(),
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    claim?: Record<string, unknown>;
    error?: string;
    code?: string;
  };
  return {
    ok: Boolean(data.ok),
    claim: data.claim ? mapBonusClaim(String(data.claim.id || params.playerId), data.claim) : undefined,
    error: data.error,
    code: data.code,
  };
}

export async function submitPlayerCashoutRequest(params: {
  playerId: string;
  displayName?: string;
  amount: number;
  platformName: string;
  payoutMethod: string;
  accountHandle: string;
}): Promise<{ ok: boolean; request?: CashoutRequestRecord; error?: string }> {
  const res = await fetch('/api/cashout/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    request?: Record<string, unknown>;
    error?: string;
  };
  return {
    ok: Boolean(data.ok),
    request: data.request
      ? mapCashoutRequest(String(data.request.id || ''), data.request)
      : undefined,
    error: data.error,
  };
}

export async function fetchPlayerBenefitsSummary(playerId: string): Promise<{
  ok: boolean;
  requests: CashoutRequestRecord[];
  bonusClaim: BonusClaimRecord | null;
  qualifiesForFastBonusCashout: boolean;
  config: HubPublicConfig;
}> {
  const res = await fetch(`/api/cashout/list?playerId=${encodeURIComponent(playerId)}`);
  const data = (await res.json()) as {
    ok?: boolean;
    requests?: Record<string, unknown>[];
    bonusClaim?: Record<string, unknown> | null;
    qualifiesForFastBonusCashout?: boolean;
    config?: Record<string, unknown>;
  };
  return {
    ok: Boolean(data.ok),
    requests: Array.isArray(data.requests)
      ? data.requests.map((r) => mapCashoutRequest(String(r.id || ''), r))
      : [],
    bonusClaim: data.bonusClaim
      ? mapBonusClaim(String(data.bonusClaim.id || playerId), data.bonusClaim)
      : null,
    qualifiesForFastBonusCashout: Boolean(data.qualifiesForFastBonusCashout),
    config: mapHubConfig(data.config),
  };
}
