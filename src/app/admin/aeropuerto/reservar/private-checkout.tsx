"use client";

import { ManualFlightButton, type ManualFlight } from "@/app/reservar/[slug]/manual-flight-button";
import { BookingRouteFieldsContext, BookingRoutePanel } from "@/components/booking-route-panel";
import { useContext, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ReferralAgencyField } from "@/components/referral-agency-field";
import { ReservationPriceField } from "@/components/reservation-price-field";
import type { CollectionCurrency } from "@/lib/payments/currency";
import { useRouter } from "next/navigation";
import { PassengerFields, buildPassengerPayload, initialPassenger, validateCheckoutPassenger, type PassengerFieldErrors } from "@/app/reservar/[slug]/passenger-fields";
import { PrivateAirportChoiceContext, PrivateAirportContext, type PrivateAirportLeg } from "@/app/reservar/[slug]/private-airport-context";
import { reservationPriceOverride } from "@/lib/booking/admin-price";
import { nuevaClaveDeIdempotencia } from "@/lib/booking/idempotency";
import { privatePassengerCount, type PrivateStop } from "@/lib/airport/private-transfer";
import { effectiveFlightTime } from "@/lib/airport/round-trip-summary";
import { PrivatePlacesEditor } from "./private-places-editor";
import { CrewDraft, type CrewPair } from "@/components/asignar-flota/crew-draft";
import type { ChoferOpcion, NaveOpcion } from "@/components/asignar-flota/selector-nave-chofer";
import "./private-transfer.css";
import type { AirportFares } from "@/lib/airport/fares";
import { otherAirportBase, type CreatorPlace } from "../../reservas/nueva/creator-places";

function initialLeg(place?: CreatorPlace) {
  return {
    manualFor: "", manualFlight: null as ManualFlight | null, price: "", overrideCurrency: undefined as CollectionCurrency | undefined, crew: [] as CrewPair[],
    stops: [{ destination: place?.name ?? "", point: place?.point, passengers: 1 }] as PrivateStop[]
  };
}
type Draft = ReturnType<typeof initialLeg>;

function manualKey(leg: Pick<PrivateAirportLeg, "direction" | "date">) {
  return `${leg.direction}/${leg.date}`;
}

function legPayload(leg: PrivateAirportLeg, draft: Draft, agency: string) {
  const manual = !leg.flight && draft.manualFor === manualKey(leg) ? draft.manualFlight : null;
  const totalCents = reservationPriceOverride(draft.price, agency);
  return {
    flightNumber: leg.flight?.number ?? manual?.number ?? "",
    serviceDate: leg.date,
    overrideCurrency: totalCents !== undefined ? draft.overrideCurrency : undefined,
    privateFlight: manual ? { number: manual.number, scheduledAt: `${leg.date}T${manual.time}:00-03:00`,
      pickupTime: leg.direction === "DEPARTURE" ? manual.pickupTime || undefined : undefined,
      airline: manual.airline.trim() || undefined, origin: manual.origin.trim() || undefined } : undefined,
    privateTransfer: {
      flightId: leg.flight?.id, stops: draft.stops, crew: draft.crew.length ? draft.crew : undefined,
      totalCents
    }
  };
}

