const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');

const uri = process.env.MONGODB_TEST_URI;
test('voice room access, seats, chat, reports and wallet consistency', { skip: !uri }, async (t) => {
  process.env.AGORA_APP_ID = '1234567890abcdef1234567890abcdef';
  process.env.AGORA_APP_CERTIFICATE = 'abcdef1234567890abcdef1234567890';
  const { default: router } = require('../src/routes/roomRoutes.ts');
  const { Room } = require('../src/models/Room.ts');
  const { User } = require('../src/models/User.ts');
  const { Report } = require('../src/models/Report.ts');
  const { Gift } = require('../src/models/Gift.ts');
  const { WalletTransaction } = require('../src/models/WalletTransaction.ts');
  const { generateAccessToken } = require('../src/utils/jwt.ts');
  const { SocketService } = require('../src/services/socketService.ts');
  const { commitRoomPayment } = require('../src/services/roomPaymentService.ts');

  const name = 'winlive_voice_test_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(uri, { dbName: name });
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
  t.after(() => new Promise(resolve => server.close(resolve)));
  const sockets = new SocketService(server);
  const events = [];
  global.socketService = {
    broadcastToRoom: (...args) => events.push(args),
    emitGiftSent: (roomId, event) => events.push([roomId, 'gift-sent', event]),
    emitHostWelcomeMessage: () => {},
    emitSystemMessage: () => {},
  };
  t.after(() => { delete global.socketService; });

  const [host, guest, banned, listener] = await User.create([
    { username: 'host', email: 'host@example.test' },
    { username: 'guest', email: 'guest@example.test', coins: 1000 },
    { username: 'banned', email: 'banned@example.test' },
    { username: 'listener', email: 'listener@example.test' },
  ]);
  await Room.create({
    roomId: 'private-room', title: 'Private Room', host: host._id, owner: host._id,
    hostInfo: { username: host.username, name: 'Host' },
    isLocked: true, lockPassword: '0184', blacklistedUsers: [{ userId: String(banned._id), name: 'Banned' }],
    settings: { freeMic: true },
    seats: [
      { seatNumber: 0, label: 'Host', isHost: true, isEmpty: true },
      { seatNumber: 1, label: '1', isHost: false, isEmpty: true },
    ],
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/rooms';
  const tokenFor = user => generateAccessToken({
    id: String(user._id), email: user.email, role: 'user',
  });
  async function request(path, user, { grant, body, method = body ? 'POST' : 'GET' } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (user) headers.Authorization = 'Bearer ' + tokenFor(user);
    if (grant) headers['X-Room-Access'] = grant;
    const response = await fetch(url + path, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, ...(await response.json()) };
  }
  const roomPath = '/private-room';
  const enter = (user, passcode) => request(roomPath + '/join', user, { body: { passcode } });
  let grant;
  let listenerGrant;

  await t.test('only the host can hand over or end a voice room', async () => {
    const roomId = 'host-exit-room';
    await Room.create({
      roomId, title: 'Host Exit Room', host: host._id, owner: host._id,
      hostInfo: { username: host.username, name: 'Host' },
      roomAdmins: [{ userId: String(guest._id), name: 'Guest admin' }],
      viewers: [String(host._id), String(guest._id), String(listener._id)],
      viewerCount: 3,
      seats: [{ seatNumber: 1, label: '1', userId: guest._id, name: 'Guest admin', isEmpty: false, isMicOn: true }],
      broadcastBeanEarnings: [{ userId: String(guest._id), beans: 20 }],
    });
    const exit = (user, action, adminId) =>
      request('/' + roomId + '/host-exit', user, { body: { action, adminId } });
    const activeViewers = global.socketService.getRoomActiveViewers;
    global.socketService.getRoomActiveViewers = () => [];
    global.socketService.endVoiceRoom = id => events.push([id, 'room-ended']);
    try {
      assert.equal((await exit(guest, 'end')).status, 403);
      assert.equal((await exit(host, 'handover', String(guest._id))).status, 409);
      global.socketService.getRoomActiveViewers = () => [{ userId: String(guest._id) }];
      assert.equal((await exit(host, 'handover', String(guest._id))).status, 200);
      let room = await Room.findOne({ roomId });
      assert.equal(room.status, 'active');
      assert.equal(room.delegatedRoomAdminId, String(guest._id));
      assert.equal(room.seats[0].isMicOn, true);
      assert.equal(room.viewerCount, 3);
      assert.equal(room.broadcastBeanEarnings[0].beans, 20);
      assert.equal((await exit(host, 'end')).status, 200);
      assert.equal((await exit(host, 'end')).status, 200);
      room = await Room.findOne({ roomId });
      assert.equal(room.status, 'ended');
      assert.equal(room.viewerCount, 0);
      assert.equal(room.seats[0].isEmpty, true);
      assert.equal(room.delegatedRoomAdminId, undefined);
      assert.equal((await request('/' + roomId + '/join', listener, { body: {} })).status, 404);
      assert.equal(events.filter(([id, event]) => id === roomId && event === 'room-ended').length, 1);
    } finally {
      global.socketService.getRoomActiveViewers = activeViewers;
      delete global.socketService.endVoiceRoom;
    }
  });

  await t.test('checks room membership and upgrades a legacy PIN without exposing it', async () => {
    assert.equal((await request('/missing')).status, 404);
    assert.equal(await Room.exists({ roomId: 'missing' }), null);
    assert.equal((await request(roomPath, guest)).status, 403);
    assert.equal((await enter(guest, '0100')).status, 403);
    assert.equal((await enter(banned, '0184')).status, 403);
    assert.equal((await request(roomPath + '/agora-token', guest)).status, 403);

    const joined = await enter(guest, '0184');
    assert.equal(joined.status, 200);
    grant = joined.data.roomAccess;
    assert.equal(typeof grant, 'string');
    assert.equal(joined.data.lockPassword, undefined);
    assert.equal((await request(roomPath, listener, { grant })).status, 403);
    assert.equal((await request(roomPath, guest, { grant })).status, 200);
    assert.match((await Room.findOne({ roomId: 'private-room' }).select('+lockPassword')).lockPassword, /^\$2/);
    listenerGrant = (await request('/join-by-code', listener, {
      body: { code: 'private-room', passcode: '0184' },
    })).data.roomAccess;
    assert.equal((await request(roomPath, listener, { grant: listenerGrant })).status, 200);
  });

  await t.test('applies the same admission decisions to Socket.IO', async () => {
    const connect = async (user, grant, expectedEvent) => {
      const address = 'ws://127.0.0.1:' + server.address().port + '/socket.io/?EIO=4&transport=websocket';
      const socket = new WebSocket(address);
      try {
        return await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Socket event timed out')), 3000);
          socket.addEventListener('error', () => {
            clearTimeout(timeout);
            reject(new Error('Socket connection failed'));
          }, { once: true });
          socket.addEventListener('message', ({ data }) => {
            if (data.startsWith('0')) {
              socket.send('40' + JSON.stringify({ token: tokenFor(user) }));
            } else if (data.startsWith('40')) {
              socket.send('42' + JSON.stringify(['join-room', { roomId: 'private-room', roomAccess: grant }]));
            } else if (data.startsWith('42')) {
              const [event] = JSON.parse(data.slice(2));
              if (event === expectedEvent) {
                clearTimeout(timeout);
                resolve(event);
              }
            }
          });
        });
      } finally {
        socket.close();
      }
    };
    await connect(guest, undefined, 'room-access-denied');
    await connect(banned, grant, 'room-access-denied');
    await connect(guest, grant, 'viewer-count-updated');
    assert.equal(sockets.getRoomActiveViewers('private-room').some(viewer => viewer.userId === String(banned._id)), false);
  });

  await t.test('allows exactly one concurrent seat assignment and ties RTC publisher to the seat', async () => {
    const token = await request(roomPath + '/agora-token?role=publisher', guest, { grant });
    assert.equal(token.data.role, 'subscriber');
    const seatPath = roomPath + '/seats/toggle';
    const body = { seatNumber: 1, action: 'sit' };
    const attempts = await Promise.all([
      request(seatPath, guest, { body, grant }),
      request(seatPath, listener, { body, grant: listenerGrant }),
    ]);
    assert.deepEqual(attempts.map(item => item.status).sort(), [200, 409]);
    const publisher = attempts[0].status === 200 ? guest : listener;
    const publisherGrant = publisher === guest ? grant : listenerGrant;
    assert.equal((await request(roomPath + '/agora-token?role=publisher', publisher, {
      grant: publisherGrant,
    })).data.role, 'publisher');
    await request(seatPath, publisher, { body: { seatNumber: 1, action: 'leave' }, grant: publisherGrant });
  });

  await t.test('persists photos once and submits reports to the moderation queue', async () => {
    const frame = 'https://example.test/frame.png';
    const newHostFrame = 'https://example.test/new-host-frame.png';
    const badge = 'https://example.test/badge.png';
    await User.updateOne({ _id: guest._id }, {
      $set: { 'equippedFrame.image': frame, 'equippedSpecialBadge.image': badge },
    });
    await User.updateOne({ _id: host._id }, { $set: { 'equippedFrame.image': newHostFrame } });
    await Room.updateOne({ roomId: 'private-room' }, {
      $set: { 'hostInfo.avatarFrame': 'https://example.test/old-host-frame.png' },
    });
    const body = { id: 'photo-test', text: 'Photo', imageUrl: 'https://example.test/photo.jpg' };
    const sent = await Promise.all([
      request(roomPath + '/messages', guest, { grant, body }),
      request(roomPath + '/messages', guest, { grant, body }),
    ]);
    assert.ok(sent.every(item => item.status === 200 && item.data.imageUrl === body.imageUrl));
    assert.ok(sent.every(item => item.data.avatarFrame === frame && item.data.specialBadgeUrl === badge));
    assert.equal(events.filter(([, event]) => event === 'chat-message').length, 1);
    const rejoined = await request(roomPath + '/join', guest, { grant, body: {} });
    assert.equal(rejoined.status, 200);
    assert.equal(rejoined.data.hostInfo.avatarFrame, newHostFrame);
    const storedMessage = rejoined.data.messages.find(message => message.id === body.id);
    assert.equal(storedMessage.avatarFrame, frame);
    assert.equal(storedMessage.specialBadgeUrl, badge);
    const reported = await request(roomPath + '/report', guest, {
      grant, body: { reason: 'Spam', description: 'Fixture report' },
    });
    assert.equal(reported.status, 201);
    assert.equal((await Report.findById(reported.data.reportId)).status, 'pending');
  });

  await t.test('charges catalog price once, settles concurrent pocket claims, and rejects expiry', async () => {
    const gift = await Gift.create({ name: 'Fixture Gift', categoryId: new mongoose.Types.ObjectId(), coinPrice: 20 });
    const giftBody = { giftId: String(gift._id), clientMessageId: 'gift-once', quantity: 2 };
    const gifts = await Promise.all([
      request(roomPath + '/gifts', guest, { grant, body: giftBody }),
      request(roomPath + '/gifts', guest, { grant, body: giftBody }),
    ]);
    assert.ok(gifts.every(item => item.status === 200), JSON.stringify(gifts));
    assert.equal((await User.findById(guest._id)).coins, 960);
    assert.equal(await WalletTransaction.countDocuments({ transactionType: 'gift_send' }), 1);
    assert.equal(await WalletTransaction.countDocuments({ transactionType: 'gift_receive' }), 1);

    await User.updateOne({ _id: guest._id }, { $inc: { coins: 10000 } });
    const body = { requestId: 'drop-once', totalCoins: 5000, totalPackets: 1 };
    const belowMinimum = await request(roomPath + '/red-packet', guest, {
      grant, body: { ...body, requestId: 'below-minimum', totalCoins: 4999 },
    });
    assert.equal(belowMinimum.status, 400);
    assert.match(belowMinimum.message, /5,000 coins/);
    assert.equal((await User.findById(guest._id)).coins, 10960);
    const drops = await Promise.all([
      request(roomPath + '/red-packet', guest, { grant, body }),
      request(roomPath + '/red-packet', guest, { grant, body }),
    ]);
    assert.ok(drops.every(item => item.status === 200), JSON.stringify(drops));
    assert.equal(drops[0].data.id, drops[1].data.id);
    assert.equal((await User.findById(guest._id)).coins, 5960);
    const claimPath = roomPath + '/red-packet/' + drops[0].data.id + '/claim';
    const claims = await Promise.all([
      request(claimPath, listener, { grant: listenerGrant, body: {} }),
      request(claimPath, listener, { grant: listenerGrant, body: {} }),
    ]);
    assert.ok(claims.every(item => item.status === 200 && item.data.coinsWon === 5000));
    assert.equal(await WalletTransaction.countDocuments({ transactionType: 'red_packet_claim' }), 1);
    assert.equal((await User.findById(listener._id)).coins, Number(listener.coins) + 5000);
    const second = await request(roomPath + '/red-packet', guest, {
      grant, body: { ...body, requestId: 'expired-pocket' },
    });
    await Room.updateOne({ roomId: 'private-room', 'redPackets.id': second.data.id }, {
      $set: { 'redPackets.$.expiresAt': new Date(0) },
    });
    assert.equal((await request(roomPath + '/red-packet/' + second.data.id + '/claim', listener, {
      grant: listenerGrant, body: {},
    })).status, 410);
  });

  await t.test('saves the blessing and opens a delayed Lucky Pocket at the scheduled time', async () => {
    const dropPath = roomPath + '/red-packet';
    await User.updateOne({ _id: guest._id }, { $inc: { coins: 5000 } });
    const body = { requestId: 'delayed-pocket', totalCoins: 5000, totalPackets: 1, blessing: 'Good luck!', delaySeconds: 30 };
    const dropped = await request(dropPath, guest, { grant, body });
    assert.equal(dropped.status, 200);
    assert.equal(dropped.data.blessing, body.blessing);
    assert.equal(Date.parse(dropped.data.expiresAt) - Date.parse(dropped.data.claimableAt), 300000);
    const claimPath = dropPath + '/' + dropped.data.id + '/claim';
    assert.equal((await request(claimPath, listener, { grant: listenerGrant, body: {} })).status, 409);
    const rejoined = await request(roomPath + '/join', listener, { grant: listenerGrant, body: {} });
    assert.equal(rejoined.data.redPackets.find(packet => packet.id === dropped.data.id).blessing, body.blessing);
    assert.equal((await request(dropPath, guest, { grant, body: { ...body, blessing: 'Changed' } })).status, 409);
    await Room.updateOne({ roomId: 'private-room', 'redPackets.id': dropped.data.id }, {
      $set: { 'redPackets.$.claimableAt': new Date(0) },
    });
    const claimed = await request(claimPath, listener, { grant: listenerGrant, body: {} });
    assert.equal(claimed.status, 200);
    assert.equal(claimed.data.coinsWon, 5000);
  });

  await t.test('rolls back a debit when a later payment step fails', async () => {
    const before = (await User.findById(guest._id)).coins;
    const key = ['fixture', String(guest._id)];
    await assert.rejects(commitRoomPayment(key, null, async session => {
      await User.updateOne({ _id: guest._id }, { $inc: { coins: -7 } }, { session });
      throw new Error('Fixture settlement failure');
    }), /Fixture settlement failure/);
    assert.equal((await User.findById(guest._id)).coins, before);
    assert.deepEqual(await commitRoomPayment(key, null, async () => 'retried'), {
      result: 'retried', replayed: false,
    });
  });
});
