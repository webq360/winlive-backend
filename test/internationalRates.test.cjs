const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { parseRateFeed, parseCountryCatalog, applyInternationalRates, syncInternationalRates } = require('../src/services/internationalRates');
const { Currency } = require('../src/models/Currency');
const { ExchangeRateSnapshot } = require('../src/models/ExchangeRateSnapshot');

const date = new Date().toISOString().slice(0, 10);
test('validates rate values, source base and dates before accepting data', () => {
  assert.deepEqual(parseRateFeed({ date, usd: { usd: 1, bdt: 120, btc: 0.00001 } }).rates, { USD: 1, BDT: 120, BTC: 0.00001 });
  for (const value of [0, -1, NaN, Infinity, '120']) {
    assert.throws(() => parseRateFeed({ date, usd: { usd: 1, bdt: value } }));
  }
  assert.throws(() => parseRateFeed({ date: '2000-01-01', usd: { usd: 1 } }));
  assert.throws(() => parseRateFeed({ date, usd: { usd: 2 } }));
});

test('imports supported fiat country mappings and groups shared currencies', () => {
  const catalog = parseCountryCatalog({
    bd: { currency_code: 'bdt', currency_name: 'Taka' },
    fr: { currency_code: 'eur', currency_name: 'Euro' },
    de: { currency_code: 'eur', currency_name: 'Euro' },
    aq: { currency_code: '' }, xx: { currency_code: 'unknown' },
  }, { BDT: 120, EUR: 0.9 });
  assert.equal(catalog.length, 2);
  assert.deepEqual(catalog.find(c => c.currencyCode === 'EUR').countryCodes, ['FR', 'DE']);
});

test('anchors come from one snapshot and rebase correctly without changing saved rows', () => {
  const stored = [{ currencyCode: 'BDT', exchangeAnchor: 1, isDefault: true }, { currencyCode: 'INR', exchangeAnchor: 2 }, { currencyCode: 'XXX', exchangeAnchor: 3 }];
  const effective = applyInternationalRates(stored, { BDT: 120, INR: 80 }, date);
  assert.ok(Math.abs(effective[0].exchangeAnchor / effective[1].exchangeAnchor - 80 / 120) < 1e-12);
  assert.equal(effective[0].rateSource, 'international');
  assert.equal(effective[2].rateSource, 'manual');
  assert.equal(stored[0].exchangeAnchor, 1);
});

test('provider outage retains published rates and records a retry without exposing errors', async () => {
  const originals = [axios.get, Currency.find, ExchangeRateSnapshot.updateOne, ExchangeRateSnapshot.findOneAndUpdate, ExchangeRateSnapshot.findById];
  const rates = { USD: 1, BDT: 120 };
  const state = { rates, rateDate: date, lockedUntil: new Date(0) };
  let calls = 0;
  axios.get = async () => { calls++; throw new Error('provider transport details'); };
  Currency.find = () => { throw new Error('must not touch currencies on provider failure'); };
  ExchangeRateSnapshot.updateOne = async (_filter, update) => { if (update.$set) Object.assign(state, update.$set); };
  ExchangeRateSnapshot.findOneAndUpdate = () => ({ lean: async () => ({ ...state }) });
  ExchangeRateSnapshot.findById = () => ({ lean: async () => state });
  try {
    const status = await syncInternationalRates(true);
    assert.equal(calls, 2);
    assert.equal(state.rates, rates);
    assert.equal(state.rateDate, date);
    assert.ok(status.lastError.includes('Last saved rates'));
    assert.ok(!status.lastError.includes('transport'));
    assert.ok(state.nextCheckAt > new Date());
  } finally {
    [axios.get, Currency.find, ExchangeRateSnapshot.updateOne, ExchangeRateSnapshot.findOneAndUpdate, ExchangeRateSnapshot.findById] = originals;
  }
});

test('shared lease avoids a second provider fetch', async () => {
  const originals = [axios.get, ExchangeRateSnapshot.updateOne, ExchangeRateSnapshot.findOneAndUpdate, ExchangeRateSnapshot.findById];
  axios.get = async () => { throw new Error('must not fetch while locked'); };
  ExchangeRateSnapshot.updateOne = async () => {};
  ExchangeRateSnapshot.findOneAndUpdate = () => ({ lean: async () => null });
  ExchangeRateSnapshot.findById = () => ({ lean: async () => ({ rateDate: date, rates: { USD: 1 } }) });
  try { assert.equal((await syncInternationalRates(true)).rateDate, date); }
  finally { [axios.get, ExchangeRateSnapshot.updateOne, ExchangeRateSnapshot.findOneAndUpdate, ExchangeRateSnapshot.findById] = originals; }
});

test('successful sync adds supported countries and publishes one complete snapshot', async () => {
  const originals = [axios.get, Currency.find, Currency.bulkWrite, ExchangeRateSnapshot.updateOne, ExchangeRateSnapshot.findOneAndUpdate, ExchangeRateSnapshot.findById];
  const countries = { bd: { currency_code: 'bdt', currency_name: 'Taka' } };
  const feed = { date, usd: { usd: 1, bdt: 120 } };
  for (let i = 0; i < 60; i++) {
    const suffix = String.fromCharCode(97 + Math.floor(i / 26)) + String.fromCharCode(97 + i % 26);
    countries[suffix] = { currency_code: `x${suffix}`, currency_name: `Currency ${i}` };
    feed.usd[`x${suffix}`] = i + 2;
  }
  countries.bd = { currency_code: 'bdt', currency_name: 'Taka' };
  const state = { rates: { USD: 1, BDT: 100 }, rateDate: date };
  let operations = [];
  axios.get = async url => ({ data: url.includes('country.json') ? countries : feed });
  Currency.find = () => ({ lean: async () => [{ _id: 'bd', currencyCode: 'BDT', countryCode: 'BD', countryCodes: ['BD'], status: 'inactive', isDefault: true }] });
  Currency.bulkWrite = async ops => { operations = ops; };
  ExchangeRateSnapshot.updateOne = async (_filter, update) => { if (update.$set) Object.assign(state, update.$set); };
  ExchangeRateSnapshot.findOneAndUpdate = () => ({ lean: async () => ({ ...state }) });
  ExchangeRateSnapshot.findById = () => ({ lean: async () => state });
  try {
    const status = await syncInternationalRates(true);
    assert.equal(status.lastError, null);
    assert.equal(state.rates.BDT, 120);
    assert.equal(state.rateDate, date);
    assert.ok(operations.length >= 50);
    const existing = operations.find(op => op.updateOne.filter._id === 'bd');
    assert.deepEqual(Object.keys(existing.updateOne.update), ['$addToSet']);
    assert.ok(operations.filter(op => op.updateOne.upsert).every(op => !op.updateOne.update.$setOnInsert.isDefault));
  } finally {
    [axios.get, Currency.find, Currency.bulkWrite, ExchangeRateSnapshot.updateOne, ExchangeRateSnapshot.findOneAndUpdate, ExchangeRateSnapshot.findById] = originals;
  }
});
