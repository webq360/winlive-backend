const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');
const express = require('express');
const { MemoryStore } = require('express-rate-limit');
const { createClient } = require('redis');
const {
  createRateLimitMiddleware, createRedisRateLimiting, getTrustProxy,
} = require('../src/middleware/rateLimit.ts');

async function serve(t, middleware, proxy = false) {
  const app = express();
  app.set('trust proxy', proxy);
  app.use(middleware);
  app.use((_req, res) => res.json({ success: true }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return (path, method = 'GET', headers = {}) => fetch(
    `http://127.0.0.1:${server.address().port}${path}`, { method, headers },
  );
}

function inMemory(t, env = {}, StoreClass = MemoryStore) {
  return createRateLimitMiddleware(() => {
    const store = new StoreClass();
    t.after(() => store.shutdown());
    return store;
  }, env);
}

test('API budget blocks aliases, emits retry headers, and excludes health/preflight/static', async (t) => {
  const request = await serve(t, inMemory(t, { RATE_LIMIT_MAX: '2' }));
  assert.equal((await request('/api/users')).status, 200);
  assert.equal((await request('/user/dashboard')).status, 200);
  const blocked = await request('/employees');
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.ok(blocked.headers.get('ratelimit'));
  assert.equal((await blocked.json()).success, false);
  for (const path of ['/health', '/api/health', '/uploads/images/example.jpg']) {
    assert.equal((await request(path)).status, 200);
  }
  assert.equal((await request('/api/users', 'OPTIONS')).status, 200);
});

test('authentication budget covers user/admin/employee aliases without limiting normal profile reads', async (t) => {
  const request = await serve(t, inMemory(t, { AUTH_RATE_LIMIT_MAX: '2' }));
  assert.equal((await request('/api/auth/user/login', 'POST')).status, 200);
  assert.equal((await request('/employees/login', 'POST')).status, 200);
  for (const path of ['/api/employees/verify-login-token', '/api/auth/admin/login', '/api/auth/user/verify-pay-password']) {
    assert.equal((await request(path, 'POST')).status, 429);
  }
  assert.equal((await request('/api/auth/user/me')).status, 200);
});

test('OTP requests and confirmation share a stricter budget', async (t) => {
  const request = await serve(t, inMemory(t, { OTP_RATE_LIMIT_MAX: '1' }));
  assert.equal((await request('/api/auth/user/bind-email/request-otp', 'POST')).status, 200);
  assert.equal((await request('/api/auth/user/bind-email/confirm', 'POST')).status, 429);
  assert.equal((await request('/api/auth/admin/forgot-password', 'POST')).status, 429);
  assert.equal((await request('/api/auth/user/login', 'POST')).status, 200);
});

test('trusted proxy separates client IPs and window expiry restores the budget', async (t) => {
  const request = await serve(t, inMemory(t, {
    RATE_LIMIT_MAX: '1', RATE_LIMIT_WINDOW_MS: '300',
  }), 1);
  const first = { 'X-Forwarded-For': '192.0.2.1' };
  assert.equal((await request('/api/users', 'GET', first)).status, 200);
  assert.equal((await request('/api/users', 'GET', first)).status, 429);
  assert.equal((await request('/api/users', 'GET', { 'X-Forwarded-For': '192.0.2.2' })).status, 200);
  await delay(350);
  assert.equal((await request('/api/users', 'GET', first)).status, 200);
});

test('store outages return generic 503 instead of allowing traffic', async (t) => {
  class FailedStore extends MemoryStore {
    async increment() { throw new Error('private Redis connection details'); }
  }
  const request = await serve(t, inMemory(t, {}, FailedStore));
  const response = await request('/api/users');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '5');
  assert.doesNotMatch(await response.text(), /private Redis/);
});

test('validates configuration and requires production Redis', async () => {
  assert.equal(getTrustProxy({}), false);
  assert.equal(getTrustProxy({ TRUST_PROXY: '1' }), 1);
  assert.deepEqual(getTrustProxy({ TRUST_PROXY: 'loopback,10.0.0.0/8' }), ['loopback', '10.0.0.0/8']);
  assert.throws(() => getTrustProxy({ TRUST_PROXY: 'true' }), /TRUST_PROXY/);
  assert.throws(() => createRateLimitMiddleware(() => new MemoryStore(), { RATE_LIMIT_MAX: '0' }), /RATE_LIMIT_MAX/);
  await assert.rejects(createRedisRateLimiting({ NODE_ENV: 'production' }).initialize(), /REDIS_URL/);
});

test('real Redis shares counters between instances, expires keys, and fails closed', {
  skip: !process.env.REDIS_TEST_URL,
}, async (t) => {
  const prefix = `winlive:test:rate-limit:${randomUUID()}:`;
  const env = {
    REDIS_URL: process.env.REDIS_TEST_URL,
    RATE_LIMIT_PREFIX: prefix,
    AUTH_RATE_LIMIT_MAX: '2', AUTH_RATE_LIMIT_WINDOW_MS: '1000',
  };
  const first = createRedisRateLimiting(env);
  const second = createRedisRateLimiting(env);
  t.after(() => { first.close(); second.close(); });
  const cleanup = createClient({ url: env.REDIS_URL });
  cleanup.on('error', () => {});
  await cleanup.connect();
  t.after(async () => {
    try {
      const keys = await cleanup.keys(`${prefix}*`);
      if (keys.length) await cleanup.del(keys);
    } finally { cleanup.destroy(); }
  });
  await Promise.all([first.initialize(), second.initialize()]);
  const a = await serve(t, first.middleware);
  const b = await serve(t, second.middleware);
  assert.equal((await a('/employees/login', 'POST')).status, 200);
  assert.equal((await b('/api/employees/login', 'POST')).status, 200);
  assert.equal((await a('/api/auth/admin/login', 'POST')).status, 429);
  const keys = await cleanup.keys(`${prefix}auth:*`);
  assert.equal(keys.length, 1);
  assert.ok(await cleanup.pTTL(keys[0]) > 0);
  await delay(1100);
  assert.equal((await b('/api/auth/admin/login', 'POST')).status, 200);
  first.close();
  assert.equal((await a('/api/users')).status, 503);
});
