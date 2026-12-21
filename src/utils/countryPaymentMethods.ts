interface Country { name: string; isoCode?: string; isDefault?: boolean }
interface Method { country: string; countryCode?: string; isActive: boolean }

/** Only use the requested country, then the configured default country. */
export function selectCountryPaymentMethods<T extends Method>(methods: T[], countries: Country[], requested: string): T[] {
  const normalize = (value: string) => value.trim().toUpperCase();
  const forCountry = (value: string) => {
    if (!value.trim()) return [];
    const country = countries.find(c => normalize(c.name) === normalize(value) || normalize(c.isoCode || '') === normalize(value));
    const aliases = new Set([value, country?.name || '', country?.isoCode || ''].filter(Boolean).map(normalize));
    return methods.filter(m => m.isActive && (aliases.has(normalize(m.country)) || (!!m.countryCode && aliases.has(normalize(m.countryCode)))));
  };
  const local = forCountry(requested);
  if (local.length) return local;
  const defaults = countries.filter(c => c.isDefault);
  return defaults.length === 1 ? forCountry(defaults[0].name) : [];
}
