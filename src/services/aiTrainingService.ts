import { auth } from '../firebase';

export type AiModelOption = 'gemini-3.5-flash-lite' | 'gemini-helium';
export type AiRuleMode = 'instant' | 'ai';
export type AiReplyScope = 'all' | 'new_only';
export type AiPaymentMethodId = 'chime' | 'cashapp' | 'paypal' | 'venmo' | 'stripe' | 'btc';

export interface AiPaymentMethod {
  id: AiPaymentMethodId;
  label: string;
  enabled: boolean;
  tagOrAddress: string;
  email: string;
  paymentLink: string;
  message: string;
  imageAttachmentId: string;
  imageUrl: string;
  imageName: string;
  imageMime: string;
  imageSize: number;
}

export interface AiTrainingRule {
  id: string;
  enabled: boolean;
  title: string;
  triggerKeywords: string;
  replyGuidance: string;
  mode: AiRuleMode;
}

export interface AiFreeplayAccount {
  id: string;
  message: string;
  username?: string;
  password?: string;
  note?: string;
  used: boolean;
  claimedByPlayerId: string;
  claimedAt: string;
}

export interface AiFreeplayGame {
  id: string;
  name: string;
  keywords: string;
  enabled: boolean;
  gameLink: string;
  welcomeMessage: string;
  accounts: AiFreeplayAccount[];
}

export interface AiTrainingConfig {
  enabled: boolean;
  replyScope: AiReplyScope;
  adminPauseMinutes: number;
  englishOnly: boolean;
  ruleFallbackEnabled: boolean;
  ruleFallbackDelaySeconds: number;
  maxReplies: number;
  model: AiModelOption;
  customInstructions: string;
  handoffMessage: string;
  rules: AiTrainingRule[];
  paymentMethods: AiPaymentMethod[];
  freeplayEnabled: boolean;
  freeplayIntroMessage: string;
  freeplayGames: AiFreeplayGame[];
  depositEnabled: boolean;
  depositIntroMessage: string;
  depositGames: AiFreeplayGame[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface AiTrainingTestResult {
  ok: boolean;
  reply?: string;
  mode?: 'instant' | 'ai' | 'payment_method' | 'freeplay' | 'deposit_account';
  matchedRuleTitle?: string | null;
  paymentMethodId?: AiPaymentMethodId | null;
  attachmentId?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  model?: string;
  latencyMs?: number;
  error?: string;
}

async function getAdminAuthHeader(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to Admin Dashboard first.');
  const token = await user.getIdToken();
  return `Bearer ${token}`;
}

export async function fetchAiTrainingConfig(): Promise<{
  config: AiTrainingConfig;
  geminiConfigured: boolean;
}> {
  const authHeader = await getAdminAuthHeader();
  const res = await fetch('/api/chat/ai-training', {
    method: 'GET',
    headers: { Authorization: authHeader },
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    config?: AiTrainingConfig;
    geminiConfigured?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.config) {
    throw new Error(data.error || 'Failed to load AI training settings.');
  }
  return {
    config: data.config,
    geminiConfigured: Boolean(data.geminiConfigured),
  };
}

export async function saveAiTrainingConfig(
  config: AiTrainingConfig,
  resetFreeplayAccountKeys: string[] = [],
): Promise<AiTrainingConfig> {
  const authHeader = await getAdminAuthHeader();
  const res = await fetch('/api/chat/ai-training', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify({
      config: {
        ...config,
        resetFreeplayAccountKeys,
      },
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    config?: AiTrainingConfig;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.config) {
    throw new Error(data.error || 'Failed to save AI training settings.');
  }
  return data.config;
}

export async function testAiTrainingReply(
  message: string,
  draftConfig: AiTrainingConfig,
  replyNumber = 1,
): Promise<AiTrainingTestResult> {
  const authHeader = await getAdminAuthHeader();
  const res = await fetch('/api/chat/ai-training', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify({
      action: 'test',
      message,
      replyNumber,
      draftConfig,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as AiTrainingTestResult;
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      error: data.error || 'Test reply failed.',
    };
  }
  return data;
}

export interface PaymentAlertRecord {
  id: string;
  playerId: string;
  playerName: string;
  messageId: string;
  paymentApp: string;
  detectedAmount: string;
  detectedDateText: string;
  isDuplicate: boolean;
  duplicateSamePlayer: boolean;
  isOldDate: boolean;
  isPossibleEdit: boolean;
  reasons: string[];
  adminNote: string;
  createdAt: string | null;
}

export async function fetchPaymentAlerts(): Promise<PaymentAlertRecord[]> {
  try {
    const authHeader = await getAdminAuthHeader();
    const res = await fetch('/api/chat/payment-alerts', {
      method: 'GET',
      headers: { Authorization: authHeader },
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      alerts?: PaymentAlertRecord[];
    };
    if (!res.ok || !data.ok || !Array.isArray(data.alerts)) return [];
    return data.alerts;
  } catch {
    return [];
  }
}

export async function dismissPaymentAlert(alertId: string): Promise<boolean> {
  try {
    const authHeader = await getAdminAuthHeader();
    const res = await fetch('/api/chat/payment-alerts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({ alertId }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
