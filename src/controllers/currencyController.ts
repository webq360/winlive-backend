import { Request, Response } from 'express';
import { Currency } from '../models/Currency';
import { applyInternationalRates, effectiveCurrencies, getInternationalRateState, syncInternationalRates } from '../services/internationalRates';

export const getRateSyncStatus = async (_req: Request, res: Response) => {
  try {
    res.json({ success: true, data: (await getInternationalRateState()).metadata });
  } catch {
    res.status(503).json({ success: false, message: 'Rate sync status is unavailable.' });
  }
};

export const refreshInternationalRates = async (_req: Request, res: Response) => {
  try {
    const data = await syncInternationalRates(true);
    res.status(data.lastError ? 503 : 200).json({ success: !data.lastError, data,
      message: data.lastError || 'Latest available international rates synchronized.' });
  } catch {
    res.status(503).json({ success: false, message: 'Rate synchronization is unavailable. Please try again.' });
  }
};

async function validateCountries(codes: unknown, fallback: string, excludeId?: string): Promise<string[]> {
  const values = Array.isArray(codes) ? codes.map(code => String(code).trim().toUpperCase()).filter(Boolean) : [fallback];
  const unique = [...new Set(values)];
  if (!unique.length || unique.some(code => !/^[A-Z]{2}$/.test(code))) throw new Error('Enter valid two-letter country codes');
  const duplicate = await Currency.findOne({ ...(excludeId ? { _id: { $ne: excludeId } } : {}), $or: [{ countryCodes: { $in: unique } }, { countryCode: { $in: unique } }] });
  if (duplicate) throw new Error(`A country is already assigned to ${duplicate.currencyCode}`);
  return unique;
}

const DEFAULT_CURRENCIES = [
  {
    name: 'INR',
    symbol: '₹',
    countryCode: 'IN',
    currencyCode: 'INR',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'USD',
    symbol: '$',
    countryCode: 'US',
    currencyCode: 'USD',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'BDT',
    symbol: '৳',
    countryCode: 'BD',
    currencyCode: 'BDT',
    isDefault: true,
    status: 'active',
  },
  {
    name: 'EUR',
    symbol: '€',
    countryCode: 'EU',
    currencyCode: 'EUR',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'GBP',
    symbol: '£',
    countryCode: 'GB',
    currencyCode: 'GBP',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'AED',
    symbol: 'AED',
    countryCode: 'AE',
    currencyCode: 'AED',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'SAR',
    symbol: 'SAR',
    countryCode: 'SA',
    currencyCode: 'SAR',
    isDefault: false,
    status: 'active',
  },
];

export const getAllCurrencies = async (_req: Request, res: Response): Promise<void> => {
  try {
    let currencies = await Currency.find().sort({ isDefault: -1, createdAt: 1 });

    if (currencies.length === 0) {
      await Currency.bulkWrite(DEFAULT_CURRENCIES.map(entry => ({ updateOne: {
        filter: { currencyCode: entry.currencyCode }, update: { $setOnInsert: entry }, upsert: true,
      } })));
      currencies = await Currency.find().sort({ isDefault: -1, createdAt: 1 });
    }

    const { snapshot, metadata } = await getInternationalRateState();
    const effective = applyInternationalRates(currencies.map(c => c.toObject()), snapshot?.rates || {}, snapshot?.rateDate || '');
    const base = effective.find((currency) => currency.isDefault);
    const baseAnchor = base?.exchangeAnchor || 1;
    const data = effective.map((currency) => ({
      ...currency,
      countryCodes: currency.countryCodes?.length ? currency.countryCodes : [currency.countryCode],
      ratePerDefault: currency.isDefault ? 1 : currency.exchangeAnchor ? baseAnchor / currency.exchangeAnchor : null,
    }));
    res.json({
      success: true,
      total: data.length,
      rateSync: metadata,
      data,
    });
  } catch (error: any) {
    console.error('Error fetching currencies:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch currencies',
      error: error.message,
    });
  }
};

