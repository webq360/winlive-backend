const test = require('node:test');
const assert = require('node:assert/strict');
const { getCoinSellerDashboard, getCoinSellerSaleRate, recordCoinSale } = require('../src/controllers/coinSellerController');
const { Setting } = require('../src/models/Setting');
const { Currency } = require('../src/models/Currency');
const { Agency } = require('../src/models/Agency');
const { CoinSeller } = require('../src/models/CoinSeller');
const { CoinSellerApplication } = require('../src/models/CoinSellerApplication');
const { CoinSellerSale } = require('../src/models/CoinSellerSale');
const { Recharge } = require('../src/models/Recharge');
const { User } = require('../src/models/User');

function request(handler, body = {}) {
  return new Promise((resolve, reject) => {
    handler({ user: { _id: 'seller' }, body }, {
      status: status => ({ json: payload => resolve({ status, ...payload }) }),
    }, reject);
  });
}

test('seller dashboard and recorded revenue use Settings pricing and reject stale totals', async t => {
  const settings = { coinDefaultPrice: 0.0201, coinSellerUserSaleRate: 0.10 };
  const query = data => ({ select: () => ({ lean: async () => data }) });
  const seller = { _id: 'seller', status: 'active', coinBalance: 1000 };
  t.mock.method(Setting, 'findOne', () => query(settings));
  t.mock.method(Currency, 'find', () => query([{ currencyCode: 'USD', symbol: '$' }]));
  t.mock.method(Agency, 'findOne', async () => ({ _id: 'agency' }));
  t.mock.method(CoinSeller, 'findOne', async () => seller);
  t.mock.method(CoinSellerApplication, 'findOne', async () => null);
  t.mock.method(Recharge, 'find', async () => []);
  t.mock.method(User, 'findOne', async () => ({ _id: 'buyer', userId: 123 }));
  t.mock.method(User, 'findByIdAndUpdate', async () => ({ coins: 50 }));
  const debit = t.mock.method(CoinSeller, 'findOneAndUpdate', async () => seller);
  const save = t.mock.method(CoinSellerSale.prototype, 'save', async () => {});

  const dashboard = await request(getCoinSellerDashboard);
  assert.equal(dashboard.data.coinSaleRate, 0.0201);
  assert.equal(dashboard.data.economyCurrency, 'USD');
  assert.equal((await request(getCoinSellerSaleRate)).data.rate, 0.0201);
  const sale = { userId: '123', coinAmount: 50, price: 1.01 };
  assert.equal((await request(recordCoinSale, sale)).status, 200);
  assert.equal(debit.mock.calls[0].arguments[1].$inc.totalRevenue, 1.01);
  assert.equal(save.mock.calls[0].this.sellPrice, 1.01);
  assert.equal(save.mock.calls[0].this.currency, 'USD');

  settings.coinDefaultPrice = 0.03;
  assert.equal((await request(recordCoinSale, sale)).status, 400);
  assert.equal(debit.mock.callCount(), 1);
  assert.equal(save.mock.callCount(), 1);
});
