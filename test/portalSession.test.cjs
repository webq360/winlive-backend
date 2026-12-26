const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createClient } = require('redis');
const { createHash } = require('node:crypto');
const { generateAccessToken, generateRefreshToken, verifyAccessToken } = require('../src/utils/jwt.ts');
const { authMiddleware } = require('../src/middleware/auth.ts');
const {
  initializePortalServices, closePortalServices, createPortalRouter, portalMutationNotifications,
} = require('../src/services/portalSession.ts');

function memoryRedis() {
  const keys = new Map();
  const subscribers = new Map();
  const published = [];
  const store = {
    isReady: true, isOpen: true, keys, published,
    async get(key) {
      const entry = keys.get(key);
      return entry && entry.expiresAt > Date.now() ? entry.value : null;
    },
    async set(key, value, options) {
      assert.ok(options.EX > 0 && options.EX <= 86400);
      assert.equal(options.NX, true);
      keys.set(key, { value, expiresAt: Date.now() + options.EX * 1000 });
    },
    async del(key) { keys.delete(key); },
    async publish(channel, value) {
      published.push({ channel, value });
      subscribers.get(channel)?.(value);
    },
    duplicate: () => ({
      isOpen: true, on() {}, async connect() {},
      async subscribe(channel, callback) { subscribers.set(channel, callback); },
      destroy() { subscribers.clear(); },
    }),
  };
  return store;
}

async function server(t, redis = memoryRedis()) {
  await initializePortalServices(redis, false);
  const app = express();
  app.use(portalMutationNotifications);
  app.use('/api/portal', createPortalRouter(authMiddleware));
  app.post('/api/updated', (_req, res) => res.json({ success: true }));
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => new Promise(resolve => {
    closePortalServices();
    listener.close(resolve);
    listener.closeAllConnections();
  }));
  const request = (path, method = 'GET', authorization) => fetch(
    `http://127.0.0.1:${listener.address().port}${path}`, {
      method, headers: authorization ? { Authorization: authorization } : {},
    },
  );
  const token = generateAccessToken({ id: 'portal-admin', email: 'admin@example.test', role: 'admin' });
  return { redis, request, token };
}

test('admin and employee access/refresh tokens last 24 hours while mobile sessions retain their configured lifetime', () => {
  for (const payload of [
    { id: 'admin', email: 'admin@example.test', role: 'admin' },
    { id: 'employee', email: 'gm@example.test', role: 'GM', type: 'employee' },
  ]) {
    for (const generate of [generateAccessToken, generateRefreshToken]) {
      const claims = jwt.decode(generate(payload));
      assert.equal(claims.exp - claims.iat, 86400);
    }
  }
  const mobile = jwt.decode(generateAccessToken({ id: 'user', email: 'user@example.test', role: 'user' }));
  assert.equal(mobile.exp - mobile.iat, 7 * 86400);
});

test('previously issued long-lived administrator tokens are rejected at the 24-hour deadline', () => {
  const now = Math.floor(Date.now() / 1000);
  const original = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'portal-test-secret-only';
  try {
    const legacy = jwt.sign({ id: 'admin', role: 'admin', iat: now - 86401 }, process.env.JWT_SECRET, { expiresIn: '7d' });
    assert.throws(() => verifyAccessToken(legacy), /expired/);
  } finally {
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
  }
});