export const getCurrencyById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const currency = await Currency.findById(id);

    if (!currency) {
      res.status(404).json({ success: false, message: 'Currency not found' });
      return;
    }

    res.json({ success: true, data: currency });
  } catch (error: any) {
    console.error('Error fetching currency:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch currency',
      error: error.message,
    });
  }
};

export const createCurrency = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, symbol, countryCode, currencyCode, isDefault = false, status = 'active', ratePerDefault, countryCodes } = req.body;

    if (!name || !name.trim()) {
      res.status(400).json({ success: false, message: 'Currency name is required' });
      return;
    }
    if (!symbol || !symbol.trim()) {
      res.status(400).json({ success: false, message: 'Currency symbol is required' });
      return;
    }
    if (!countryCode || !countryCode.trim()) {
      res.status(400).json({ success: false, message: 'Country code is required' });
      return;
    }
    if (!currencyCode || !currencyCode.trim()) {
      res.status(400).json({ success: false, message: 'Currency code is required' });
      return;
    }

    const cleanCurrencyCode = currencyCode.trim().toUpperCase();
    const cleanCountryCode = countryCode.trim().toUpperCase();
    const cleanCountries = await validateCountries(countryCodes, cleanCountryCode);

    const existing = await Currency.findOne({ currencyCode: cleanCurrencyCode });
    if (existing) {
      res.status(400).json({ success: false, message: `Currency with code ${cleanCurrencyCode} already exists` });
      return;
    }

    const baseDocument = await Currency.findOne({ isDefault: true });
    const base = baseDocument ? (await effectiveCurrencies([baseDocument.toObject()]))[0] : null;
    const rate = Number(ratePerDefault);
    if (base && (!Number.isFinite(rate) || rate <= 0)) {
      res.status(400).json({ success: false, message: 'Enter a positive exchange rate for the default currency' });
      return;
    }
    if (isDefault && status !== 'active') {
      res.status(400).json({ success: false, message: 'Default currency must be active' });
      return;
    }
    if (isDefault) {
      if (baseDocument && !baseDocument.exchangeAnchor) { baseDocument.exchangeAnchor = base?.exchangeAnchor || 1; await baseDocument.save(); }
      await Currency.updateMany({}, { isDefault: false });
    }

    const newCurrency = new Currency({
      name: name.trim(),
      symbol: symbol.trim(),
      countryCode: cleanCountries[0],
      currencyCode: cleanCurrencyCode,
      isDefault: Boolean(isDefault),
      status,
      exchangeAnchor: base ? (base.exchangeAnchor || 1) / rate : 1,
      countryCodes: cleanCountries,
    });

    await newCurrency.save();

    res.status(201).json({
      success: true,
      message: 'Currency created successfully',
      data: newCurrency,
    });
  } catch (error: any) {
    console.error('Error creating currency:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to create currency',
      error: error.message,
    });
  }
};

