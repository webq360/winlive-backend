const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');
const { default: gameRoutes } = require('../src/routes/gameRoutes.ts');
const { default: safetySupportRoutes } = require('../src/routes/safetySupportRoutes.ts');
const { generateAccessToken } = require('../src/utils/jwt.ts');
const { Game } = require('../src/models/Game.ts');
const { GameHistory } = require('../src/models/GameHistory.ts');

const uri = process.env.MONGODB_TEST_URI;

test('game visibility, lifecycle, launch and moderation', { skip: !uri }, async (t) => {
  const dbName = 'winlive_games_test_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(uri, { dbName });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  let catalogChanges = 0;
  const app = express();
  app.set('socketService', { emitGameCatalogChanged: () => catalogChanges++ });
  app.use(express.json());
  app.use('/api/games', gameRoutes);
  app.use('/api/safety', safetySupportRoutes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));

  const adminToken = generateAccessToken({ id: 'catalog-admin', email: 'admin@example.test', role: 'admin' });
  const userToken = generateAccessToken({ id: 'catalog-user', email: 'user@example.test', role: 'user' });
  async function request(path, { token, method = 'GET', body, base = '/api/games' } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch('http://127.0.0.1:' + server.address().port + base + path, {
      method,
      headers,
      body: JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  }

  assert.deepEqual((await request('/catalog')).data, { enabled: true, games: [] });
  assert.equal((await request('/manage')).status, 401);
  assert.equal((await request('/manage', { token: userToken })).status, 403);
  assert.equal((await request('/settings', { token: userToken, method: 'PATCH', body: { enabled: false } })).status, 403);
  assert.equal((await request('/settings', { token: adminToken, method: 'PATCH', body: { enabled: 'false' } })).status, 400);

  const create = (body) => request('/', { token: adminToken, method: 'POST', body });
  assert.equal((await create({ name: 'Invalid URL', link: 'file:///tmp/game' })).status, 400);
  const active = await create({
    name: 'Tile Rally', link: 'https://games.example.test/rally', image: '/uploads/rally.webp',
    category: 'Puzzle', minWinPercent: 0, maxWinPercent: 0, totalPlayed: 900,
  });
  assert.equal(active.status, 201, JSON.stringify(active));
  assert.equal(active.data.maxWinPercent, 0);
  assert.equal(active.data.totalPlayed, 0);
  const id = active.data.id;
  const inactive = await create({ name: 'Hidden', link: 'https://games.example.test/hidden', status: 'inactive' });
  assert.equal(inactive.status, 201);
  await Game.create({ name: 'Legacy placeholder', link: '/games/placeholder' });
  assert.deepEqual((await request('/catalog')).data.games, [{
    id, name: 'Tile Rally', image: '/uploads/rally.webp', category: 'Puzzle',
  }]);
  assert.equal((await request('/?search=%5B')).status, 200);
  assert.equal((await request('/' + inactive.data.id + '/launch')).status, 404);
  assert.equal((await request('/' + id + '/launch')).data.link, 'https://games.example.test/rally');
  assert.equal((await request('/record-play', { token: userToken, method: 'POST', body: { gameId: id, winCoins: 500 } })).status, 403);
  assert.equal(await GameHistory.countDocuments(), 0);

  const report = (body, token) => request('/reports', {
    base: '/api/safety', token, method: 'POST', body: { reportType: 'game', reportedId: id, ...body },
  });
  assert.equal((await report({ reason: 'Other' })).status, 401);
  assert.equal((await report({ reason: '   ' }, userToken)).status, 400);
  assert.equal((await report({ reportedId: String(new mongoose.Types.ObjectId()), reason: 'Other' }, userToken)).status, 404);
  const sent = await report({
    reason: 'Other', description: '  A review request  ',
    reporterId: 'untrusted-reporter', reportedName: 'Untrusted game name',
  }, userToken);
  assert.equal(sent.status, 201, JSON.stringify(sent));
  const queue = () => request('/reports?reportType=game&status=pending', { base: '/api/safety', token: adminToken });
  const [pending] = (await queue()).data;
  assert.equal(pending.id, sent.data.reportId);
  assert.equal(pending.reporterId, 'catalog-user');
  assert.equal(pending.reportedName, 'Tile Rally');
  assert.equal(pending.description, 'A review request');
  const reviewed = await request('/reports/' + pending.id + '/action', {
    base: '/api/safety', token: adminToken, method: 'PUT', body: { status: 'reviewed', action: 'Reviewed' },
  });
  assert.equal(reviewed.data.status, 'reviewed');
  assert.deepEqual((await queue()).data, []);

  const setVisibility = (enabled) => request('/settings', { token: adminToken, method: 'PATCH', body: { enabled } });
  assert.equal((await setVisibility(false)).data.enabled, false);
  assert.equal((await request('/settings')).data.enabled, false);
  assert.deepEqual((await request('/catalog')).data, { enabled: false, games: [] });
  assert.deepEqual((await request('/')).data, []);
  assert.equal((await request('/' + id)).status, 404);
  assert.equal((await request('/' + id + '/launch', { token: adminToken })).status, 404);
  assert.equal((await request('/manage', { token: adminToken })).data.length, 3);

  const edited = await request('/' + id, {
    token: adminToken,
    method: 'PUT',
    body: { name: 'Tile Rally 2', link: 'https://games.example.test/new-rally', totalPlayed: 999 },
  });
  assert.equal(edited.data.name, 'Tile Rally 2');
  assert.equal(edited.data.totalPlayed, 0);
  assert.equal((await setVisibility(true)).data.enabled, true);
  assert.equal((await request('/' + id + '/launch')).data.link, 'https://games.example.test/new-rally');

  const setStatus = (status) => request('/' + id + '/status', { token: adminToken, method: 'PATCH', body: { status } });
  assert.equal((await setStatus('inactive')).data.status, 'inactive');
  assert.equal((await setStatus('inactive')).data.status, 'inactive');
  assert.deepEqual((await request('/catalog')).data.games, []);
  assert.equal((await request('/' + id + '/launch')).status, 404);
  assert.equal((await setStatus('active')).data.status, 'active');
  assert.equal((await request('/' + id, { token: adminToken, method: 'DELETE' })).status, 200);
  assert.equal((await request('/' + id + '/launch')).status, 404);
  assert.equal(catalogChanges, 9);
});
