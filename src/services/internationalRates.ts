import axios from 'axios';
import { Currency } from '../models/Currency';
import { ExchangeRateSnapshot } from '../models/ExchangeRateSnapshot';

const snapshotId = 'international';
const hour = 60 * 60 * 1000;
const provider = 'Fawaz Exchange API';

export function parseRateFeed(body: any, now = Date.now()): { rates: Record<string, number>; date: string } {
  if (!body || typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) || !body.usd || typeof body.usd !== 'object') throw new Error('Invalid rate feed');
  const time = Date.parse(body.date);
  if (!Number.isFinite(time) || time > now + 86400000 || now - time > 7 * 86400000) throw new Error('Rate feed date is unavailable or too old');
  const rates: Record<string, number> = {};
  for (const [key, value] of Object.entries(body.usd)) {
    if (!/^[a-z]{3}$/.test(key)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || !Number.isFinite(1 / value)) throw new Error('Invalid exchange rate');
    rates[key.toUpperCase()] = value;
  }
  if (rates.USD !== 1) throw new Error('Invalid feed base');
  return { rates, date: body.date };
}

export function parseCountryCatalog(body: any, rates: Record<string, number>) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid country catalog');
  const grouped = new Map<string, { currencyCode: string; name: string; symbol: string; countryCodes: string[] }>();
  for (const [country, entry] of Object.entries(body) as [string, any][]) {
    const code = typeof entry?.currency_code === 'string' ? entry.currency_code.toUpperCase() : '';
    if (!/^[a-z]{2}$/.test(country) || !/^[A-Z]{3}$/.test(code) || !rates[code]) continue;
    if (!grouped.has(code)) {
      const symbol = new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find(p => p.type === 'currency')?.value || code;
      grouped.set(code, { currencyCode: code, name: String(entry.currency_name || code), symbol, countryCodes: [] });
    }
    grouped.get(code)!.countryCodes.push(country.toUpperCase());
  }
  return [...grouped.values()];
}

export function applyInternationalRates<T extends { currencyCode: string; exchangeAnchor?: number }>(currencies: T[], rates: Record<string, number>, rateDate: string) {
  return currencies.map(c => {
    const rate = rates[c.currencyCode];
    return rate && Number.isFinite(rate) && rate > 0
      ? { ...c, exchangeAnchor: 1 / rate, rateSource: 'international', rateDate }
      : { ...c, rateSource: 'manual', rateDate: null };
  });
}

export async function getInternationalRateState() {
  const snapshot = await ExchangeRateSnapshot.findById(snapshotId).lean();
  return { snapshot, metadata: {
    provider,
    sourceUrl: 'https://github.com/fawazahmed0/exchange-api',
    cadence: 'daily',
    rateDate: snapshot?.rateDate || null,
    currencyCount: snapshot?.currencyCount || 0,
    countryCount: snapshot?.countryCount || 0,
    checkedAt: snapshot?.checkedAt || null,
    syncedAt: snapshot?.syncedAt || null,
    nextCheckAt: snapshot?.nextCheckAt || null,
    lastError: snapshot?.lastError || null,
    stale: !snapshot?.rateDate || Date.now() - Date.parse(snapshot.rateDate) > 3 * 86400000,
  } };
}

export async function effectiveCurrencies<T extends { currencyCode: string; exchangeAnchor?: number }>(currencies: T[]) {
  const { snapshot } = await getInternationalRateState();
  return applyInternationalRates(currencies, snapshot?.rates || {}, snapshot?.rateDate || '');
}

async function fetchFeed() {
  for (const url of [
    'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    'https://latest.currency-api.pages.dev/v1/currencies/usd.json',
  ]) {
    try { return parseRateFeed((await axios.get(url, { timeout: 12000, maxContentLength: 1000000 })).data); }
    catch { /* Try the provider's documented fallback. */ }
  }
  throw new Error('International rate feed is unavailable. Last saved rates are retained.');
}

