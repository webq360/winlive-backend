const { test } = require('node:test');
const assert = require('node:assert/strict');
const { selectCountryPaymentMethods } = require('../src/utils/countryPaymentMethods');
const countries = [
  { name: 'Bangladesh', isoCode: 'BD', isDefault: true },
  { name: 'India', isoCode: 'IN' },
];
const bd = { country: 'Bangladesh', name: 'bKash', isActive: true };
const india = { country: 'India', countryCode: 'IN', name: 'India Bank', walletType: 'bank_transfer', isActive: true };
const other = { country: 'Pakistan', name: 'Other', isActive: true };

test('uses only the user country and preserves configured method details', () => {
  assert.deepEqual(selectCountryPaymentMethods([bd, india, other], countries, ' in '), [india]);
  assert.deepEqual(selectCountryPaymentMethods([bd, india], countries, 'india'), [india]);
});

test('missing or inactive local methods use only the admin default country', () => {
  assert.deepEqual(selectCountryPaymentMethods([bd, other], countries, 'India'), [bd]);
  assert.deepEqual(selectCountryPaymentMethods([bd, { ...india, isActive: false }, other], countries, 'India'), [bd]);
  assert.deepEqual(selectCountryPaymentMethods([bd, other], countries, ''), [bd]);
});

test('does not expose other countries when default is missing or unconfigured', () => {
  assert.deepEqual(selectCountryPaymentMethods([other], countries, 'India'), []);
  assert.deepEqual(selectCountryPaymentMethods([bd, other], [], 'India'), []);
  assert.deepEqual(selectCountryPaymentMethods([bd, other], countries.map(c => ({ ...c, isDefault: true })), ''), []);
});
