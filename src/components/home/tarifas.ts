import { LOCALE_TAGS, type Locale } from "@/i18n/config";

type Tarifa = { priceCents: number; currency: string };

export function precio(cents: number, currency: string, locale: Locale) {
  return new Intl.NumberFormat(LOCALE_TAGS[locale], {
    style: "currency", currency, currencyDisplay: "code",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2
  }).format(cents / 100);
}

export function minimosPorMoneda(tarifas: Tarifa[], locale: Locale) {
  const minimos = new Map<string, number>();
  for (const { currency, priceCents } of tarifas) {
    minimos.set(currency, Math.min(minimos.get(currency) ?? priceCents, priceCents));
  }
  const importes = [...minimos.keys()].sort().map(currency => precio(minimos.get(currency)!, currency, locale));
  return new Intl.ListFormat(LOCALE_TAGS[locale], { type: "disjunction" }).format(importes);
}
