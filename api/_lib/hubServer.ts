import crypto from 'crypto';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getAdminServices } from './pushServer.js';

const PLAYER_ID_REGEX = /^milon_[a-zA-Z0-9]{18,48}$/;
const DEVICE_ID_REGEX = /^[a-zA-Z0-9_-]{8,80}$/;
const VALID_PLATFORMS = new Set(['android', 'ios', 'windows', 'mac', 'other']);

export const DEFAULT_PUBLIC_CONFIG = {
  id: 'public_config' as const,
  playerInstallPopupEnabled: true,
  adminInstallPopupEnabled: true,
  installBonusEnabled: true,
  installBonusPercentage: 120,
  installBonusEligibilityRule: 'first_time_installed_pwa' as 'first_time_installed_pwa' | 'first_time_any',
  installBonusTerms:
    'One-time welcome bonus exclusively for first-time MILON Gaming Hub app installations. Requires verified app claim before first qualifying deposit.',
  installBonusWageringTerms:
    'Standard platform wagering rules apply prior to cashout. Verified first-time installation bonus claimants qualify for exclusive 1–2 hour priority cashout processing.',
  standardCashoutTimeText: '24–48 hours',
  bonusCashoutTimeText: '1–2 hours',
};

function sanitizePlatform(val: unknown): 'android' | 'ios' | 'windows' | 'mac' | 'other' {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : 'other';
  return VALID_PLATFORMS.has(s)
    ? (s as 'android' | 'ios' | 'windows' | 'mac' | 'other')
    : 'other';
}

function toIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  return null;
}

async function loadPublicConfig(db: Firestore) {
  const snap = await db.collection('app_settings').doc('public_config').get();
  if (!snap.exists) return { ...DEFAULT_PUBLIC_CONFIG };
  const raw = snap.data() || {};
  return {
    id: 'public_config' as const,
    playerInstallPopupEnabled:
      typeof raw.playerInstallPopupEnabled === 'boolean'
        ? raw.playerInstallPopupEnabled
        : DEFAULT_PUBLIC_CONFIG.playerInstallPopupEnabled,
    adminInstallPopupEnabled:
      typeof raw.adminInstallPopupEnabled === 'boolean'
        ? raw.adminInstallPopupEnabled
        : DEFAULT_PUBLIC_CONFIG.adminInstallPopupEnabled,
    installBonusEnabled:
      typeof raw.installBonusEnabled === 'boolean'
        ? raw.installBonusEnabled
        : DEFAULT_PUBLIC_CONFIG.installBonusEnabled,
    installBonusPercentage:
      typeof raw.installBonusPercentage === 'number' &&
      raw.installBonusPercentage >= 1 &&
      raw.installBonusPercentage <= 500
        ? Math.round(raw.installBonusPercentage)
        : DEFAULT_PUBLIC_CONFIG.installBonusPercentage,
    installBonusEligibilityRule:
      raw.installBonusEligibilityRule === 'first_time_any'
        ? ('first_time_any' as const)
        : ('first_time_installed_pwa' as const),
    installBonusTerms:
      typeof raw.installBonusTerms === 'string'
        ? raw.installBonusTerms
        : DEFAULT_PUBLIC_CONFIG.installBonusTerms,
    installBonusWageringTerms:
      typeof raw.installBonusWageringTerms === 'string'
        ? raw.installBonusWageringTerms
        : DEFAULT_PUBLIC_CONFIG.installBonusWageringTerms,
    standardCashoutTimeText:
      typeof raw.standardCashoutTimeText === 'string' && raw.standardCashoutTimeText.trim()
        ? raw.standardCashoutTimeText.trim().slice(0, 80)
        : DEFAULT_PUBLIC_CONFIG.standardCashoutTimeText,
    bonusCashoutTimeText:
      typeof raw.bonusCashoutTimeText === 'string' && raw.bonusCashoutTimeText.trim()
        ? raw.bonusCashoutTimeText.trim().slice(0, 80)
        : DEFAULT_PUBLIC_CONFIG.bonusCashoutTimeText,
  };
}

