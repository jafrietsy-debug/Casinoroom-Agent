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

  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;

  try {
    const mod = await import('../_lib/aiAgentServer.js');

    if (req.method === 'GET') {
      const { status, result } = await mod.handleGetAiTrainingConfig(authHeader);
      res.statusCode = status;
      res.end(JSON.stringify(result));
      return;
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: 'Invalid JSON request body' }));
        return;
      }

      const obj = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
      if (req.method === 'POST' && obj.action === 'test') {
        const { status, result } = await mod.handleTestAiTrainingReply(authHeader, obj);
        res.statusCode = status;
        res.end(JSON.stringify(result));
        return;
      }

      const { status, result } = await mod.handleSaveAiTrainingConfig(authHeader, obj);
      res.statusCode = status;
      res.end(JSON.stringify(result));
      return;
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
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
