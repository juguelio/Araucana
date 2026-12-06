"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { ReferralAgencyField } from "@/components/referral-agency-field";
import { useRouter } from "next/navigation";
import { PassengerFields, buildPassengerPayload, initialPassenger, validateCheckoutPassenger, type PassengerFieldErrors } from "@/app/reservar/[slug]/passenger-fields";
import { PrivateAirportChoiceContext, PrivateAirportContext, type PrivateAirportLeg } from "@/app/reservar/[slug]/private-airport-context";
import { reservationPriceOverride } from "@/lib/booking/admin-price";
import { nuevaClaveDeIdempotencia } from "@/lib/booking/idempotency";
import { privatePassengerCount, type PrivateStop } from "@/lib/airport/private-transfer";
import { effectiveFlightTime } from "@/lib/airport/round-trip-summary";
import type { AirportSelectedPlace } from "@/components/airport-place-search";
import { useCreatorAirportPlace } from "@/app/reservar/[slug]/use-creator-airport-place";
import { PrivatePlacesEditor } from "./private-places-editor";
import { CrewDraft, type CrewPair } from "@/components/asignar-flota/crew-draft";
import type { ChoferOpcion, NaveOpcion } from "@/components/asignar-flota/selector-nave-chofer";
import "./private-transfer.css";
import type { AirportFares } from "@/lib/airport/fares";

function initialLeg(place?: AirportSelectedPlace) {
  return {
    manualFor: "", number: "", time: "", price: "", crew: [] as CrewPair[],
    initialPointConfirmed: place?.point && (place.approximate || place.precision !== "exact") ? false : null,
    stops: [{ destination: place?.label.slice(0, 200) ?? "", point: place?.point ?? undefined, passengers: 1 }] as PrivateStop[]
  };
}
type Draft = ReturnType<typeof initialLeg>;

function manualKey(leg: PrivateAirportLeg) {
  return `${leg.direction}/${leg.date}`;
}

function legPayload(leg: PrivateAirportLeg, draft: Draft, agency: string) {
  const manual = !leg.flight && draft.manualFor === manualKey(leg);
  return {
    flightNumber: leg.flight?.number ?? (manual ? draft.number.trim() : ""),
    serviceDate: leg.date,
    privateFlight: manual ? { number: draft.number.trim(), scheduledAt: `${leg.date}T${draft.time}:00-03:00` } : undefined,
    privateTransfer: {
      flightId: leg.flight?.id, stops: draft.stops, crew: draft.crew.length ? draft.crew : undefined,
      totalCents: reservationPriceOverride(draft.price, agency)
    }
  };
}

