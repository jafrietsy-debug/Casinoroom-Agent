import type { IncomingMessage, ServerResponse } from 'http';

async function readJsonBody(req: IncomingMessage & { body?: unknown }): Promise<unknown> {
  if (req.body !== undefined) return req.body;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export default async function handler(
  req: IncomingMessage & { method?: string; body?: unknown },
  res: ServerResponse,
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch {
    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: 'Invalid JSON request body' }));
    return;
  }

  try {
    const { handleNotifyPlayer } = await import('../_lib/pushServer.js');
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
    const { status, result } = await handleNotifyPlayer(authHeader, body, reqOrigin);
    res.statusCode = status;
    res.end(JSON.stringify(result));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = (err as { code?: unknown } | null)?.code;
    res.statusCode = 500;
    res.end(
      JSON.stringify({
        ok: false,
        code: typeof code === 'string' ? code : 'FUNCTION_RUNTIME_ERROR',
        error: message
          .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+/g, '[redacted-email]')
          .slice(0, 320),
      }),
    );
  }
}
