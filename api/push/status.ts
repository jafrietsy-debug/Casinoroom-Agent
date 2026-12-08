import type { IncomingMessage, ServerResponse } from 'http';
import { getPushConfigurationStatusAsync } from '../_lib/pushServer.js';

export default async function handler(
  req: IncomingMessage & { method?: string },
  res: ServerResponse & { status?: (code: number) => unknown; json?: (data: unknown) => void },
) {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  const status = await getPushConfigurationStatusAsync();
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(status));
}
