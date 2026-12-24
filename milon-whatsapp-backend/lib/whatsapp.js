import crypto from 'node:crypto';

const DEFAULT_GRAPH_VERSION = 'v22.0';
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const WINDOW_BUFFER_MS = 10 * 60 * 1000; // 10-minute safety buffer

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return digits;
}

export function getWhatsAppEnvSummary() {
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const businessAccountId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
  const hasAccessToken = Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim());
  const hasAppSecret = Boolean(process.env.WHATSAPP_APP_SECRET?.trim());
  const hasVerifyToken = Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim());
  const templateName = (process.env.WHATSAPP_TEMPLATE_NAME || 'milon_player_alert').trim();

  return {
    configured: Boolean(phoneNumberId && hasAccessToken && hasAppSecret && hasVerifyToken),
    hasPhoneNumberId: Boolean(phoneNumberId),
    hasBusinessAccountId: Boolean(businessAccountId),
    hasAccessToken,
    hasAppSecret,
    hasVerifyToken,
    templateName,
  };
}

/**
 * Verifies Meta's X-Hub-Signature-256 header against the raw request body.
 */
export function verifyMetaSignature(rawBodyBuffer, signatureHeader, appSecret) {
  if (!appSecret || !signatureHeader || !Buffer.isBuffer(rawBodyBuffer)) return false;
  if (!signatureHeader.startsWith('sha256=')) return false;

  const providedHex = signatureHeader.slice('sha256='.length).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(providedHex)) return false;

  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBodyBuffer)
    .digest('hex');

  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function isWithin24HourWindow(lastInboundDate) {
  if (!lastInboundDate) return false;
  const ts =
    typeof lastInboundDate.toDate === 'function'
      ? lastInboundDate.toDate().getTime()
      : lastInboundDate instanceof Date
        ? lastInboundDate.getTime()
        : new Date(lastInboundDate).getTime();
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts < TWENTY_FOUR_HOURS_MS - WINDOW_BUFFER_MS;
}

async function callGraphMessagesApi(payload) {
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const version = (process.env.WHATSAPP_GRAPH_API_VERSION || DEFAULT_GRAPH_VERSION).trim();

  if (!phoneNumberId || !accessToken) {
    return {
      ok: false,
      errorCode: 'missing_whatsapp_config',
      error: 'WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN is not configured.',
    };
  }

  const endpoint = `https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(phoneNumberId)}/messages`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errObj = data?.error || {};
    return {
      ok: false,
      status: response.status,
      errorCode: errObj.code ? String(errObj.code) : `http_${response.status}`,
      error: errObj.message || `Meta Graph API returned HTTP ${response.status}`,
    };
  }

  const metaMessageId = data?.messages?.[0]?.id || '';
  return {
    ok: true,
    metaMessageId,
  };
}

export async function sendWhatsAppText({ to, body }) {
  const normalized = normalizePhone(to);
  if (!normalized) {
    return { ok: false, errorCode: 'invalid_phone', error: 'Invalid recipient phone number.' };
  }
  return callGraphMessagesApi({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normalized,
    type: 'text',
    text: {
      preview_url: false,
      body: String(body || '').slice(0, 4096),
    },
  });
}

export async function sendWhatsAppTemplate({ to, templateName, languageCode, parameters = [] }) {
  const normalized = normalizePhone(to);
  if (!normalized) {
    return { ok: false, errorCode: 'invalid_phone', error: 'Invalid recipient phone number.' };
  }
  const tpl = (templateName || process.env.WHATSAPP_TEMPLATE_NAME || 'milon_player_alert').trim();
  const lang = (languageCode || process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US').trim();

  return callGraphMessagesApi({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normalized,
    type: 'template',
    template: {
      name: tpl,
      language: { code: lang },
      components:
        parameters.length > 0
          ? [
              {
                type: 'body',
                parameters: parameters.map((p) => ({
                  type: 'text',
                  text: String(p || '-').replace(/\s+/g, ' ').trim().slice(0, 900),
                })),
              },
            ]
          : undefined,
    },
  });
}

/**
 * Sends a subtle emoji reaction (e.g. ✅) on the admin's swipe-reply so they
 * know immediately the reply reached the player without extra chat clutter.
 */
export async function sendWhatsAppReaction({ to, messageId, emoji = '✅' }) {
  const normalized = normalizePhone(to);
  if (!normalized || !messageId) return { ok: false };
  return callGraphMessagesApi({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normalized,
    type: 'reaction',
    reaction: {
      message_id: String(messageId),
      emoji,
    },
  });
}
