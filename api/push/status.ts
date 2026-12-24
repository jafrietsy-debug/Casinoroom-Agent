import type { IncomingMessage, ServerResponse } from 'http';

export default async function handler(
  req: IncomingMessage & { method?: string },
  res: ServerResponse & { status?: (code: number) => unknown; json?: (data: unknown) => void },
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  try {
    const mod = await import('../_lib/pushServer.js');
    const status = await mod.getPushConfigurationStatusAsync();
    res.statusCode = 200;
    res.end(JSON.stringify({ ...status, nodeVersion: process.version }));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = (err as { code?: unknown } | null)?.code;
    res.statusCode = 500;
    res.end(
      JSON.stringify({
        configured: false,
        firestoreReachable: false,
        nodeVersion: process.version,
        diagnosticCode: typeof code === 'string' ? code : 'FUNCTION_RUNTIME_ERROR',
        diagnosticDetail: message
          .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+/g, '[redacted-email]')
          .slice(0, 320),
      }),
    );
  }
}
