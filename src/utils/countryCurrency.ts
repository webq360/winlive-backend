interface CountryEntry { name: string; isoCode?: string }
interface CurrencyEntry {
  currencyCode: string;
  countryCode: string;
  countryCodes?: string[];
  status: string;
}

/** Resolve the account currency from the admin's country mapping. */
export function resolveCountryCurrency(
  country: string,
  countries: CountryEntry[],
  currencies: CurrencyEntry[],
): string | undefined {
  const normalized = country.trim().toUpperCase();
  if (!normalized) return undefined;
  const entry = countries.find(c => c.name.trim().toUpperCase() === normalized);
  const iso = (entry?.isoCode || normalized).trim().toUpperCase();
  const matches = currencies.filter(c => c.status === 'active' &&
    [c.countryCode, ...(c.countryCodes || [])].some(code => code.trim().toUpperCase() === iso));
  return matches.length === 1 ? matches[0].currencyCode : undefined;
}