export async function handleRecordInstall(body: unknown): Promise<{
  status: number;
  result: Record<string, unknown>;
}> {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const deviceId = typeof input.deviceId === 'string' ? input.deviceId.trim() : '';
  const role = input.role === 'admin' ? 'admin' : 'player';
  const platform = sanitizePlatform(input.platform);
  const browser =
    (typeof input.browser === 'string' ? input.browser.trim() : 'Browser').slice(0, 64) ||
    'Browser';
  const isStandalone = Boolean(input.isStandalone);
  const rawPlayerId = typeof input.playerId === 'string' ? input.playerId.trim() : '';
  const playerId = PLAYER_ID_REGEX.test(rawPlayerId) ? rawPlayerId : '';
  const deviceLabel =
    (typeof input.deviceLabel === 'string' ? input.deviceLabel.trim() : `${platform} / ${browser}`).slice(
      0,
      120,
    ) || 'Browser';

  if (!DEVICE_ID_REGEX.test(deviceId)) {
    return { status: 400, result: { ok: false, error: 'Valid deviceId is required.' } };
  }

  try {
    const { db } = getAdminServices();
    const eventId = `${role}_${deviceId}`;
    const eventRef = db.collection('install_events').doc(eventId);
    const statsRef = db.collection('app_settings').doc('install_stats');

    let counted = false;
    await db.runTransaction(async (tx) => {
      const existingEvent = await tx.get(eventRef);
      const statsSnap = await tx.get(statsRef);

      if (!existingEvent.exists) {
        counted = true;
        tx.set(eventRef, {
          id: eventId,
          role,
          platform,
          browser,
          isStandalone,
          playerId,
          deviceLabel,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        const platformField =
          platform === 'android'
            ? 'androidCount'
            : platform === 'ios'
              ? 'iosCount'
              : platform === 'windows'
                ? 'windowsCount'
                : platform === 'mac'
                  ? 'macCount'
                  : 'otherCount';

        if (!statsSnap.exists) {
          tx.set(statsRef, {
            id: 'install_stats',
            totalPlayerInstalls: role === 'player' ? 1 : 0,
            totalAdminInstalls: role === 'admin' ? 1 : 0,
            androidCount: platform === 'android' ? 1 : 0,
            iosCount: platform === 'ios' ? 1 : 0,
            windowsCount: platform === 'windows' ? 1 : 0,
            macCount: platform === 'mac' ? 1 : 0,
            otherCount: platform === 'other' ? 1 : 0,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          tx.update(statsRef, {
            [role === 'admin' ? 'totalAdminInstalls' : 'totalPlayerInstalls']:
              FieldValue.increment(1),
            [platformField]: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } else {
        const updatePayload: Record<string, unknown> = {
          isStandalone: isStandalone || Boolean(existingEvent.get('isStandalone')),
          browser,
          deviceLabel,
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (playerId && !existingEvent.get('playerId')) {
          updatePayload.playerId = playerId;
        }
        tx.update(eventRef, updatePayload);
      }
    });

    return { status: 200, result: { ok: true, eventId, counted } };
  } catch (err) {
    return {
      status: 500,
      result: {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to record installation event.',
      },
    };
  }
}

export async function handleClaimInstallBonus(body: unknown): Promise<{
  status: number;
  result: Record<string, unknown>;
}> {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const playerId = typeof input.playerId === 'string' ? input.playerId.trim() : '';
  const deviceId = typeof input.deviceId === 'string' ? input.deviceId.trim() : '';
  const platform = sanitizePlatform(input.platform);
  const browser =
    (typeof input.browser === 'string' ? input.browser.trim() : 'Browser').slice(0, 64) ||
    'Browser';
  const isStandalone = Boolean(input.isStandalone);
  const rawName = typeof input.displayName === 'string' ? input.displayName.trim() : '';

  if (!PLAYER_ID_REGEX.test(playerId)) {
    return {
      status: 400,
      result: { ok: false, code: 'INVALID_PLAYER', error: 'Valid Player ID is required.' },
    };
  }
  if (!DEVICE_ID_REGEX.test(deviceId)) {
    return {
      status: 400,
      result: { ok: false, code: 'INVALID_DEVICE', error: 'Valid device identifier is required.' },
    };
  }

  try {
    const { db } = getAdminServices();
    const config = await loadPublicConfig(db);

    if (!config.installBonusEnabled) {
      return {
        status: 403,
        result: {
          ok: false,
          code: 'BONUS_DISABLED',
          error: 'The First-Time App Installation Bonus is currently paused by Admin.',
        },
      };
    }

    if (config.installBonusEligibilityRule === 'first_time_installed_pwa' && !isStandalone) {
      return {
        status: 400,
        result: {
          ok: false,
          code: 'PWA_INSTALL_REQUIRED',
          error:
            'Please install MILON Gaming Hub to your Home Screen or Desktop and open it from the installed app icon to claim this bonus.',
        },
      };
    }

    const claimRef = db.collection('bonus_claims').doc(playerId);
    const convSnap = await db.collection('conversations').doc(playerId).get();
    const fallbackShort = `Player ${playerId.slice(-4).toUpperCase()}`;
    const convName = convSnap.exists ? String(convSnap.data()?.displayName || '').trim() : '';
    const displayName = (rawName || convName || fallbackShort).slice(0, 40);

    // Prevent repeat abuse on the same installed browser/device even if storage was partially cleared
    const sameDeviceClaims = await db
      .collection('bonus_claims')
      .where('deviceId', '==', deviceId)
      .limit(2)
      .get();

    const conflictingDeviceClaim = sameDeviceClaims.docs.find((d) => d.id !== playerId);
    if (conflictingDeviceClaim) {
      return {
        status: 409,
        result: {
          ok: false,
          code: 'DEVICE_ALREADY_CLAIMED',
          error:
            'This device has already claimed the one-time First-Time App Installation Bonus.',
        },
      };
    }

    const bonusTitle = `${config.installBonusPercentage}% FIRST-TIME APP INSTALLATION BONUS`;

    let createdNew = false;
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(claimRef);
      if (existing.exists) {
        return;
      }
      createdNew = true;
      tx.set(claimRef, {
        id: playerId,
        playerId,
        displayName,
        bonusPercentage: config.installBonusPercentage,
        bonusTitle,
        status: 'claimed',
        eligibilityRule: config.installBonusEligibilityRule,
        deviceId,
        platform,
        browser,
        isStandalone,
        termsSnapshot: config.installBonusTerms.slice(0, 1200),
        wageringSnapshot: config.installBonusWageringTerms.slice(0, 1200),
        adminNote: '',
        claimedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const savedSnap = await claimRef.get();
    const d = savedSnap.data() || {};

    if (!createdNew) {
      return {
        status: 409,
        result: {
          ok: false,
          code: 'ALREADY_CLAIMED',
          error: 'You have already claimed the First-Time App Installation Bonus.',
          claim: {
            id: d.id,
            playerId: d.playerId,
            displayName: d.displayName,
            bonusPercentage: d.bonusPercentage,
            bonusTitle: d.bonusTitle,
            status: d.status,
            eligibilityRule: d.eligibilityRule,
            deviceId: d.deviceId,
            platform: d.platform,
            browser: d.browser,
            isStandalone: Boolean(d.isStandalone),
            termsSnapshot: d.termsSnapshot || '',
            wageringSnapshot: d.wageringSnapshot || '',
            adminNote: d.adminNote || '',
            claimedAt: toIso(d.claimedAt),
            updatedAt: toIso(d.updatedAt),
          },
        },
      };
    }

    return {
      status: 200,
      result: {
        ok: true,
        claim: {
          id: d.id,
          playerId: d.playerId,
          displayName: d.displayName,
          bonusPercentage: d.bonusPercentage,
          bonusTitle: d.bonusTitle,
          status: d.status,
          eligibilityRule: d.eligibilityRule,
          deviceId: d.deviceId,
          platform: d.platform,
          browser: d.browser,
          isStandalone: Boolean(d.isStandalone),
          termsSnapshot: d.termsSnapshot || '',
          wageringSnapshot: d.wageringSnapshot || '',
          adminNote: d.adminNote || '',
          claimedAt: toIso(d.claimedAt),
          updatedAt: toIso(d.updatedAt),
        },
      },
    };
  } catch (err) {
    return {
      status: 500,
      result: {
        ok: false,
        code: 'CLAIM_FAILED',
        error: err instanceof Error ? err.message : 'Could not verify bonus claim.',
      },
    };
  }
}

export async function handleCreateCashoutRequest(body: unknown): Promise<{
  status: number;
  result: Record<string, unknown>;
}> {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const playerId = typeof input.playerId === 'string' ? input.playerId.trim() : '';
  const amountNum = Number(input.amount);
  const platformName = (typeof input.platformName === 'string' ? input.platformName.trim() : '').slice(0, 80);
  const payoutMethod = (typeof input.payoutMethod === 'string' ? input.payoutMethod.trim() : '').slice(0, 64);
  const accountHandle = (typeof input.accountHandle === 'string' ? input.accountHandle.trim() : '').slice(0, 120);
  const rawName = typeof input.displayName === 'string' ? input.displayName.trim() : '';

  if (!PLAYER_ID_REGEX.test(playerId)) {
    return { status: 400, result: { ok: false, error: 'Valid Player ID is required.' } };
  }
  if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 1_000_000) {
    return { status: 400, result: { ok: false, error: 'Enter a valid cashout amount.' } };
  }
  if (!platformName || !payoutMethod || !accountHandle) {
    return {
      status: 400,
      result: { ok: false, error: 'Platform, payout method, and payout tag/handle are required.' },
    };
  }

  try {
    const { db } = getAdminServices();
    const [config, bonusSnap, convSnap] = await Promise.all([
      loadPublicConfig(db),
      db.collection('bonus_claims').doc(playerId).get(),
      db.collection('conversations').doc(playerId).get(),
    ]);

    // Exclusive rule: 1–2 hours benefit applies ONLY to verified first-time app install bonus claimants
    const hasVerifiedInstallBonus =
      bonusSnap.exists && String(bonusSnap.data()?.status || '') !== 'revoked';
    const qualifiesForFastBonusCashout = Boolean(hasVerifiedInstallBonus);
    const estimatedProcessingText = qualifiesForFastBonusCashout
      ? config.bonusCashoutTimeText
      : config.standardCashoutTimeText;

    const fallbackShort = `Player ${playerId.slice(-4).toUpperCase()}`;
    const convName = convSnap.exists ? String(convSnap.data()?.displayName || '').trim() : '';
    const displayName = (rawName || convName || fallbackShort).slice(0, 40);

    const requestId = `co_${crypto.randomBytes(9).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const amount = Math.round(amountNum * 100) / 100;

    const payload = {
      id: requestId,
      playerId,
      displayName,
      amount,
      platformName,
      payoutMethod,
      accountHandle,
      status: 'pending',
      isPaid: false,
      qualifiesForFastBonusCashout,
      estimatedProcessingText,
      adminNote: '',
      statusHistory: [
        {
          status: 'pending',
          note: 'Cashout request submitted for admin review.',
          timestamp: nowIso,
          updatedBy: 'player',
        },
      ],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await db.collection('cashout_requests').doc(requestId).set(payload);

    return {
      status: 200,
      result: {
        ok: true,
        request: {
          ...payload,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      },
    };
  } catch (err) {
    return {
      status: 500,
      result: {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to submit cashout request.',
      },
    };
  }
}

export async function handleListPlayerCashouts(playerIdRaw: string): Promise<{
  status: number;
  result: Record<string, unknown>;
}> {
  const playerId = playerIdRaw.trim();
  if (!PLAYER_ID_REGEX.test(playerId)) {
    return { status: 400, result: { ok: false, error: 'Valid Player ID is required.' } };
  }

  try {
    const { db } = getAdminServices();
    const [reqSnap, bonusSnap, config] = await Promise.all([
      db.collection('cashout_requests').where('playerId', '==', playerId).limit(30).get(),
      db.collection('bonus_claims').doc(playerId).get(),
      loadPublicConfig(db),
    ]);

    const requests = reqSnap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id || docSnap.id),
          playerId: String(d.playerId || ''),
          displayName: String(d.displayName || 'Player'),
          amount: Number(d.amount || 0),
          platformName: String(d.platformName || ''),
          payoutMethod: String(d.payoutMethod || ''),
          accountHandle: String(d.accountHandle || ''),
          status: String(d.status || 'pending'),
          isPaid: Boolean(d.isPaid),
          qualifiesForFastBonusCashout: Boolean(d.qualifiesForFastBonusCashout),
          estimatedProcessingText: String(
            d.estimatedProcessingText || config.standardCashoutTimeText,
          ),
          adminNote: String(d.adminNote || ''),
          statusHistory: Array.isArray(d.statusHistory) ? d.statusHistory : [],
          createdAt: toIso(d.createdAt),
          updatedAt: toIso(d.updatedAt),
        };
      })
      .sort((a, b) => {
        const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
        const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
        return tb - ta;
      });

    let bonusClaim: Record<string, unknown> | null = null;
    if (bonusSnap.exists) {
      const d = bonusSnap.data() || {};
      bonusClaim = {
        id: String(d.id || bonusSnap.id),
        playerId: String(d.playerId || playerId),
        displayName: String(d.displayName || 'Player'),
        bonusPercentage: Number(d.bonusPercentage || 120),
        bonusTitle: String(d.bonusTitle || '120% FIRST-TIME APP INSTALLATION BONUS'),
        status: String(d.status || 'claimed'),
        eligibilityRule: String(d.eligibilityRule || 'first_time_installed_pwa'),
        deviceId: String(d.deviceId || ''),
        platform: sanitizePlatform(d.platform),
        browser: String(d.browser || 'Browser'),
        isStandalone: Boolean(d.isStandalone),
        termsSnapshot: String(d.termsSnapshot || ''),
        wageringSnapshot: String(d.wageringSnapshot || ''),
        adminNote: String(d.adminNote || ''),
        claimedAt: toIso(d.claimedAt),
        updatedAt: toIso(d.updatedAt),
      };
    }

    return {
      status: 200,
      result: {
        ok: true,
        requests,
        bonusClaim,
        qualifiesForFastBonusCashout: Boolean(
          bonusClaim && bonusClaim.status !== 'revoked',
        ),
        config,
      },
    };
  } catch (err) {
    return {
      status: 500,
      result: {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load player benefit status.',
      },
    };
  }
}
