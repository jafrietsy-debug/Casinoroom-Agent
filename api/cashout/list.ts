import type { IncomingMessage, ServerResponse } from 'http';
import { handleListPlayerCashouts } from '../_lib/hubServer.js';

export default async function handler(
  req: IncomingMessage & { method?: string; url?: string },
  res: ServerResponse,
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const playerId = parsedUrl.searchParams.get('playerId') || '';
  const { status, result } = await handleListPlayerCashouts(playerId);
  res.statusCode = status;
  res.end(JSON.stringify(result));
}
