const test = require('node:test');
const assert = require('node:assert/strict');
const { getPublicCoinSellers } = require('../src/controllers/coinSellerController');
const { Setting } = require('../src/models/Setting');
const { Currency } = require('../src/models/Currency');
const { Country } = require('../src/models/Country');
const { CoinSeller } = require('../src/models/CoinSeller');
const { CoinSellerApplication } = require('../src/models/CoinSellerApplication');

test('directory returns active seller terms, linked owner and socket presence', async t => {
  function query(rows) {
    return {
      select() { return this; },
      sort() { return this; },
      populate() { return this; },
      lean: async () => rows,
    };
  }
  t.mock.method(CoinSeller, 'find', filter => {
    assert.deepEqual(filter, { status: 'active' });
    return query([
      {
        _id: 'seller', merchantId: '123456', merchantName: 'Store',
        userId: { _id: 'user', userId: 123, avatar: '/uploads/avatar.png' },
        phone: '1111111', whatsapp: '2222222', rating: 4.2,
        coinBalance: 0, paymentMethods: ['Nagad'], isVerified: true,
        email: 'private@example.com', totalRevenue: 250,
      },
      { _id: 'second', userId: { _id: 'offline' } },
      { _id: 'unlinked' },
    ]);
  });
  t.mock.method(CoinSellerApplication, 'find', () => query([{coinSellerId:'seller', country:'Bangladesh'}]));
  t.mock.method(Setting, 'findOne', () => query({ coinDefaultPrice: 0.018 }));
  t.mock.method(Country, 'find', () => query([{ name:'Bangladesh', isoCode:'BD', flag:'BD-flag', code:'+880' }]));
  t.mock.method(Currency, 'find', () => query([{currencyCode:'BDT',symbol:'Tk'}]));
  const sockets = {isUserConnected: id => id === '123'};
  const response = await new Promise((resolve,reject) => {
    getPublicCoinSellers({app:{get:()=>sockets}}, {status:()=>({json:resolve})}, reject);
  });
  const [seller, offline, unlinked] = response.data;
  assert.equal(seller.userId, 'user');
  assert.equal(seller.avatar, '/uploads/avatar.png');
  assert.equal(seller.isOnline, true);
  assert.equal(offline.isOnline, false);
  assert.equal(unlinked.isOnline, null);
  assert.equal(unlinked.userId, undefined);
  assert.equal(seller.flag, 'BD-flag');
  assert.equal(seller.dialCode, '+880');
  assert.equal(seller.whatsapp, '2222222');
  assert.equal(seller.rating, 4.2);
  assert.equal(seller.coinBalance, 0);
  assert.equal(seller.coinSaleRate, 0.018);
  assert.equal(seller.economyCurrency, 'BDT');
  assert.deepEqual(seller.paymentMethods, ['Nagad']);
  assert.equal(seller.email, undefined);
  assert.equal(seller.totalRevenue, undefined);
});
