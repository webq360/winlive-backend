import { Country } from '../models/Country';
import { Currency } from '../models/Currency';
import { Setting } from '../models/Setting';
import { resolveCountryCurrency } from '../utils/countryCurrency';
import { effectiveCurrencies } from './internationalRates';

// exchangeAnchor is the value of one currency unit in the shared anchor.
export function withdrawalRate(sourceCode: string, targetCode: string, sourceAnchor?: number, targetAnchor?: number): number {
  if (sourceCode === targetCode) return 1;
  if (!sourceAnchor || !targetAnchor || !Number.isFinite(sourceAnchor) || !Number.isFinite(targetAnchor) || sourceAnchor <= 0 || targetAnchor <= 0) {
    throw new Error('Withdrawal exchange rate is not configured. Please contact support.');
  }
  const rate = sourceAnchor / targetAnchor;
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('Invalid withdrawal exchange rate');
  return rate;
}

export async function getWithdrawalTerms(country: string) {
  const [countries, storedCurrencies, setting] = await Promise.all([
    Country.find({}).select('name isoCode').lean(),
    Currency.find({ status: 'active' }).lean(),
    Setting.findOne(),
  ]);
  const currencies = await effectiveCurrencies(storedCurrencies);
  const code = resolveCountryCurrency(country, countries, currencies);
  const target = currencies.find(c => c.currencyCode === code);
  const defaults = currencies.filter(c => c.isDefault);
  const base = defaults.length === 1 ? defaults[0] : undefined;
  if (!target || !base) throw new Error('Withdrawal currency is not configured for your country. Please contact support.');
  const rate = withdrawalRate(base.currencyCode, target.currencyCode,
    base.exchangeAnchor ?? 1,
    target.exchangeAnchor ?? (target.isDefault ? 1 : undefined));
  const beanPrice = setting && setting.beanDefaultPrice > 0 ? setting.beanDefaultPrice : 0.001;
  const minimumBeans = setting && setting.minBeanWithdrawBeans > 0 ? setting.minBeanWithdrawBeans : 1000;
  return {
    currency: target.currencyCode,
    symbol: target.symbol,
    ratePerBean: beanPrice * rate,
    minimumBeans,
    minimumAmount: Number((minimumBeans * beanPrice * rate).toFixed(2)),
  };
}