export const updateCurrency = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, symbol, countryCode, currencyCode, isDefault, status, ratePerDefault, countryCodes } = req.body;

    const currency = await Currency.findById(id);
    if (!currency) {
      res.status(404).json({ success: false, message: 'Currency not found' });
      return;
    }

    if (currencyCode && currencyCode.trim().toUpperCase() !== currency.currencyCode) {
      res.status(400).json({ success: false, message: 'Currency codes cannot be changed because existing prices and transactions use them' });
      return;
    }

    if (name !== undefined) currency.name = name.trim();
    if (symbol !== undefined) currency.symbol = symbol.trim();
    if (countryCode !== undefined || countryCodes !== undefined) {
      const cleanCountries = await validateCountries(countryCodes, String(countryCode || currency.countryCode).trim().toUpperCase(), id);
      currency.countryCode = cleanCountries[0];
      currency.countryCodes = cleanCountries;
    }
    if (status !== undefined) currency.status = status;
    if (ratePerDefault !== undefined && !currency.isDefault) {
      const { snapshot } = await getInternationalRateState();
      if (snapshot?.rates?.[currency.currencyCode]) {
        res.status(400).json({ success: false, message: 'This currency uses automatic international rates. Manual rate editing is disabled.' });
        return;
      }
      const rate = Number(ratePerDefault);
      if (!Number.isFinite(rate) || rate <= 0) {
        res.status(400).json({ success: false, message: 'Enter a positive exchange rate' });
        return;
      }
      const baseDocument = await Currency.findOne({ isDefault: true });
      const base = baseDocument ? (await effectiveCurrencies([baseDocument.toObject()]))[0] : null;
      if (!base) { res.status(400).json({ success: false, message: 'Set a default currency first' }); return; }
      currency.exchangeAnchor = (base.exchangeAnchor || 1) / rate;
    }
    if ((isDefault === true || currency.isDefault) && status === 'inactive') {
      res.status(400).json({ success: false, message: 'Default currency must be active' }); return;
    }
    if (currency.isDefault && isDefault === false) {
      res.status(400).json({ success: false, message: 'Select another default currency first' }); return;
    }

    if (isDefault === true) {
      const effective = (await effectiveCurrencies([currency.toObject()]))[0];
      if (effective.exchangeAnchor) currency.exchangeAnchor = effective.exchangeAnchor;
      if (!currency.isDefault && !currency.exchangeAnchor) {
        res.status(400).json({ success: false, message: 'Set an exchange rate before making this currency the default' }); return;
      }
      const current = await Currency.findOne({ isDefault: true });
      if (current && !current.exchangeAnchor) { current.exchangeAnchor = 1; await current.save(); }
      await Currency.updateMany({ _id: { $ne: id } }, { isDefault: false });
      currency.isDefault = true;
    } else if (isDefault === false) {
      currency.isDefault = false;
    }

    await currency.save();

    res.json({
      success: true,
      message: 'Currency updated successfully',
      data: currency,
    });
  } catch (error: any) {
    console.error('Error updating currency:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to update currency',
      error: error.message,
    });
  }
};

export const deleteCurrency = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const currency = await Currency.findById(id);

    if (!currency) {
      res.status(404).json({ success: false, message: 'Currency not found' });
      return;
    }

    if (currency.isDefault) {
      res.status(400).json({
        success: false,
        message: 'Cannot delete the default currency. Please set another currency as default first.',
      });
      return;
    }

    await Currency.findByIdAndDelete(id);

    res.json({
      success: true,
      message: 'Currency deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting currency:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete currency',
      error: error.message,
    });
  }
};

export const setDefaultCurrency = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const currency = await Currency.findById(id);

    if (!currency) {
      res.status(404).json({ success: false, message: 'Currency not found' });
      return;
    }

    if (currency.status !== 'active') {
      res.status(400).json({ success: false, message: 'Default currency must be active' }); return;
    }
    const effective = (await effectiveCurrencies([currency.toObject()]))[0];
    if (effective.exchangeAnchor) currency.exchangeAnchor = effective.exchangeAnchor;
    const current = await Currency.findOne({ isDefault: true });
    if (!currency.isDefault && !currency.exchangeAnchor) {
      res.status(400).json({ success: false, message: 'Set an exchange rate before making this currency the default' }); return;
    }
    if (current && !current.exchangeAnchor) { current.exchangeAnchor = 1; await current.save(); }
    // Unset all others
    await Currency.updateMany({}, { isDefault: false });

    // Set this one
    currency.isDefault = true;
    await currency.save();

    res.json({
      success: true,
      message: `${currency.name} (${currency.currencyCode}) is now the default currency`,
      data: currency,
    });
  } catch (error: any) {
    console.error('Error setting default currency:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to set default currency',
      error: error.message,
    });
  }
};

