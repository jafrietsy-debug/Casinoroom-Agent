import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {
  getPushConfigurationStatusAsync,
  handleAdminTestPush,
  handleNotifyAdmin,
  handleNotifyPlayer,
} from './api/_lib/pushServer.ts';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '64kb' }));

  app.get('/api/push/status', async (_req, res) => {
    const status = await getPushConfigurationStatusAsync();
    res.json(status);
  });

  app.post('/api/push/notify-admin', async (req, res) => {
    const { status, result } = await handleNotifyAdmin(req.body);
    res.status(status).json(result);
  });

  app.post('/api/push/notify-player', async (req, res) => {
    const authHeader = req.headers.authorization;
    const { status, result } = await handleNotifyPlayer(authHeader, req.body);
    res.status(status).json(result);
  });

  app.post('/api/push/test', async (req, res) => {
    const authHeader = req.headers.authorization;
    const { status, result } = await handleAdminTestPush(authHeader);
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
        res.sendFile(indexPath);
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
