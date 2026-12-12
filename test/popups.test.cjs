const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');
const { default: contentRoutes } = require('../src/routes/contentRoutes.ts');
const { Popup } = require('../src/models/Popup.ts');
const { generateAccessToken } = require('../src/utils/jwt.ts');

const uri = process.env.MONGODB_TEST_URI;

test('publishes scheduled Home popups and only exposes eligible campaigns to app users', { skip: !uri }, async (t) => {
  await mongoose.connect(uri, { dbName: 'winlive_popups_test_' + randomUUID().replaceAll('-', '') });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  const app = express();
  const published = [];
  app.set('socketService', { getIO: () => ({ emit: (event) => published.push(event) }) });
  app.use(express.json());
  app.use('/content', contentRoutes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const admin = generateAccessToken({ id: 'popup-admin', email: 'admin@example.test', role: 'admin' });
  const user = generateAccessToken({ id: 'popup-user', email: 'user@example.test', role: 'user' });
  const root = 'http://127.0.0.1:' + server.address().port + '/content/popups';
  const request = async (path = '', { token, method = 'GET', body } = {}) => {
    const response = await fetch(root + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  };
  const create = (body, token = admin) => request('', { token, method: 'POST', body: {
    title: 'Home announcement', image: 'https://example.test/popup.webp', ...body,
  } });

  assert.equal((await request('/home')).status, 401);
  assert.equal((await request('', { token: user })).status, 403);
  assert.equal((await create({}, user)).status, 403);
  assert.equal((await create({ targetType: 'url', targetValue: 'http://example.test' })).status, 400);
  assert.equal((await create({ targetType: 'chat_room' })).status, 400);
  const future = new Date(Date.now() + 120000).toISOString();
  const expired = new Date(Date.now() - 120000).toISOString();
  assert.equal((await create({ startDate: future, endDate: expired })).status, 400);

  const action = await create({ targetType: 'url', targetValue: 'https://example.test/event', order: 4 });
  const first = await create({ title: 'Daily announcement', triggerEvent: 'once_daily', order: 2 });
  const scheduled = await create({ startDate: future });
  await create({ endDate: expired });
  await create({ status: 'inactive' });
  await Popup.create({ title: 'Legacy embedded image', image: 'data:image/png;base64,aA==', order: 0 });
  assert.equal(published.length, 5);

  const home = await request('/home', { token: user });
  assert.equal(home.status, 200);
  assert.deepEqual(home.data.map(({ id }) => id), [first.data.id, action.data.id]);
  assert.equal(home.data[0].triggerEvent, 'once_daily');
  assert.equal(home.data[1].targetValue, 'https://example.test/event');
  assert(home.nextRefreshMs > 0 && home.nextRefreshMs <= 120000);
  assert.equal(home.data[0].viewsCount, undefined);

  assert.equal((await request(`/${scheduled.data.id}/view`, { token: user, method: 'POST' })).status, 404);
  assert.equal((await request(`/${first.data.id}/view`, { token: user, method: 'POST' })).data.viewsCount, 1);
  assert.equal((await request(`/${first.data.id}/click`, { token: user, method: 'POST' })).data.clicksCount, 1);
  assert.equal((await request(`/${first.data.id}/status`, { token: admin, method: 'PATCH' })).status, 200);
  assert.equal((await request(`/${scheduled.data.id}`, { token: admin, method: 'PUT', body: { startDate: null } })).status, 200);
  assert.equal((await request(`/${action.data.id}`, { token: admin, method: 'DELETE' })).status, 200);
  assert.equal(published.length, 8);
  assert(published.every((event) => event === 'home-popups-changed'));
  assert.deepEqual((await request('/home', { token: user })).data.map(({ id }) => id), [scheduled.data.id]);
});