export async function syncInternationalRates(force = false) {
  const now = new Date();
  await ExchangeRateSnapshot.updateOne({ _id: snapshotId }, { $setOnInsert: { rates: {}, rateDate: '', nextCheckAt: new Date(0), lockedUntil: new Date(0) } }, { upsert: true });
  const lock = await ExchangeRateSnapshot.findOneAndUpdate({
    _id: snapshotId,
    lockedUntil: { $lte: now },
    ...(force ? { $or: [{ lastAttemptAt: { $exists: false } }, { lastAttemptAt: { $lte: new Date(now.getTime() - 60000) } }] } : { nextCheckAt: { $lte: now } }),
  }, { $set: { lockedUntil: new Date(now.getTime() + 120000), lastAttemptAt: now } }, { new: true }).lean();
  if (!lock) return (await getInternationalRateState()).metadata;
  try {
    const feed = await fetchFeed();
    if (lock.rateDate && feed.date < lock.rateDate) throw new Error('Provider returned an older rate snapshot. Existing rates retained.');
    const catalogBody = (await axios.get('https://raw.githubusercontent.com/fawazahmed0/exchange-api/main/country.json', { timeout: 12000, maxContentLength: 1000000 })).data;
    const catalog = parseCountryCatalog(catalogBody, feed.rates);
    if (catalog.length < 50) throw new Error('Incomplete country/rate catalog. Existing rates retained.');
    const existing = await Currency.find().lean();
    const assigned = new Set(existing.flatMap(c => [c.countryCode, ...(c.countryCodes || [])]));
    // Preserve admin country assignments, statuses and the chosen default.
    const hasDefault = existing.some(c => c.isDefault);
    const initialDefault = catalog.some(c => c.currencyCode === 'BDT') ? 'BDT' : 'USD';
    const operations: any[] = [];
    for (const entry of catalog) {
      const current = existing.find(c => c.currencyCode === entry.currencyCode);
      const additions = entry.countryCodes.filter(c => !assigned.has(c));
      if (current) {
        const codes = [...new Set([current.countryCode, ...(current.countryCodes || []), ...additions])];
        operations.push({ updateOne: { filter: { _id: current._id }, update: { $addToSet: { countryCodes: { $each: codes } } } } });
      } else if (additions.length) {
        operations.push({ updateOne: { filter: { currencyCode: entry.currencyCode }, update: { $setOnInsert: {
          name: entry.name, symbol: entry.symbol, currencyCode: entry.currencyCode,
          countryCode: additions[0], countryCodes: additions, status: 'active',
          isDefault: !hasDefault && entry.currencyCode === initialDefault,
          exchangeAnchor: 1 / feed.rates[entry.currencyCode],
        } }, upsert: true } });
      }
      additions.forEach(c => assigned.add(c));
    }
    if (operations.length) await Currency.bulkWrite(operations);
    await ExchangeRateSnapshot.updateOne({ _id: snapshotId }, { $set: {
      rates: feed.rates, rateDate: feed.date, checkedAt: now, syncedAt: now,
      currencyCount: catalog.length, countryCount: catalog.reduce((n, c) => n + c.countryCodes.length, 0),
      nextCheckAt: new Date(now.getTime() + hour), lockedUntil: new Date(0), lastError: '',
    } });
  } catch {
    await ExchangeRateSnapshot.updateOne({ _id: snapshotId }, { $set: {
      checkedAt: now, nextCheckAt: new Date(now.getTime() + 15 * 60000), lockedUntil: new Date(0),
      lastError: 'Could not refresh international rates. Last saved rates are retained.',
    } });
  }
  return (await getInternationalRateState()).metadata;
}

export function startInternationalRateSync() {
  const run = () => { void syncInternationalRates().catch(() => console.error('International rate sync failed; retrying later.')); };
  run();
  const timer = setInterval(run, 60000);
  timer.unref();
}