test('opaque sessions stay in Redis, reads do not renew TTL, logout revokes, and normal users cannot create portal sessions', async t => {
  const { request, redis, token } = await server(t);
  assert.equal((await request('/api/portal/session')).status, 401);
  const created = await request('/api/portal/session', 'POST', `Bearer ${token}`);
  assert.equal(created.status, 200);
  const { data } = await created.json();
  assert.match(data.sessionId, /^[a-f0-9]{64}$/);
  assert.ok(data.expiresAt <= Date.now() + 86400000);
  const entry = [...redis.keys.entries()][0];
  assert.ok(!entry[0].includes(data.sessionId));
  const expiry = entry[1].expiresAt;
  const authorization = `Portal ${data.sessionId}`;
  for (let i = 0; i < 2; i++) {
    const read = await request('/api/portal/session', 'GET', authorization);
    assert.equal(read.status, 200);
    assert.match(read.headers.get('cache-control'), /no-store/);
    assert.equal((await read.json()).data.expiresAt, data.expiresAt);
  }
  assert.equal(entry[1].expiresAt, expiry);
  assert.equal((await request('/api/portal/session', 'POST', authorization)).status, 401);
  assert.equal((await request('/api/portal/session', 'DELETE', authorization)).status, 200);
  assert.equal((await request('/api/portal/session', 'GET', authorization)).status, 401);
  const user = generateAccessToken({ id: 'user', email: 'user@example.test', role: 'user' });
  assert.equal((await request('/api/portal/session', 'POST', `Bearer ${user}`)).status, 403);
});

test('expired Redis sessions reject requests and Redis failure returns 503', async t => {
  const { request, redis, token } = await server(t);
  const result = await request('/api/portal/session', 'POST', `Bearer ${token}`);
  const { data } = await result.json();
  for (const entry of redis.keys.values()) entry.expiresAt = Date.now() - 1;
  assert.equal((await request('/api/portal/session', 'GET', `Portal ${data.sessionId}`)).status, 401);
  redis.get = async () => { throw new Error('Redis unavailable'); };
  assert.equal((await request('/api/portal/session', 'GET', `Portal ${data.sessionId}`)).status, 503);
});

test('authenticated live stream receives Redis notifications and successful writes publish invalidations', async t => {
  const { request, redis, token } = await server(t);
  assert.equal((await request('/api/portal/events')).status, 401);
  const response = await request('/api/portal/events', 'GET', `Bearer ${token}`);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const reader = response.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: connected/);
  await request('/api/updated', 'POST');
  await delay(400);
  assert.equal(redis.published.length, 1);
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: changed/);
  assert.equal(redis.published[0].value, 'changed');
  await reader.cancel();
});

test('real Redis persists fixed session TTLs, distributes notifications, and revokes logout sessions', {
  skip: !process.env.REDIS_TEST_URL,
}, async t => {
  const redis = createClient({ url: process.env.REDIS_TEST_URL });
  redis.on('error', () => {});
  await redis.connect();
  const { request, token } = await server(t, redis);
  t.after(() => { if (redis.isOpen) redis.destroy(); });
  const created = await request('/api/portal/session', 'POST', `Bearer ${token}`);
  assert.equal(created.status, 200);
  const { data } = await created.json();
  const key = `${process.env.PORTAL_REDIS_PREFIX || 'winlive:portal:'}session:${createHash('sha256').update(data.sessionId).digest('hex')}`;
  t.after(async () => {
    const cleanup = createClient({ url: process.env.REDIS_TEST_URL });
    cleanup.on('error', () => {});
    await cleanup.connect();
    try { await cleanup.del(key); } finally { cleanup.destroy(); }
  });
  const ttlBefore = await redis.pTTL(key);
  assert.ok(ttlBefore > 86300000 && ttlBefore <= 86400000);
  const authorization = `Portal ${data.sessionId}`;
  assert.equal((await request('/api/portal/session', 'GET', authorization)).status, 200);
  assert.ok(await redis.pTTL(key) <= ttlBefore);
  const stream = await request('/api/portal/events', 'GET', authorization);
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: connected/);
  await redis.publish(`${process.env.PORTAL_REDIS_PREFIX || 'winlive:portal:'}changes`, 'changed');
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: changed/);
  await reader.cancel();
  assert.equal((await request('/api/portal/session', 'DELETE', authorization)).status, 200);
  assert.equal(await redis.exists(key), 0);
  assert.equal((await request('/api/portal/session', 'GET', authorization)).status, 401);
});