export function AirportTransferChoice({ children, fares, vehicles, drivers, slug, initialPlace, initialAgency = "" }: {
  initialPlace?: AirportSelectedPlace;
  initialAgency?: string;
  children: ReactNode; fares: AirportFares; vehicles: NaveOpcion[]; drivers: ChoferOpcion[]; slug: string
}) {
  const router = useRouter();
  const [privada, setPrivada] = useState(false);
  const [first, setFirst] = useState(() => initialLeg(initialPlace));
  const [firstStopRevision, setFirstStopRevision] = useState(0);
  const [second, setSecond] = useState(() => initialLeg());
  const [passenger, setPassenger] = useState(initialPassenger);
  const [errors, setErrors] = useState<PassengerFieldErrors>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [referredBy, setReferredBy] = useState(initialAgency);
  const attempt = useRef({ request: "", key: "" });

  useCreatorAirportPlace(initialPlace, place => {
    const replacement = initialLeg(place);
    setFirst(current => ({
      ...current,
      stops: [{ ...replacement.stops[0], passengers: current.stops[0].passengers }, ...current.stops.slice(1)],
      initialPointConfirmed: replacement.initialPointConfirmed
    }));
    setFirstStopRevision(revision => revision + 1);
    setError("");
  });

  async function submit(event: FormEvent<HTMLFormElement>, legs: PrivateAirportLeg[]) {
    event.preventDefault();
    if (pending) return;
    setError("");
    if (first.initialPointConfirmed === false) {
      setError("Confirmá la entrada del alojamiento o ajustá el punto en las paradas del grupo.");
      return;
    }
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
    if (count > 24 || (vuelta && count !== privatePassengerCount(second.stops))) {
      setError("El grupo admite hasta 24 pasajeros y debe tener la misma cantidad en ambos tramos."); return;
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
    return <form onSubmit={event => submit(event, legs)} className="form-panel checkout-panel">
      <div inert={pending} className="private-transfer-fields">
        <h2 className="route-title">Traslado privado de aeropuerto</h2>
        {search}
        {flightError && <p className="error" role="alert">{flightError}</p>}
        {legs.map((leg, i) => {
          const [draft, change] = i === 0 ? [first, setFirst] as const : [second, setSecond] as const;
          const manual = !leg.flight && draft.manualFor === manualKey(leg);
          return <section key={leg.direction} className="leg-card private-leg">
            <h3>{i === 0 ? "Ida" : "Vuelta"} · Vuelo y nave</h3>
            {draft.initialPointConfirmed !== null && <label>
              <input type="checkbox" checked={draft.initialPointConfirmed} onChange={event => {
                const confirmed = event.currentTarget.checked;
                change(current => ({ ...current, initialPointConfirmed: confirmed }));
                setError("");
              }} /> Confirmo la entrada de {draft.stops[0].destination}
            </label>}
            <button type="button" className="ghost-button" aria-expanded={manual} onClick={() => {
              leg.clearFlight();
              change({ ...draft, manualFor: manual ? "" : manualKey(leg), number: "", time: "" });
            }}>{manual ? "Volver a elegir de la lista" : "Cargar vuelo fuera de la lista"}</button>
            {manual && <>
              <label>Número de vuelo o matrícula<input required minLength={3} maxLength={24} value={draft.number}
                onChange={e => change({ ...draft, number: e.target.value })} /></label>
              <label>Hora del vuelo<input type="time" required value={draft.time} onChange={e => change({ ...draft, time: e.target.value })} /></label>
            </>}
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
          return <label key={leg.direction}>Precio total del tramo {i === 0 ? "de ida" : "de vuelta"} ({fares[leg.direction]?.currency})
            <input placeholder={referredBy ? "0" : "Tarifa automática"} inputMode="decimal" value={draft.price} onChange={event => change({ ...draft, price: event.target.value })} />
          </label>;
        })}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="button" disabled={pending}>{pending ? "Guardando…" : "Crear reserva privada"}</button>
      </div>
    </form>;
  }

  function placeLabel(index: number, direction: PrivateAirportLeg["direction"]) {
    const { stops } = index === 0 ? first : second;
    const place = stops[0].destination.trim();
    if (!place) return direction === "ARRIVAL" ? "Buscar destino" : "Buscar origen";
    return stops.length > 1 ? `${place} +${stops.length - 1}` : place;
  }

  function renderPlaces(index: number, direction: PrivateAirportLeg["direction"]) {
    const [draft, setDraft] = index === 0 ? [first, setFirst] as const : [second, setSecond] as const;
    function updateStops(stops: PrivateStop[]) {
      setDraft(current => ({
        ...current, stops,
        initialPointConfirmed: stops[0]?.point === current.stops[0]?.point && stops[0]?.destination === current.stops[0]?.destination
          ? current.initialPointConfirmed : null
      }));
      setError("");
    }
    return <PrivatePlacesEditor firstStopRevision={index === 0 ? firstStopRevision : undefined} stops={draft.stops} onChange={updateStops} direction={direction} disabled={pending} />;
  }

  const choice = (
    <label className="checkbox-row trip-search-private">
      <input type="checkbox" checked={privada} disabled={pending}
        onChange={e => { setPrivada(e.target.checked); setError(""); }} />
      Privada · nave exclusiva para el grupo
    </label>
  );
  return <PrivateAirportContext.Provider value={privada ? { placeLabel, renderPlaces, renderForm } : null}>
    <PrivateAirportChoiceContext.Provider value={choice}>{children}</PrivateAirportChoiceContext.Provider>
  </PrivateAirportContext.Provider>;
}
