const { test } = require('node:test');
const assert = require('node:assert/strict');
const { withdrawalRate, getWithdrawalTerms } = require('../src/services/withdrawalCurrency');
const { Country } = require('../src/models/Country');
const { Currency } = require('../src/models/Currency');
const { Setting } = require('../src/models/Setting');
const { ExchangeRateSnapshot } = require('../src/models/ExchangeRateSnapshot');

test('converts USD using relative admin anchors regardless of default currency', () => {
  assert.equal(withdrawalRate('USD', 'BDT', 100, 1), 100);
  assert.equal(withdrawalRate('USD', 'INR', 100, 100 / 70), 70);
  assert.equal(withdrawalRate('USD', 'USD'), 1);
  for (const invalid of [undefined, 0, -1, Infinity, NaN]) {
    assert.throws(() => withdrawalRate('USD', 'BDT', invalid, 1));
    assert.throws(() => withdrawalRate('USD', 'BDT', 1, invalid));
  }
});

test('quote derives local rate and minimum from country and economy settings', async () => {
  const original = [Country.find, Currency.find, Setting.findOne, ExchangeRateSnapshot.findById];
  ExchangeRateSnapshot.findById = () => ({ lean: async () => null });
  let currencies = [
    { currencyCode: 'USD', countryCode: 'US', status: 'active', exchangeAnchor: 100, isDefault: true },
    { currencyCode: 'BDT', countryCode: 'BD', status: 'active', exchangeAnchor: 1, symbol: 'Tk' },
  ];
  Country.find = () => ({ select: () => ({ lean: async () => [{ name: 'Bangladesh', isoCode: 'BD' }] }) });
  Currency.find = () => ({ lean: async () => currencies });
  Setting.findOne = async () => ({ beanDefaultPrice: 0.001, minBeanWithdrawBeans: 5000 });
  try {
    const quote = await getWithdrawalTerms('Bangladesh');
    assert.equal(quote.currency, 'BDT');
    assert.equal(quote.ratePerBean, 0.1);
    assert.equal(quote.minimumAmount, 500);
    assert.equal(quote.minimumBeans, 5000);
    await assert.rejects(getWithdrawalTerms('Unknown'));
    // Economy amounts follow the selected default; USD is not required.
    currencies = currencies.map(c => ({ ...c, isDefault: c.currencyCode === 'BDT' }));
    const localBase = await getWithdrawalTerms('Bangladesh');
    assert.equal(localBase.ratePerBean, 0.001);
    assert.equal(localBase.minimumAmount, 5);
    currencies = currencies.filter(c => c.currencyCode !== 'USD');
    assert.equal((await getWithdrawalTerms('Bangladesh')).currency, 'BDT');
    currencies = [
      { currencyCode: 'USD', countryCode: 'US', status: 'active', exchangeAnchor: 100, isDefault: true },
      { currencyCode: 'BDT', countryCode: 'BD', status: 'active', exchangeAnchor: 1 },
    ];
    currencies = currencies.map(c => c.currencyCode === 'BDT' ? { ...c, exchangeAnchor: undefined } : c);
    await assert.rejects(getWithdrawalTerms('Bangladesh'));
  } finally {
    [Country.find, Currency.find, Setting.findOne, ExchangeRateSnapshot.findById] = original;
  }
});
