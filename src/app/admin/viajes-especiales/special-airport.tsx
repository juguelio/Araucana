"use client";

import { useEffect, useState } from "react";
import type { FlightOption } from "@/app/reservar/[slug]/airport-search";
import type { PrivateAirportLeg } from "@/app/reservar/[slug]/private-airport-context";
import { TripSearchBar, type Sentido } from "@/app/reservar/[slug]/ida-y-vuelta/trip-search-bar";
import type { AirportFares } from "@/lib/airport/fares";
import { separarVuelosDelSelector } from "@/lib/airport/flight-selector";
import { flightLocalTime, type PrivateLeg } from "@/lib/airport/private-itinerary";
import { localInput, pointsForLeg, type Leg } from "@/lib/special-trips/data";
import { departureDay, lastDay } from "@/lib/special-trips/itinerary";
import { isChapelcoAirport } from "../reservas/nueva/creator-places";

function directionFor(leg: Leg): Sentido | undefined {
  if (isChapelcoAirport(leg.origin) && (leg.originMode !== "auto" || leg.legKind === "return")) return "ARRIVAL";
  if (isChapelcoAirport(leg.destination)) return "DEPARTURE";
}

function flightRows(route: Leg[]) {
  return route.flatMap((row, index) => {
    const direction = directionFor(row);
    return direction ? [{ index, direction, row }] : [];
  });
}

function FlightPicker({ slug, leg, min, remove, back, select }: {
  back: boolean; slug: string; leg: PrivateAirportLeg; min: string; remove?: () => void;
  select: (date: string, flight: FlightOption | null) => void;
}) {
  const [result, setResult] = useState<{ date: string; flights: FlightOption[]; error?: string }>();
  const { date, direction, flight } = leg;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch(`/api/v1/airport/flights?slug=${encodeURIComponent(slug)}&date=${date}`, { signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || "No pudimos consultar los vuelos.");
        if (!controller.signal.aborted) setResult({ date, flights: data.flights });
      } catch (e) {
        if (!controller.signal.aborted) setResult({ date, flights: [], error: e instanceof Error ? e.message : "No pudimos consultar los vuelos." });
      }
    }
    void load();
    return () => controller.abort();
  }, [date, slug]);
  const loaded = result?.date === date;
  const { reservables } = separarVuelosDelSelector(loaded ? result.flights : [], direction, true);
  return <>
    <TripSearchBar openFirstFlight flightOnly={{ remove }} tramos={[{
      sentido: direction, etapa: back ? "Vuelta" : "Ida", minimo: min, fecha: date,
      titulo: direction === "ARRIVAL" ? "Llegada a Chapelco" : "Salida de Chapelco",
      pregunta: "Elegí el día y el vuelo del traslado privado.", opciones: reservables,
      elegido: flight?.id ?? "", cargando: !loaded
    }]} onFecha={(_, day) => select(day, null)} onVuelo={(_, id) => select(date, reservables.find(v => v.id === id) ?? null)} />
    {loaded && result.error && <p role="alert" className="error">{result.error}</p>}
  </>;
}

export function useSpecialAirport(fares: AirportFares | undefined, route: Leg[], day: string,
  setRoute: (legs: Leg[]) => void, setDay: (date: string) => void) {
  const [chosen, setChosen] = useState<Partial<Record<Sentido, FlightOption>>>({});
  const flights = fares ? flightRows(route) : [];
  function update(next: Leg[]) {
    setRoute(next);
    if (!flights.length) return;
    const remaining = flightRows(next);
    // Un cambio de sentido o la eliminación de una fila descarta su vuelo.
    setChosen(current => Object.fromEntries(remaining.map(({ direction }) => [direction, current[direction]])));
  }

  if (!flights.length || !fares) return { update };
  const today = localInput(new Date()).slice(0, 10);
  const first = flights[0];
  const slug = fares[first.direction]?.slug;
  const minimum = (index: number) => [today, lastDay(route.slice(0, index))].sort().at(-1)!;
  const legs = flights.slice(0, 2).map(({ direction, row, index }): PrivateAirportLeg => {
    const flight = chosen[direction];
    const date = flight ? localInput(new Date(flight.scheduledAt)).slice(0, 10)
      : departureDay(row) || (index ? minimum(index) : day || today);
    return { direction, date, flight: flight ?? null, clearFlight: () => select(index, direction, date, null) };
  });
  function select(index: number, direction: Sentido, date: string, flight: FlightOption | null) {
    setChosen(current => ({ ...current, [direction]: flight ?? undefined }));
    if (!index) setDay(date);
    setRoute(route.map((leg, i) => i === index
      ? { ...leg, departure: flight ? flightLocalTime(flight) : "", departureDate: flight ? undefined : date } : leg));
  }

  const error = flights.some(({ direction }) => !fares[direction]) ? "No hay una tarifa activa para ese sentido del traslado."
    : flights.some(({ row }) => isChapelcoAirport(row.origin) && isChapelcoAirport(row.destination)) ? "Elegí un extremo fuera del aeropuerto."
    : flights.length > 2 || flights[1]?.direction === first.direction ? "Elegí como máximo una llegada y una salida por viaje."
    : flights[1] && flights[1].index !== route.length - 1 ? "Las paradas deben quedar antes del vuelo de vuelta."
    : route.some(leg => pointsForLeg(leg).length) ? "En el privado, cargá los puntos como paradas con fecha."
    : "";
  function schedule(index: number, remove: () => void) {
    const slot = flights.findIndex(f => f.index === index);
    if (slot < 0) return null;
    const leg = legs[slot];
    return slug && leg ? <FlightPicker key={leg.direction} leg={leg} slug={slug} min={minimum(index)} back={slot > 0}
      remove={index ? remove : undefined} select={(date, flight) => select(index, leg.direction, date, flight)} />
      : <div role="alert">{error} {index > 0 && <button type="button" onClick={remove}>Quitar tramo</button>}</div>;
  }
  const itinerary: PrivateLeg[] = route.flatMap((row, index) => flights.some(f => f.index === index) ? [] : [{
    ...row, legKind: row.legKind === "outing" ? "outing" : "transfer", originMode: row.originMode ?? "manual",
    ...(index < first.index && { beforeFlight: true as const })
  }]);
  return { update, schedule, transfer: { rows: flights.map(f => f.row), itinerary, legs, slug, error } };
}
