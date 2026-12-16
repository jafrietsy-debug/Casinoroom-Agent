import type { IncomingMessage, ServerResponse } from 'http';
import { handleAdminTestPush } from '../_lib/pushServer.js';

export default async function handler(
  req: IncomingMessage & { method?: string },
  res: ServerResponse,
) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
  const hdrOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const fwdHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host']
      : typeof req.headers.host === 'string'
        ? req.headers.host
        : undefined;
  const reqOrigin =
    hdrOrigin?.startsWith('https://')
      ? hdrOrigin
      : fwdHost
        ? `https://${fwdHost}`
        : undefined;
  const { status, result } = await handleAdminTestPush(authHeader, reqOrigin);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(result));
}
