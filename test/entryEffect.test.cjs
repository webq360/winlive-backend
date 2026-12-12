const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');
const { activeEntryEffect, validateEntryEffectMedia } = require('../src/utils/entryEffect.ts');

const image = 'https://example.test/effects/aurora.png';
const video = 'https://example.test/effects/aurora.mp4';
const entryMedia = { type: 'video', url: video, posterUrl: image, durationMs: 2800 };

test('entry effect media and inventory validation', () => {
  const item = { itemId: 'entry', category: 'entry_effect', image, entryMedia };
  assert.equal(activeEntryEffect('entry', [{ ...item, expiresAt: new Date(0) }]), null);
  assert.equal(activeEntryEffect('entry', [{ ...item, category: 'theme' }]), null);
  assert.equal(activeEntryEffect('entry', [{ ...item, expiresAt: null }]).entryMedia.url, video);
  assert.equal(validateEntryEffectMedia({ image, previewUrl: video }).posterUrl, image);
  assert.throws(() => validateEntryEffectMedia({ image: 'https://example.test/old.svga' }), /MP4/);
  assert.throws(() => validateEntryEffectMedia({
    entryMedia: { ...entryMedia, durationMs: 20000 },
  }), /seconds/);
});

const uri = process.env.MONGODB_TEST_URI;
test('entry effect purchase, permissions and room playback', { skip: !uri }, async (t) => {
  const { default: storeRoutes } = require('../src/routes/storeRoutes.ts');
  const { getUserPreferences, updateUserPreferences } = require('../src/controllers/userController.ts');
  const { authMiddleware } = require('../src/middleware/auth.ts');
  const { Room } = require('../src/models/Room.ts');
  const { User } = require('../src/models/User.ts');
  const { WalletTransaction } = require('../src/models/WalletTransaction.ts');
  const { StoreItem } = require('../src/models/StoreItem.ts');
  const { generateAccessToken } = require('../src/utils/jwt.ts');
  const { SocketService } = require('../src/services/socketService.ts');

  const dbName = 'winlive_entry_test_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(uri, { dbName });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  const app = express();
  app.use(express.json());
  app.use('/store', storeRoutes);
  app.get('/users/:id/preferences', authMiddleware, getUserPreferences);
  app.patch('/users/:id/preferences', authMiddleware, updateUserPreferences);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  new SocketService(server);
  t.after(() => new Promise(resolve => server.close(resolve)));

  const [host, visitor] = await User.create([
    { username: 'effect_host', email: 'host-entry@example.test' },
    { username: 'effect_visitor', email: 'visitor-entry@example.test', coins: 100 },
  ]);
  const token = (user, role = 'user') => generateAccessToken({
    id: String(user._id), email: user.email, role,
  });
  const port = server.address().port;
  async function request(path, user, { body, method = body ? 'POST' : 'GET', role } = {}) {
    const response = await fetch('http://127.0.0.1:' + port + path, {
      method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token(user, role) },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  }

  let itemId;
  await t.test('saves typed media and permanent validity, and charges one purchase for a repeated request', async () => {
    const created = await request('/store/items', host, {
      role: 'admin',
      body: { name: 'Aurora', category: 'entry_effect', entryMedia, price: 30, validityDays: 0 },
    });
    assert.equal(created.status, 201, JSON.stringify(created));
    assert.equal(created.data.validityDays, 0);
    itemId = created.data.id;
    const order = { body: { itemId, requestId: 'purchase-aurora-once' } };
    const purchases = await Promise.all([
      request('/store/purchase', visitor, order),
      request('/store/purchase', visitor, order),
    ]);
    assert.ok(purchases.every(purchase => purchase.status === 200), JSON.stringify(purchases));
    assert.equal((await User.findById(visitor._id)).coins, 70);
    assert.equal((await StoreItem.findById(itemId)).salesCount, 1);
    assert.equal(await WalletTransaction.countDocuments({ transactionType: 'store_purchase' }), 1);
    const bag = await request('/store/my-items', visitor);
    assert.equal(bag.data.equippedEntryEffect.entryMedia.type, 'video');
    assert.equal(bag.data.inventory[0].expiresAt, null);
    assert.equal(bag.data.inventory[0].isPermanent, true);
    assert.equal((await request('/store/equip', visitor, { body: { itemId, category: 'theme' } })).status, 400);
  });

  await t.test('restricts preferences to their owner and keeps incoming and outgoing settings independent', async () => {
    const prefs = '/users/' + visitor._id + '/preferences';
    assert.equal((await request(prefs, host)).status, 403);
    assert.equal((await request(prefs, host, { method: 'PATCH', body: { entryEffect: false } })).status, 403);
    const patch = await request(prefs, visitor, { method: 'PATCH', body: { entryEffect: false } });
    assert.equal(patch.status, 200);
    assert.equal(patch.data.preferences.entryEffect, false);
    assert.equal(patch.data.preferences.showOwnEntryEffect, true);
  });

  async function join(roomId, enabled, expectEffect) {
    await Room.create({
      roomId, title: roomId, host: host._id, owner: host._id,
      hostInfo: { username: host.username, name: 'Entry host' },
      settings: { entryEffect: enabled },
    });
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/socket.io/?EIO=4&transport=websocket');
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Entry event timed out')), 4000);
        socket.addEventListener('error', () => {
          clearTimeout(timer);
          reject(new Error('Socket could not connect'));
        }, { once: true });
        socket.addEventListener('message', ({ data }) => {
          if (data.startsWith('0')) {
            socket.send('40' + JSON.stringify({ token: token(visitor) }));
            return;
          }
          if (data.startsWith('40')) {
            socket.send('42' + JSON.stringify(['join-room', { roomId }]));
            return;
          }
          if (!data.startsWith('42')) return;
          const [event, payload] = JSON.parse(data.slice(2));
          if (event === 'room-entry-effect' ||
              (!expectEffect && event === 'system-message' && payload.type === 'join')) {
            clearTimeout(timer);
            resolve({ event, payload });
          }
        });
      });
    } finally {
      socket.close();
    }
  }

  await t.test('emits a scoped event for a valid item and suppresses expired, disabled and unequipped effects', async () => {
    const valid = await join('entry-enabled', true, true);
    assert.equal(valid.event, 'room-entry-effect');
    assert.equal(valid.payload.roomId, 'entry-enabled');
    assert.ok(valid.payload.id);
    assert.equal(valid.payload.effect.id, itemId);
    assert.equal(valid.payload.effect.entryMedia.durationMs, 2800);
    assert.ok(Date.parse(valid.payload.expiresAt) > Date.parse(valid.payload.timestamp));
    assert.equal((await join('entry-room-disabled', false, false)).payload.entryEffect, null);

    await User.updateOne({ _id: visitor._id, 'inventory.itemId': itemId }, {
      $set: { 'inventory.$.expiresAt': new Date(0) },
    });
    assert.equal((await join('entry-expired', true, false)).payload.entryEffect, null);
    assert.equal((await request('/store/my-items', visitor)).data.equippedEntryEffect, null);
    await request('/store/equip', visitor, { body: { category: 'entry_effect', action: 'unequip' } });
    assert.equal((await join('entry-unequipped', true, false)).payload.entryEffect, null);
  });
});
