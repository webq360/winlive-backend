import { randomBytes, createHash } from 'crypto';
import { EventEmitter } from 'events';
import type { createClient } from 'redis';
import mongoose from 'mongoose';
import { Router, type RequestHandler } from 'express';
import type { IJWTPayload } from '../types';

type Identity = IJWTPayload & { iat: number; exp: number };
type Client = ReturnType<typeof createClient>;
let redis: Client;
let subscriber: Client | undefined;
let changes: ReturnType<typeof mongoose.connection.watch> | undefined;
const events = new EventEmitter();
events.setMaxListeners(0);
const prefix = process.env.PORTAL_REDIS_PREFIX || 'winlive:portal:';
let pendingChange: NodeJS.Timeout | undefined;
const sessionKey = (id: string) => `${prefix}session:${createHash('sha256').update(id).digest('hex')}`;

export function publishPortalChange(): void {
  if (!redis?.isReady || pendingChange) return;
  pendingChange = setTimeout(() => {
    pendingChange = undefined;
    void redis.publish(`${prefix}changes`, 'changed').catch(() => console.error('Portal live notification failed.'));
  }, 300);
  pendingChange.unref();
}

export async function initializePortalServices(client: Client, watchDatabase = true): Promise<void> {
  redis = client;
  subscriber = client.duplicate();
  subscriber.on('error', () => console.error('Portal live subscription connection error.'));
  await subscriber.connect();
  await subscriber.subscribe(`${prefix}changes`, () => events.emit('changed'));
  // Replica sets (including Atlas) also notify us about writes from jobs and Socket.IO.
  if (!watchDatabase) return;
  changes = mongoose.connection.watch([], { fullDocument: 'default' });
  changes.on('change', publishPortalChange);
  changes.on('error', () => {
    console.warn('MongoDB live change stream unavailable; HTTP events and periodic refresh remain active.');
    void changes?.close().catch(() => {});
  });
}

export async function readPortalSession(id: string): Promise<Identity | null> {
  if (!/^[a-f0-9]{64}$/.test(id)) return null;
  const value = await redis.get(sessionKey(id));
  if (!value) return null;
  const identity = JSON.parse(value) as Identity;
  if (Date.now() >= identity.exp * 1000) return null;
  return identity;
}

export const portalMutationNotifications: RequestHandler = (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.path.startsWith('/api/portal/')) {
    res.once('finish', () => { if (res.statusCode >= 200 && res.statusCode < 300) publishPortalChange(); });
  }
  next();
};

export function createPortalRouter(authenticate: RequestHandler) {
  const portalRoutes = Router();
  portalRoutes.use(authenticate);
  portalRoutes.use((req, res, next) => {
    const identity = (req as any).user as Identity;
    if (identity.type !== 'employee' && !['admin', 'superadmin', 'moderator'].includes(identity.role)) {
      res.status(403).json({ success: false, message: 'Portal access required' });
      return;
    }
    res.set('Cache-Control', 'private, no-store, max-age=0');
    next();
  });

  portalRoutes.post('/session', async (req, res) => {
    try {
      if (!req.headers.authorization?.startsWith('Bearer ')) {
        res.status(401).json({ success: false, message: 'Sign in again to create a session' });
        return;
      }
      const identity = (req as any).user as Identity;
      const expiresAt = Math.min(identity.exp, identity.iat + 86400);
      const ttl = Math.floor(expiresAt - Date.now() / 1000);
      if (ttl <= 0) { res.sendStatus(401); return; }
      const id = randomBytes(32).toString('hex');
      await redis.set(sessionKey(id), JSON.stringify({ ...identity, exp: expiresAt }), { EX: ttl, NX: true });
      res.json({ success: true, data: { sessionId: id, expiresAt: expiresAt * 1000 } });
    } catch {
      res.status(503).json({ success: false, message: 'Session service unavailable' });
    }
  });

  portalRoutes.get('/session', (req, res) => {
    const identity = (req as any).user as Identity;
    res.json({ success: true, data: {
      kind: identity.type === 'employee' ? 'employee' : 'admin', expiresAt: identity.exp * 1000,
    } });
  });

  portalRoutes.delete('/session', async (req, res) => {
    try {
      const id = req.headers.authorization?.startsWith('Portal ') ? req.headers.authorization.slice(7) : '';
      if (id) await redis.del(sessionKey(id));
      res.json({ success: true });
    } catch {
      res.status(503).json({ success: false, message: 'Session service unavailable' });
    }
  });

  portalRoutes.get('/events', (req, res) => {
    const identity = (req as any).user as Identity;
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'private, no-store', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const send = () => { if (!res.writableEnded) res.write('event: changed\ndata: {}\n\n'); };
    const expired = setTimeout(() => {
      res.write('event: session-expired\ndata: {}\n\n');
      res.end();
    }, Math.max(0, identity.exp * 1000 - Date.now()));
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15000);
    events.on('changed', send);
    res.write('event: connected\ndata: {}\n\n');
    res.once('close', () => {
      clearTimeout(expired);
      clearInterval(heartbeat);
      events.off('changed', send);
    });
  });

  return portalRoutes;
}

export function closePortalServices(): void {
  if (pendingChange) clearTimeout(pendingChange);
  if (subscriber?.isOpen) subscriber.destroy();
  void changes?.close().catch(() => {});
}