export function AirportTransferChoice({ children, fares, vehicles, drivers, slug, privateBase, initialAgency = "" }: {
  initialAgency?: string;
  privateBase?: CreatorPlace;
  children: ReactNode; fares: AirportFares; vehicles: NaveOpcion[]; drivers: ChoferOpcion[]; slug: string
}) {
  const router = useRouter();
  const route = useContext(BookingRouteFieldsContext);
  const [privateSelected, setPrivateSelected] = useState(Boolean(privateBase));
  const privada = Boolean(privateBase) || privateSelected;
  const [first, setFirst] = useState(() => initialLeg(privateBase?.kind === "private-stop" ? privateBase : undefined));
  const [second, setSecond] = useState(initialLeg);
  const [passenger, setPassenger] = useState(initialPassenger);
  const [errors, setErrors] = useState<PassengerFieldErrors>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [referredBy, setReferredBy] = useState(initialAgency);
  const attempt = useRef({ request: "", key: "" });

  async function submit(event: FormEvent<HTMLFormElement>, legs: PrivateAirportLeg[]) {
    event.preventDefault();
    if (pending) return;
    setError("");
    const drafts = [first, second];
    const [ida, vuelta] = legs.map((leg, i) => legPayload(leg, drafts[i], referredBy));
    if (!ida.flightNumber || (vuelta && !vuelta.flightNumber)) {
      setError(!ida.flightNumber ? "Elegí el vuelo de ida." : "Elegí el vuelo de vuelta.");
      return;
    }
    if (vuelta) {
      const outbound = legs[0].flight ?? ida.privateFlight!;
      const inbound = legs[1].flight ?? vuelta.privateFlight!;
      if (effectiveFlightTime(inbound) <= effectiveFlightTime(outbound)) {
        setError("El vuelo de vuelta tiene que ser posterior al de ida.");
        return;
      }
    }
    for (const [index, leg] of legs.entries()) {
      const stops = drafts[index].stops;
      const tramo = index === 0 ? "ida" : "vuelta";
      const missingPlace = stops.some(stop => !stop.destination.trim());
      const invalidCount = stops.some(stop => !Number.isInteger(stop.passengers) || stop.passengers < 1);
      if (missingPlace || invalidCount) {
        const field = leg.direction === "ARRIVAL" ? "Hacia" : "Desde";
        setError(missingPlace
          ? `Elegí el lugar de cada parada en «${field}» del tramo de ${tramo}.`
          : `Indicá cuántos pasajeros viajan en cada parada de la ${tramo}.`);
        const trigger = event.currentTarget.querySelector<HTMLButtonElement>(`[data-private-panel="paradas-${tramo}"]`);
        if (trigger?.getAttribute("aria-expanded") === "false") trigger.click();
        trigger?.scrollIntoView({ block: "center" });
        return;
      }
    }
    const issues = validateCheckoutPassenger(passenger, true, true);
    setErrors(issues);
    if (Object.keys(issues).length) { setError("Revisá los datos del titular."); return; }
    const count = privatePassengerCount(first.stops);
    if (vuelta && count !== privatePassengerCount(second.stops)) {
      setError("La cantidad de pasajeros debe coincidir en ambos tramos."); return;
    }
    if (ida.privateTransfer.totalCents === null || (vuelta && vuelta.privateTransfer.totalCents === null)) {
      setError("Ingresá el precio total de cada tramo con hasta dos decimales."); return;
    }

    const direction = legs[0].direction;
    const body = {
      routeSlug: slug, passengerCount: count, passenger: buildPassengerPayload(passenger), referredBy: referredBy.trim() || undefined,
      ...(vuelta ? { firstLeg: direction, arrival: direction === "ARRIVAL" ? ida : vuelta, departure: direction === "DEPARTURE" ? ida : vuelta } : { ...ida, direction })
    };
    setPending(true);
    try {
      const request = JSON.stringify(body);
      if (request !== attempt.current.request) attempt.current = { request, key: nuevaClaveDeIdempotencia() };
      const response = await fetch(`/api/v1/airport/reservations${vuelta ? "/round-trip" : ""}?source=admin`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, idempotencyKey: attempt.current.key })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "No se pudo crear la reserva.");
      const booked = vuelta ? data.roundTrip[direction === "ARRIVAL" ? "arrival" : "departure"] : data.reservation;
      router.push(`/admin/reservas/${booked.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear la reserva.");
      setPending(false);
    }
  }

  function renderForm(search: ReactNode, legs: PrivateAirportLeg[], flightError: string) {
    return <form onSubmit={event => submit(event, legs)} inert={pending} className="private-transfer-form" aria-label="Traslado privado de aeropuerto">
      <BookingRoutePanel privateRoute>
        <PrivateAirportChoiceContext.Provider value={<div className="airport-flight-tools">
          {choice}
          {legs.map((leg, i) => {
            const [draft, change] = i === 0 ? [first, setFirst] as const : [second, setSecond] as const;
            const key = manualKey(leg);
            return <ManualFlightButton coordinatePickup key={key} direction={leg.direction} leg={legs.length > 1 ? (i === 0 ? "Ida" : "Vuelta") : undefined}
              value={!leg.flight && draft.manualFor === key ? draft.manualFlight : null} onChange={flight => {
                leg.clearFlight();
                change(current => ({ ...current, manualFor: key, manualFlight: flight }));
                setError("");
              }} />;
          })}
        </div>}>{search}</PrivateAirportChoiceContext.Provider>
      </BookingRoutePanel>
      <div className="form-panel checkout-panel private-transfer-details">
        {flightError && <p className="error" role="alert">{flightError}</p>}
        {legs.map((leg, i) => {
          const [draft, change] = i === 0 ? [first, setFirst] as const : [second, setSecond] as const;
          return <section key={leg.direction} className="leg-card private-leg">
            <h3>{i === 0 ? "Ida" : "Vuelta"} · Nave y chofer</h3>
            <CrewDraft title={`Traslado privado · ${i === 0 ? "Ida" : "Vuelta"}`} naves={vehicles.filter(v => (v.seats ?? 0) > 0)}
              choferes={drivers} initial={draft.crew} onChange={crew => change(current => ({ ...current, crew }))} />
          </section>;
        })}
        <h3>Datos del titular</h3>
        <PassengerFields passenger={passenger} fieldErrors={errors} optionalIdentity optionalDocument
          onChange={(key, value) => setPassenger({ ...passenger, [key]: value })} />
        <ReferralAgencyField value={referredBy} disabled={pending} onChange={setReferredBy} />
        {legs.map((leg, i) => {
          const [draft, change] = i === 0 ? [first, setFirst] as const : [second, setSecond] as const;
          const tramo = i === 0 ? "de ida" : "de vuelta";
          const precioManual = Boolean(referredBy || draft.price.trim());
          return <ReservationPriceField key={leg.direction} label={`Precio total del tramo ${tramo}`}
            currency={fares[leg.direction]?.currency ?? "ARS"} overrideCurrency={precioManual ? draft.overrideCurrency : undefined}
            currencyLabel={legs.length > 1 ? `Moneda del tramo ${tramo}` : undefined}
            onCurrencyChange={precioManual ? overrideCurrency => change(current => ({ ...current, overrideCurrency })) : undefined}
            input={{ placeholder: referredBy ? "0" : "Tarifa automática", value: draft.price, disabled: pending,
              onChange: event => change({ ...draft, price: event.target.value }) }} />;
        })}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="button" disabled={pending}>{pending ? "Guardando…" : "Crear reserva privada"}</button>
      </div>
    </form>;
  }

  function firstStop(index: number) {
    return (index === 0 ? first : second).stops[0];
  }

  function placeLabel(index: number, direction: PrivateAirportLeg["direction"]) {
    const { stops } = index === 0 ? first : second;
    const place = stops[0].destination.trim();
    if (!place) {
      const prompt = direction === "ARRIVAL" ? "Buscar destino" : "Buscar origen";
      return privateBase ? `${prompt} · ${privateBase.name}` : prompt;
    }
    return stops.length > 1 ? `${place} +${stops.length - 1}` : place;
  }

  function renderPlaces(index: number, direction: PrivateAirportLeg["direction"]) {
    const [draft, setDraft] = index === 0 ? [first, setFirst] as const : [second, setSecond] as const;
    function updateStops(stops: PrivateStop[]) {
      setDraft(current => ({ ...current, stops }));
      setError("");
    }
    return <PrivatePlacesEditor stops={draft.stops} onChange={updateStops} direction={direction} disabled={pending}
      base={privateBase?.name === otherAirportBase ? undefined : privateBase} />;
  }

  const choice = (
    <label className="checkbox-row trip-search-private">
      <input type="checkbox" checked={privateSelected} disabled={pending || route?.pending}
        onChange={e => {
          const checked = e.target.checked;
          setPrivateSelected(checked);
          setError("");
          if (!checked && privateBase) route?.restoreSharedAirportRoute();
        }} />
      {privateBase ? "Traslado privado · este recorrido lleva una nave exclusiva" : "Privada · nave exclusiva para el grupo"}
    </label>
  );
  return <PrivateAirportContext.Provider value={privada ? { firstStop, placeLabel, renderPlaces, renderForm } : null}>
    <PrivateAirportChoiceContext.Provider value={choice}>{children}</PrivateAirportChoiceContext.Provider>
  </PrivateAirportContext.Provider>;
}
