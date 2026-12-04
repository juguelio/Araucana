import { fareCounts, reservationTotalCents } from "@/lib/booking/passenger-fares";
import { airportExtrasBreakdown, type AirportExtras } from "./extras";
import { isPaihuen, PAIHUEN_UNIT_CENTS } from "./paihuen";
import { chargesZoneExtra, type AirportCoverage, type PickupPoint } from "./pickup-zone";

export type AirportLegFare = {
  priceCents: number;
  currency: string;
  point?: PickupPoint | null;
  name?: string | null;
  label?: string | null;
  overrideTotalCents?: number | null;
  privateTransfer?: boolean;
};

export type AirportQuoteOptions = {
  passengerCount: number;
  halfFareCount: number;
  freeFareCount: number;
  sportsLuggageCount?: number;
  coverage: AirportCoverage;
  extras: Pick<AirportExtras, "zoneExtraCents" | "sportsLuggageCents">;
};

export function airportLegQuote(fare: AirportLegFare, options: AirportQuoteOptions) {
  const paihuenFareCents = !fare.privateTransfer && fare.currency === "ARS" && isPaihuen(fare.name, fare.label, fare.point)
    ? PAIHUEN_UNIT_CENTS : 0;
  const extras = airportExtrasBreakdown({
    zoneExtra: !fare.privateTransfer && !paihuenFareCents && chargesZoneExtra(fare.point, options.coverage),
    sportsLuggageCount: options.sportsLuggageCount
  }, paihuenFareCents ? { zoneExtraCents: 0, sportsLuggageCents: 0 } : options.extras);
  const priceCents = paihuenFareCents || fare.priceCents;
  const passengerTotal = reservationTotalCents(priceCents, fareCounts(options.passengerCount, options.halfFareCount, options.freeFareCount));
  return {
    currency: fare.currency,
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
  const paihuenFareCents = fare.currency === "ARS" && atPaihuen ? previousFare || PAIHUEN_UNIT_CENTS : 0;
  const zoneNow = previous.zoneExtraCents ?? 0;
  let zoneExtraCents = zoneNow;
  let sportsLuggageUnitCents = previous.sportsLuggageUnitCents ?? 0;
  if (paihuenFareCents) return { paihuenFareCents, paihuenUnitCents: 0, zoneExtraCents: 0, sportsLuggageUnitCents: 0 };
  if (previousFare) sportsLuggageUnitCents = extras.sportsLuggageCents;
  if (fare.point && (changed.address || previousFare)) {
    zoneExtraCents = chargesZoneExtra(fare.point, coverage) ? zoneNow || extras.zoneExtraCents : 0;
  }
  return {
    paihuenFareCents,
    paihuenUnitCents: 0,
    zoneExtraCents,
    sportsLuggageUnitCents
  };
}
