import { Request, Response } from 'express';
import { Currency } from '../models/Currency';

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
    isDefault: true,
    status: 'active',
  },
  {
    name: 'BDT',
    symbol: '৳',
    countryCode: 'BD',
    currencyCode: 'BDT',
    isDefault: false,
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
      await Currency.insertMany(DEFAULT_CURRENCIES);
      currencies = await Currency.find().sort({ isDefault: -1, createdAt: 1 });
    }

    res.json({
      success: true,
      total: currencies.length,
      data: currencies,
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
    const { name, symbol, countryCode, currencyCode, isDefault = false, status = 'active', rateToUSD = 1 } = req.body;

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

    const existing = await Currency.findOne({ currencyCode: cleanCurrencyCode });
    if (existing) {
      res.status(400).json({ success: false, message: `Currency with code ${cleanCurrencyCode} already exists` });
      return;
    }

    if (isDefault) {
      await Currency.updateMany({}, { isDefault: false });
    }

    const newCurrency = new Currency({
      name: name.trim(),
      symbol: symbol.trim(),
      countryCode: cleanCountryCode,
      currencyCode: cleanCurrencyCode,
      isDefault: Boolean(isDefault),
      status,
      rateToUSD: Number(rateToUSD) || 1,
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
      message: 'Failed to create currency',
      error: error.message,
    });
  }
};

export const updateCurrency = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, symbol, countryCode, currencyCode, isDefault, status, rateToUSD } = req.body;

    const currency = await Currency.findById(id);
    if (!currency) {
      res.status(404).json({ success: false, message: 'Currency not found' });
      return;
    }

    if (currencyCode && currencyCode.trim().toUpperCase() !== currency.currencyCode) {
      const cleanCode = currencyCode.trim().toUpperCase();
      const existing = await Currency.findOne({ currencyCode: cleanCode });
      if (existing && existing._id.toString() !== id) {
        res.status(400).json({ success: false, message: `Currency code ${cleanCode} already exists` });
        return;
      }
      currency.currencyCode = cleanCode;
    }

    if (name !== undefined) currency.name = name.trim();
    if (symbol !== undefined) currency.symbol = symbol.trim();
    if (countryCode !== undefined) currency.countryCode = countryCode.trim().toUpperCase();
    if (status !== undefined) currency.status = status;
    if (rateToUSD !== undefined) currency.rateToUSD = Number(rateToUSD) || 1;

    if (isDefault === true) {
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
      message: 'Failed to update currency',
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

