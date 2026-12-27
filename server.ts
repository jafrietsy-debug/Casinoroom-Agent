import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import { register } from 'node:module';
import path from 'path';

const JS_TO_TS_RESOLVE_HOOK = `
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      err &&
      err.code === 'ERR_MODULE_NOT_FOUND' &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      specifier.endsWith('.js')
    ) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    throw err;
  }
}
`;

let resolverRegistered = false;
function ensureJsToTsResolver() {
  if (resolverRegistered) return;
  resolverRegistered = true;
  register(`data:text/javascript;base64,${Buffer.from(JS_TO_TS_RESOLVE_HOOK).toString('base64')}`);
}

function injectAdminHeadLinks(html: string): string {
  return html
    .replace('href="/manifest.webmanifest"', 'href="/admin-manifest.webmanifest"')
    .replace('href="/apple-touch-icon.png"', 'href="/admin-apple-touch-icon.png"')
    .replace('content="MILON"', 'content="MILON Admin"');
}

async function startServer() {
  ensureJsToTsResolver();

  const [
    {
      getPushConfigurationStatusAsync,
      handleAdminTestPush,
      handleNotifyAdmin,
      handleNotifyPlayer,
    },
    {
      handleClaimInstallBonus,
      handleCreateCashoutRequest,
      handleListPlayerCashouts,
      handleRecordInstall,
    },
    {
      handleAiAgentReply,
      handleDismissPaymentAlert,
      handleGetAiTrainingConfig,
      handleGetPaymentAlerts,
      handleSaveAiTrainingConfig,
      handleTestAiTrainingReply,
    },
    { handleSyncPlayerCountry },
  ] = await Promise.all([
    import('./api/_lib/pushServer.ts'),
    import('./api/_lib/hubServer.ts'),
    import('./api/_lib/aiAgentServer.ts'),
    import('./api/_lib/geoServer.ts'),
  ]);

  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '64kb' }));

  app.get('/api/push/status', async (_req, res) => {
    const status = await getPushConfigurationStatusAsync();
    res.json(status);
  });

  const getRequestOrigin = (req: express.Request): string | undefined => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (originHeader.startsWith('https://')) return originHeader;
    const host =
      (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) ||
      req.headers.host ||
      '';
    const proto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : req.protocol;
    if (host && proto === 'https') return `https://${host}`;
    return undefined;
  };

  app.post('/api/push/notify-admin', async (req, res) => {
    const { status, result } = await handleNotifyAdmin(req.body, getRequestOrigin(req));
    res.status(status).json(result);
  });

  app.post('/api/push/notify-player', async (req, res) => {
    const authHeader = req.headers.authorization;
    const { status, result } = await handleNotifyPlayer(
      authHeader,
      req.body,
      getRequestOrigin(req),
    );
    res.status(status).json(result);
  });

  app.post('/api/push/test', async (req, res) => {
    const authHeader = req.headers.authorization;
    const { status, result } = await handleAdminTestPush(authHeader, getRequestOrigin(req));
    res.status(status).json(result);
  });

  app.post('/api/install/record', async (req, res) => {
    const { status, result } = await handleRecordInstall(req.body);
    res.status(status).json(result);
  });

  app.post('/api/bonus/claim', async (req, res) => {
    const { status, result } = await handleClaimInstallBonus(req.body);
    res.status(status).json(result);
  });

  app.post('/api/cashout/request', async (req, res) => {
    const { status, result } = await handleCreateCashoutRequest(req.body);
    res.status(status).json(result);
  });

  app.get('/api/cashout/list', async (req, res) => {
    const playerId = typeof req.query.playerId === 'string' ? req.query.playerId : '';
    const { status, result } = await handleListPlayerCashouts(playerId);
    res.status(status).json(result);
  });

  app.post('/api/chat/ai-reply', async (req, res) => {
    const { status, result } = await handleAiAgentReply(req.body, getRequestOrigin(req));
    res.status(status).json(result);
  });

  app.get('/api/chat/ai-training', async (req, res) => {
    const { status, result } = await handleGetAiTrainingConfig(req.headers.authorization);
    res.status(status).json(result);
  });

  app.put('/api/chat/ai-training', async (req, res) => {
    const { status, result } = await handleSaveAiTrainingConfig(req.headers.authorization, req.body);
    res.status(status).json(result);
  });

  app.post('/api/chat/ai-training', async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    if (body.action === 'test') {
      const { status, result } = await handleTestAiTrainingReply(
        req.headers.authorization,
        body,
      );
      res.status(status).json(result);
      return;
    }
    const { status, result } = await handleSaveAiTrainingConfig(req.headers.authorization, body);
    res.status(status).json(result);
  });

  app.get('/api/chat/payment-alerts', async (req, res) => {
    const { status, result } = await handleGetPaymentAlerts(req.headers.authorization);
    res.status(status).json(result);
  });

  app.post('/api/chat/payment-alerts', async (req, res) => {
    const { status, result } = await handleDismissPaymentAlert(
      req.headers.authorization,
      req.body,
    );
    res.status(status).json(result);
  });

  app.post('/api/geo/player-country', async (req, res) => {
    const { status, result } = await handleSyncPlayerCountry(
      req.body,
      req.headers,
      req.socket?.remoteAddress,
    );
    res.status(status).json(result);
  });

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      }),
    );

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        if (req.path.startsWith('/admin')) {
          const rawHtml = fs.readFileSync(indexPath, 'utf8');
          res.type('html').send(injectAdminHeadLinks(rawHtml));
        } else {
          res.sendFile(indexPath);
        }
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`MILON server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MILON server:', err);
  process.exit(1);
});
