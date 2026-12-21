const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveCountryCurrency } = require('../src/utils/countryCurrency');

const countries = [{ name: 'Bangladesh', isoCode: 'BD' }, { name: 'India', isoCode: 'IN' }];
const currencies = [
  { currencyCode: 'BDT', countryCode: 'BD', status: 'active' },
  { currencyCode: 'INR', countryCode: 'IN', status: 'active' },
  { currencyCode: 'EUR', countryCode: 'DE', countryCodes: ['FR', 'IT'], status: 'active' },
];

test('signup country names and ISO codes resolve to the configured currency', () => {
  assert.equal(resolveCountryCurrency(' Bangladesh ', countries, currencies), 'BDT');
  assert.equal(resolveCountryCurrency('india', countries, currencies), 'INR');
  assert.equal(resolveCountryCurrency('fr', countries, currencies), 'EUR');
});

test('unknown, inactive and ambiguous mappings do not assign a currency', () => {
  assert.equal(resolveCountryCurrency('Unknown', countries, currencies), undefined);
  assert.equal(resolveCountryCurrency('', countries, currencies), undefined);
  assert.equal(resolveCountryCurrency('BD', countries, [{ ...currencies[0], status: 'inactive' }]), undefined);
  assert.equal(resolveCountryCurrency('BD', countries, [currencies[0], { ...currencies[0], currencyCode: 'USD' }]), undefined);
});
