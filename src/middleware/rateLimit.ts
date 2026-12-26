import { Router, type RequestHandler, type ErrorRequestHandler } from 'express';
import { rateLimit, type Store } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { createClient } from 'redis';

type Environment = NodeJS.ProcessEnv;
type StoreFactory = (name: string) => Store;

function positiveInteger(env: Environment, key: string, fallback: number): number {
  const value = env[key] === undefined ? fallback : Number(env[key]);
  if (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647) {
    throw new Error(`${key} must be a positive integer no greater than 2147483647.`);
  }
  return value;
}

export function getTrustProxy(env: Environment = process.env): false | number | string[] {
  const value = env.TRUST_PROXY?.trim();
  if (!value || value === 'false' || value === '0') return false;
  if (/^[1-9]\d*$/.test(value)) return positiveInteger(env, 'TRUST_PROXY', 1);
  if (value === 'true') throw new Error('TRUST_PROXY must specify trusted proxy IPs/CIDRs or an exact hop count.');
  return value.split(',').map((entry) => entry.trim());
}

/** Separate stores keep API, authentication, and OTP counters independent. */
export function createRateLimitMiddleware(
  makeStore: StoreFactory,
  env: Environment = process.env,
): RequestHandler {
  const router = Router();
  const limiter = (name: string, windowMs: number, limit: number) => rateLimit({
    windowMs,
    limit,
    store: makeStore(name),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    passOnStoreError: false,
    skip: (req) => req.method === 'OPTIONS' || (name === 'api' && req.path === '/health'),
    message: { success: false, message: 'Too many requests. Please try again later.' },
  });
  const api = limiter('api', positiveInteger(env, 'RATE_LIMIT_WINDOW_MS', 60000),
    positiveInteger(env, 'RATE_LIMIT_MAX', 600));
  const auth = limiter('auth', positiveInteger(env, 'AUTH_RATE_LIMIT_WINDOW_MS', 900000),
    positiveInteger(env, 'AUTH_RATE_LIMIT_MAX', 20));
  const otp = limiter('otp', positiveInteger(env, 'OTP_RATE_LIMIT_WINDOW_MS', 900000),
    positiveInteger(env, 'OTP_RATE_LIMIT_MAX', 5));

  router.use(['/api', '/employees', '/user/dashboard'], api);
  router.post([
    '/api/auth/user/register', '/api/auth/user/login',
    '/api/auth/user/google-check', '/api/auth/user/google-login',
    '/api/auth/admin/login',
    '/api/auth/user/forgot-password', '/api/auth/user/reset-password',
    '/api/auth/admin/forgot-password', '/api/auth/admin/reset-password',
    '/api/auth/user/set-password', '/api/auth/user/set-pay-password',
    '/api/auth/user/verify-pay-password', '/api/auth/user/verify-email',
    '/api/auth/user/bind-email/request-otp', '/api/auth/user/bind-email/confirm',
    '/api/employees/login', '/api/employees/verify-login-token',
    '/employees/login', '/employees/verify-login-token',
  ], auth);
  router.post([
    '/api/auth/user/forgot-password', '/api/auth/admin/forgot-password',
    '/api/auth/user/bind-email/request-otp', '/api/auth/user/bind-email/confirm',
  ], otp);

  // Store failures must not silently disable protection or expose Redis errors.
  const unavailable: ErrorRequestHandler = (_error, _req, res, _next) => {
    res.status(503).set('Retry-After', '5').json({
      success: false,
      message: 'Request protection is temporarily unavailable. Please try again shortly.',
    });
  };
  router.use(unavailable);
  return router;
}

/** Connect before accepting traffic; never fall back to per-process counters. */
export function createRedisRateLimiting(env: Environment = process.env) {
  let middleware: RequestHandler | undefined;
  let client: ReturnType<typeof createClient> | undefined;
  return {
    middleware: ((req, res, next) => {
      if (middleware) return middleware(req, res, next);
      res.status(503).json({ success: false, message: 'Server is starting. Please try again shortly.' });
    }) as RequestHandler,
    async initialize(): Promise<void> {
      const url = env.REDIS_URL?.trim() || (env.NODE_ENV !== 'production' ? 'redis://127.0.0.1:6379' : '');
      if (!url) throw new Error('REDIS_URL must be configured in production for rate limiting.');
      client = createClient({
        url,
        disableOfflineQueue: true,
        socket: {
          connectTimeout: 5000,
          reconnectStrategy: (retries) => retries >= 5 ? false : Math.min(200 * 2 ** retries, 3000),
        },
      });
      let reportedConnectionError = false;
      client.on('error', () => {
        if (reportedConnectionError) return;
        reportedConnectionError = true;
        console.error('Redis is unavailable. For local development run npm run redis:start; otherwise check REDIS_URL and the Redis service.');
      });
      client.on('ready', () => { reportedConnectionError = false; });
      await client.connect();
      const connected = client;
      const prefix = env.RATE_LIMIT_PREFIX?.trim() || 'winlive:rate-limit:';
      middleware = createRateLimitMiddleware((name) => new RedisStore({
        prefix: `${prefix}${name}:`,
        sendCommand: async (...args: string[]) => connected.sendCommand(args, {
          timeout: 2000,
          abortSignal: AbortSignal.timeout(2000),
        }) as Promise<RedisReply>,
      }), env);
      console.log('Redis rate limiting enabled.');
    },
    close(): void {
      if (client?.isOpen) client.destroy();
    },
    getClient() {
      if (!client?.isReady) throw new Error('Redis is not ready.');
      return client;
    },
  };
}
