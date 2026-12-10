import { fareCounts, reservationTotalCents } from "@/lib/booking/passenger-fares";
import type { CollectionCurrency } from "@/lib/payments/currency";
import { airportExtraPrices, airportExtrasBreakdown, type AirportExtraPrices } from "./extras";
import { isPaihuen, PAIHUEN_UNIT_CENTS } from "./paihuen";
import { chargesZoneExtra, type AirportCoverage, type PickupPoint } from "./pickup-zone";

export type AirportLegFare = {
  priceCents: number;
  currency: string;
  point?: PickupPoint | null;
  name?: string | null;
  label?: string | null;
  overrideTotalCents?: number | null;
  overrideCurrency?: CollectionCurrency;
  privateTransfer?: boolean;
};

export type AirportQuoteOptions = {
  passengerCount: number;
  halfFareCount: number;
  freeFareCount: number;
  sportsLuggageCount?: number;
  coverage: AirportCoverage;
  extras: AirportExtraPrices;
};

function paihuenPrice(currency: string, extras: AirportExtraPrices) {
  if (currency === "ARS") return PAIHUEN_UNIT_CENTS;
  return currency === "USD" ? extras.paihuenUsdCents ?? 0 : 0;
}

export function airportLegQuote(fare: AirportLegFare, options: AirportQuoteOptions) {
  const currency = fare.overrideTotalCents != null ? fare.overrideCurrency ?? fare.currency : fare.currency;
  const paihuenFareCents = !fare.privateTransfer && isPaihuen(fare.name, fare.label, fare.point)
    ? paihuenPrice(currency, options.extras) : 0;
  const extras = airportExtrasBreakdown({
    zoneExtra: !fare.privateTransfer && !paihuenFareCents && chargesZoneExtra(fare.point, options.coverage),
    sportsLuggageCount: options.sportsLuggageCount
  }, paihuenFareCents ? { zoneExtraCents: 0, sportsLuggageCents: 0 } : airportExtraPrices(options.extras, currency));
  const priceCents = paihuenFareCents || (currency === fare.currency ? fare.priceCents : 0);
  const passengerTotal = reservationTotalCents(priceCents, fareCounts(options.passengerCount, options.halfFareCount, options.freeFareCount));
  return {
    currency,
    priceCents,
    paihuenFareCents,
    extras,
    totalCents: fare.overrideTotalCents ?? passengerTotal + extras.totalCents
  };
}

type StoredAirportCharges = {
  paihuenFareCents?: number;
  paihuenUnitCents?: number;
  zoneExtraCents?: number;
  sportsLuggageUnitCents?: number;
};

/** Al editar, los extras conservan su precio de venta salvo que el traslado cambie de tarifa. */
export function editedAirportCharges(
  previous: StoredAirportCharges,
  fare: Pick<AirportLegFare, "name" | "label" | "point" | "currency">,
  changed: { address: boolean; name: boolean },
  coverage: AirportCoverage,
  extras: AirportQuoteOptions["extras"]
) {
  const previousFare = previous.paihuenFareCents ?? 0;
  const keptPaihuen = !changed.address && !changed.name && (previousFare || previous.paihuenUnitCents);
  const atPaihuen = keptPaihuen || isPaihuen(fare.name, fare.label, fare.point);
  const paihuenFareCents = atPaihuen ? previousFare || paihuenPrice(fare.currency, extras) : 0;
  const prices = airportExtraPrices(extras, fare.currency);
  const zoneNow = previous.zoneExtraCents ?? 0;
  let zoneExtraCents = zoneNow;
  let sportsLuggageUnitCents = previous.sportsLuggageUnitCents ?? 0;
  if (paihuenFareCents) return { paihuenFareCents, paihuenUnitCents: 0, zoneExtraCents: 0, sportsLuggageUnitCents: 0 };
  if (previousFare) sportsLuggageUnitCents = prices.sportsLuggageCents;
  if (fare.point && (changed.address || previousFare)) {
    zoneExtraCents = chargesZoneExtra(fare.point, coverage) ? zoneNow || prices.zoneExtraCents : 0;
  }
  return {
    paihuenFareCents,
    paihuenUnitCents: 0,
    zoneExtraCents,
    sportsLuggageUnitCents
  };
}
