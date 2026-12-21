const test = require('node:test');
const assert = require('node:assert/strict');
const { Currency } = require('../src/models/Currency');
const { getAllCurrencies } = require('../src/controllers/currencyController');

test('rates are shown relative to the current default without changing stored values', async () => {
  const original = Currency.find;
  const items = [
    { currencyCode: 'USD', countryCode: 'US', countryCodes: ['US'], isDefault: true, exchangeAnchor: 100 },
    { currencyCode: 'BDT', countryCode: 'BD', countryCodes: ['BD'], isDefault: false, exchangeAnchor: 1 },
    { currencyCode: 'INR', countryCode: 'IN', countryCodes: ['IN'], isDefault: false },
  ].map(item => ({ ...item, toObject() { return { ...item }; } }));
  Currency.find = () => ({ sort: async () => items });
  let response;
  try {
    await getAllCurrencies({}, { json(value) { response = value; } });
    assert.equal(response.success, true);
    assert.equal(response.data[0].ratePerDefault, 1);
    assert.equal(response.data[1].ratePerDefault, 100);
    assert.equal(response.data[2].ratePerDefault, null);
    assert.equal(items[1].exchangeAnchor, 1);
  } finally { Currency.find = original; }
});
