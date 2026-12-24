import path from 'node:path';
import process from 'node:process';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createAttachmentApiRouter } from './server/attachmentApi';
import { resolveSharedAttachmentBackend } from './server/firebaseStagingBackend';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const port = Number(process.env.PORT || 3000);

  const backend = await resolveSharedAttachmentBackend();
  app.use(
    '/api/attachments',
    createAttachmentApiRouter({
      service: backend.service,
      verifyBearerToken: backend.verifyBearerToken,
      health: backend.health,
    })
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(
      `[SafeQMS] Server listening on port ${port} (shared attachments: ${backend.health.mode})`
    );
  });
}

startServer().catch((err) => {
  console.error('[SafeQMS] Server startup failed:', err);
  process.exit(1);
});
