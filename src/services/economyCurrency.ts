import { Currency } from '../models/Currency';

export async function getEconomyCurrency() {
  const defaults = await Currency.find({ isDefault: true, status: 'active' }).select('currencyCode symbol').lean();
  return defaults.length === 1
    ? { economyCurrency: defaults[0].currencyCode, economyCurrencySymbol: defaults[0].symbol }
    : { economyCurrency: null, economyCurrencySymbol: null };
}
