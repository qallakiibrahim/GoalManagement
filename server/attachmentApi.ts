import { Buffer } from 'node:buffer';
import express, { Request, Response, Router } from 'express';
import {
  MAX_ATTACHMENT_BYTES,
  SharedAttachmentService,
  VerifiedServerUser,
} from './attachmentService';

export type BearerTokenVerifier = (token: string) => Promise<VerifiedServerUser | null>;

export interface AttachmentApiHealthInfo {
  sharedStorageEnabled: boolean;
  mode: 'firebase_staging_cloud' | 'isolated_emulator_harness' | 'disabled_not_provisioned';
  reason?: string;
  activeProjectId: string;
  sharedWithPublishedApp: boolean;
  storageBucketConfigured: boolean;
}

export interface AttachmentApiOptions {
  service: SharedAttachmentService | null;
  verifyBearerToken: BearerTokenVerifier;
  health: AttachmentApiHealthInfo;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function sanitizeHeaderFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'image';
}

/**
 * Express router implementing the private, server-authorized PulseCard attachment API:
 *   GET    /health
 *   POST   /init
 *   PUT    /upload/:attachmentId?workspaceId=...&cardId=...
 *   POST   /finalize
 *   GET    /list?workspaceId=...&cardId=...
 *   GET    /:attachmentId/content?workspaceId=...&cardId=...
 *   DELETE /:attachmentId?workspaceId=...&cardId=...
 *   POST   /cleanup-orphans
 */
