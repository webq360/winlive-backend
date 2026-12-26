const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const { Room } = require('../src/models/Room.ts');
const { WalletTransaction } = require('../src/models/WalletTransaction.ts');
const { clearRankingCache, getRankingsPreview } = require('../src/controllers/rankingController.ts');

test('cold previews run independent queries together and share work across concurrent requests', async t => {
  const originalFind = Room.find;
  const originalAggregate = WalletTransaction.aggregate;
  t.after(() => { Room.find = originalFind; WalletTransaction.aggregate = originalAggregate; clearRankingCache(); });
  clearRankingCache();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let roomQueries = 0;
  let rankingQueries = 0;
  const users = Array.from({ length: 5 }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(), userId: 1000 + i, fullName: `Test ${i}`, avatar: 'https://example.test/avatar.png',
  }));
  Room.find = () => ({ select: () => ({ lean: async () => {
    roomQueries++;
    await gate;
    return [{ _id: 'live-room', hostId: users[0]._id }];
  } }) });
  WalletTransaction.aggregate = async () => {
    rankingQueries++;
    await gate;
    return users.map((user, i) => ({ user, totalScore: 100 - i }));
  };
  const payloads = [];
  const response = () => ({ json: value => { payloads.push(value); }, status() { return this; } });
  const first = getRankingsPreview({}, response());
  const second = getRankingsPreview({}, response());
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(roomQueries, 1);
    assert.equal(rankingQueries, 2, 'rich and PK queries should start before waiting for room presence');
  } finally { release(); }
  await Promise.all([first, second]);
  assert.equal(payloads.length, 2);
  assert.deepEqual(payloads[0], payloads[1]);
  assert.equal(payloads[0].data.rich.length, 3);
  assert.equal(payloads[0].data.pk.length, 3);
  assert.equal(payloads[0].data.rich[0].isLive, true);
  assert.equal(payloads[0].data.rich[0].roomId, 'live-room');
  await getRankingsPreview({}, response());
  assert.equal(rankingQueries, 2, 'cached reads should not repeat database queries');
});
