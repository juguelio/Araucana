import { horaEfectivaDelVuelo, type HorarioDeVuelo } from "./effective-time";
import { airportLegQuote, type AirportLegFare, type AirportQuoteOptions } from "./leg-quote";

type Direction = "ARRIVAL" | "DEPARTURE";

/** Compara los tramos por la hora que ve el pasajero al elegirlos. */
export function effectiveFlightTime(flight: HorarioDeVuelo<Date | string>) {
  return new Date(horaEfectivaDelVuelo(flight)).getTime();
}

export function roundTripOrderValid(arrival: Parameters<typeof effectiveFlightTime>[0], departure: Parameters<typeof effectiveFlightTime>[0], firstLeg: Direction) {
  const difference = effectiveFlightTime(departure) - effectiveFlightTime(arrival);
  return firstLeg === "ARRIVAL" ? difference > 0 : difference < 0;
}

export function orderedRoundTrip<T>(arrival: T, departure: T, firstLeg: Direction) {
  return firstLeg === "ARRIVAL"
    ? [{ label: "Ida · Llegada", value: arrival }, { label: "Vuelta · Salida", value: departure }]
    : [{ label: "Ida · Salida", value: departure }, { label: "Vuelta · Llegada", value: arrival }];
}

/** Cotización por tramo: incluye zona y equipaje; nunca suma monedas distintas. */
export function roundTripQuote(input: AirportQuoteOptions & { arrival: AirportLegFare; departure: AirportLegFare }) {
  const arrival = airportLegQuote(input.arrival, input);
  const departure = airportLegQuote(input.departure, input);
  const totals = new Map<string, number>();
  for (const leg of [arrival, departure]) totals.set(leg.currency, (totals.get(leg.currency) ?? 0) + leg.totalCents);
  return { arrival, departure, totals: [...totals].map(([currency, amountCents]) => ({ currency, amountCents })) };
}