export function createAttachmentApiRouter(options: AttachmentApiOptions): Router {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(options.health);
  });

  const requireEnabled = (_req: Request, res: Response): SharedAttachmentService | null => {
    if (!options.service || !options.health.sharedStorageEnabled) {
      res.status(503).json({
        ok: false,
        errorCode: 'shared_storage_unavailable',
        mode: options.health.mode,
        reason: options.health.reason || 'staging_not_configured',
        message:
          'Shared cloud attachment storage is not enabled in this environment. Local IndexedDB pilot attachments remain preserved.',
      });
      return null;
    }
    return options.service;
  };

  const authenticate = async (req: Request, res: Response): Promise<VerifiedServerUser | null> => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ ok: false, errorCode: 'unauthenticated' });
      return null;
    }
    try {
      const verified = await options.verifyBearerToken(token);
      if (!verified || !verified.uid) {
        res.status(401).json({ ok: false, errorCode: 'unauthenticated' });
        return null;
      }
      if (!verified.emailVerified) {
        res.status(401).json({ ok: false, errorCode: 'email_not_verified' });
        return null;
      }
      return verified;
    } catch {
      res.status(401).json({ ok: false, errorCode: 'unauthenticated' });
      return null;
    }
  };

  // Phase 1: Initialize pending attachment metadata
  router.post('/init', express.json({ limit: '32kb' }), async (req: Request, res: Response) => {
    const service = requireEnabled(req, res);
    if (!service) return;
    const user = await authenticate(req, res);
    if (!user) return;

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    // Strictly ignore any client-supplied role/rolePreview/scope/storagePath
    const result = await service.initUpload(user, {
      workspaceId: String(body.workspaceId || ''),
      cardId: String(body.cardId || ''),
      fileName: String(body.fileName || ''),
      declaredMimeType: String(body.declaredMimeType || ''),
      declaredSizeBytes: Number(body.declaredSizeBytes),
      expectedSha256Hex: typeof body.expectedSha256Hex === 'string' ? body.expectedSha256Hex : undefined,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(result.httpStatus).json(result);
  });

  // Phase 2a: Upload private binary payload (accepts slightly over 5 MB so service returns deterministic 413 file_too_large)
  router.put(
    '/upload/:attachmentId',
    express.raw({ type: '*/*', limit: MAX_ATTACHMENT_BYTES + 256 * 1024 }),
    async (req: Request, res: Response) => {
      const service = requireEnabled(req, res);
      if (!service) return;
      const user = await authenticate(req, res);
      if (!user) return;

      const workspaceId = String(req.query.workspaceId || '');
      const cardId = String(req.query.cardId || '');
      const attachmentId = String(req.params.attachmentId || '');
      const rawBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const bytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);

      const result = await service.uploadBinary(user, {
        workspaceId,
        cardId,
        attachmentId,
        contentType: String(req.headers['content-type'] || ''),
        bytes,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.status(result.httpStatus).json(result);
    }
  );

  // Express payload-too-large handler for PUT /upload/:attachmentId
  router.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    const status = (err as { status?: number })?.status;
    if (status === 413) {
      res.status(413).json({ ok: false, errorCode: 'file_too_large' });
      return;
    }
    next(err);
  });

  // Phase 2b: Idempotent finalize
  router.post('/finalize', express.json({ limit: '16kb' }), async (req: Request, res: Response) => {
    const service = requireEnabled(req, res);
    if (!service) return;
    const user = await authenticate(req, res);
    if (!user) return;

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await service.finalizeUpload(user, {
      workspaceId: String(body.workspaceId || ''),
      cardId: String(body.cardId || ''),
      attachmentId: String(body.attachmentId || ''),
      expectedSha256Hex: typeof body.expectedSha256Hex === 'string' ? body.expectedSha256Hex : undefined,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(result.httpStatus).json(result);
  });

  // List authorized ready attachments for a card
  router.get('/list', async (req: Request, res: Response) => {
    const service = requireEnabled(req, res);
    if (!service) return;
    const user = await authenticate(req, res);
    if (!user) return;

    const result = await service.listAttachments(user, {
      workspaceId: String(req.query.workspaceId || ''),
      cardId: String(req.query.cardId || ''),
    });

    res.setHeader('Cache-Control', 'private, no-store');
    res.status(result.httpStatus).json(result);
  });

  // Private authenticated binary stream (zero public download tokens)
  router.get('/:attachmentId/content', async (req: Request, res: Response) => {
    const service = requireEnabled(req, res);
    if (!service) return;
    const user = await authenticate(req, res);
    if (!user) return;

    const result = await service.readAttachmentBinary(user, {
      workspaceId: String(req.query.workspaceId || ''),
      cardId: String(req.query.cardId || ''),
      attachmentId: String(req.params.attachmentId || ''),
    });

    if (!result.ok || !result.data) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.httpStatus).json({ ok: false, errorCode: result.errorCode });
      return;
    }

    const { meta, bytes } = result.data;
    res.status(200);
    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('Content-Length', String(bytes.byteLength));
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeHeaderFilename(meta.safeFileName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Attachment-Sha256', meta.sha256Hex);
    res.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  });

  // Delete attachment (metadata -> deleted, private binary purged)
  router.delete('/:attachmentId', async (req: Request, res: Response) => {
    const service = requireEnabled(req, res);
    if (!service) return;
    const user = await authenticate(req, res);
    if (!user) return;

    const result = await service.deleteAttachment(user, {
      workspaceId: String(req.query.workspaceId || ''),
      cardId: String(req.query.cardId || ''),
      attachmentId: String(req.params.attachmentId || ''),
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(result.httpStatus).json(result);
  });

  // Admin orphan cleanup endpoint
  router.post('/cleanup-orphans', express.json({ limit: '16kb' }), async (req: Request, res: Response) => {
    const service = requireEnabled(req, res);
    if (!service) return;
    const user = await authenticate(req, res);
    if (!user) return;

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await service.cleanupExpiredOrphans(user, {
      workspaceId: String(body.workspaceId || ''),
      nowIso: typeof body.nowIso === 'string' ? body.nowIso : undefined,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(result.httpStatus).json(result);
  });

  return router;
}

export function createAttachmentApiApp(options: AttachmentApiOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api/attachments', createAttachmentApiRouter(options));
  return app;
}
