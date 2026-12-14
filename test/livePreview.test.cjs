const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');

const uri = process.env.MONGODB_TEST_URI;
test('broadcast audience and age settings gate discovery and Agora access', { skip: !uri }, async (t) => {
  process.env.AGORA_APP_ID = '1234567890abcdef1234567890abcdef';
  process.env.AGORA_APP_CERTIFICATE = 'abcdef1234567890abcdef1234567890';
  const { default: router } = require('../src/routes/roomRoutes.ts');
  const { User } = require('../src/models/User.ts');
  const { Room } = require('../src/models/Room.ts');
  const { WalletTransaction } = require('../src/models/WalletTransaction.ts');
  const { SocketService } = require('../src/services/socketService.ts');
  const { generateAccessToken } = require('../src/utils/jwt.ts');

  await mongoose.connect(uri, { dbName: 'winlive_preview_test_' + randomUUID().replaceAll('-', '') });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  const app = express();
  app.use(express.json());
  app.use('/rooms', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  new SocketService(server);
  t.after(() => new Promise(resolve => server.close(resolve)));

  const host = await User.create({ username: 'host', email: 'host@example.test', userId: 110011 });
  const [follower, minor, noBirthday, nonFollower] = await User.create([
    { username: 'adult', email: 'adult@example.test', dateOfBirth: '1990-01-01', followingList: [String(host.userId)] },
    { username: 'minor', email: 'minor@example.test', dateOfBirth: new Date(Date.UTC(new Date().getUTCFullYear() - 12, 0, 1)), followingList: [String(host._id)] },
    { username: 'unknown', email: 'unknown@example.test', followingList: [String(host._id)] },
    { username: 'other', email: 'other@example.test', dateOfBirth: '1990-01-01' },
  ]);
  const roomId = 'live_preview_test';
  const base = 'http://127.0.0.1:' + server.address().port + '/rooms';
  async function request(path, user, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (user) headers.Authorization = 'Bearer ' + generateAccessToken({ id: String(user._id), email: user.email, role: 'user' });
    const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body) });
    return { status: response.status, ...await response.json() };
  }
  const audience = { roomId, userName: 'Host', title: 'Camera test', description: 'Preview test', liveAudience: 'followers' };
  assert.equal((await request('/live/start/configured', host, { ...audience, liveMinimumAge: 21 })).status, 400);
  assert.equal((await request('/live/start/configured', host, { ...audience, liveMinimumAge: 18, liveEffect: 'warm', initialMicOn: false })).status, 200);
  const path = '/live/' + roomId;
  for (const viewer of [null, minor, noBirthday, nonFollower]) {
    assert.equal((await request('/live/streams/active', viewer)).data.length, 0);
    assert.equal((await request(path + '/details', viewer)).status, 403);
    if (viewer) {
      assert.equal((await request(path + '/join', viewer, {})).status, 403);
      assert.equal((await request('/' + roomId + '/agora-token', viewer)).status, 403);
    }
  }
  assert.equal((await request('/live/streams/active', follower)).data[0].roomId, roomId);
  assert.equal((await request(path + '/details', host)).data.description, 'Preview test');
  const join = await request(path + '/join', follower, {});
  assert.equal(join.data.liveEffect, 'warm');
  assert.equal(join.data.seats.find(seat => seat.isHost).isMicOn, false);
  const { startedAt } = await Room.findOne({ roomId }).lean();
  const giftDebit = {
    userId: follower._id, walletType: 'coin', transactionType: 'gift_send',
    title: 'Sent gifts', isPositive: false, status: 'completed',
    referenceId: roomId, metadata: { quantity: 2 },
  };
  await WalletTransaction.create([
    { ...giftDebit, amount: 16, createdAt: startedAt },
    { ...giftDebit, amount: 100, createdAt: new Date(startedAt.getTime() - 1000) },
    { ...giftDebit, amount: 200, status: 'pending', createdAt: startedAt },
    { ...giftDebit, amount: 500, referenceId: 'other-room', createdAt: startedAt },
  ]);
  const rankingPath = '/' + roomId + '/gifter-ranking?period=live';
  const ranking = await request(rankingPath, follower);
  assert.equal(ranking.status, 200);
  assert.equal(ranking.data.ranking.length, 1);
  assert.equal(ranking.data.ranking[0].userId, String(follower._id));
  assert.equal(ranking.data.ranking[0].totalCoins, 16);
  assert.equal(ranking.data.ranking[0].giftCount, 2);
  assert.equal((await request(rankingPath, nonFollower)).status, 403);
  await t.test('seat invitations acknowledge delivery and reject unavailable seats', async () => {
    const url = 'ws://127.0.0.1:' + server.address().port + '/socket.io/?EIO=4&transport=websocket';
    function packet(socket, match) {
      return new Promise((resolve, reject) => {
        const onMessage = ({ data }) => {
          if (!match(data)) return;
          clearTimeout(timeout);
          socket.removeEventListener('message', onMessage);
          resolve(data);
        };
        const timeout = setTimeout(() => {
          socket.removeEventListener('message', onMessage);
          reject(new Error('Socket response timed out'));
        }, 3000);
        socket.addEventListener('message', onMessage);
      });
    }
    async function join(socket, user) {
      await packet(socket, data => data.startsWith('0'));
      const connected = packet(socket, data => data.startsWith('40'));
      const token = generateAccessToken({ id: String(user._id), email: user.email, role: 'user' });
      socket.send('40' + JSON.stringify({ token }));
      await connected;
      const joined = packet(socket, data => data.startsWith('42["viewer-count-updated"'));
      socket.send('42' + JSON.stringify(['join-room', { roomId }]));
      await joined;
    }
    const hostSocket = new WebSocket(url);
    const followerSocket = new WebSocket(url);
    try {
      await Promise.all([join(hostSocket, host), join(followerSocket, follower)]);
      const invitation = packet(followerSocket, data => data.startsWith('42["seat-invitation"'));
      const acknowledgement = packet(hostSocket, data => data.startsWith('431'));
      const payload = { roomId, targetUserId: String(follower._id), seatNumber: 1 };
      hostSocket.send('421' + JSON.stringify(['invite-to-seat', payload]));
      assert.equal(JSON.parse((await invitation).slice(2))[1].seatNumber, 1);
      assert.equal(JSON.parse((await acknowledgement).slice(3))[0].success, true);

      const rejected = packet(hostSocket, data => data.startsWith('432'));
      hostSocket.send('422' + JSON.stringify(['invite-to-seat', { ...payload, seatNumber: 99 }]));
      assert.equal(JSON.parse((await rejected).slice(3))[0].success, false);
    } finally {
      hostSocket.close();
      followerSocket.close();
    }
  });
  assert.equal((await request('/live/stop', follower, { roomId })).status, 403);
  assert.equal((await request('/live/stop', host, { roomId })).status, 200);
  assert.equal((await request(rankingPath, follower)).status, 404);
  assert.equal((await request('/live/streams/active', follower)).data.length, 0);
});
