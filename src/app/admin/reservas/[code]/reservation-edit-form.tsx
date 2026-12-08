"use client";

import { FichaLayout, SeccionFicha, type ContenidoFicha } from "./ficha-layout";
import { FormaDePagoCampo } from "@/components/forma-de-pago-campo";
import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { ReferralAgencyField } from "@/components/referral-agency-field";

import { editedAirportCharges, type AirportQuoteOptions } from "@/lib/airport/leg-quote";
import { SegmentStopFields } from "@/components/segment-stop-fields";
import { segmentPrice } from "@/lib/booking/segment-fares";

import { useActionState, useEffect, useRef, useState } from "react";
import { MAX_SPORTS_LUGGAGE } from "@/lib/airport/extras";
import { isInsideAirportPickupZone, type AirportCoverage, type PickupPoint } from "@/lib/airport/pickup-zone";
import { parseReservationPrice, reservationPriceCents, reservationPriceError } from "@/lib/booking/admin-price";
import { errorDeMenores, totalAlEditar, type ReservationPriceBasis } from "@/lib/booking/reservation-edit";
import type { PassengerDto, PublicRouteDto } from "@/lib/booking/types";
import { AdminFormAlert, FieldError } from "../../form-ui";
import { initialAdminFormState, type AdminFormState } from "../../form-state";
import { PassengerFields, type PassengerDraft } from "./passenger-form";
import { canSavePickup, pickupBlockReason, pickupFormFields, PICKUP_BLOCK_MESSAGES } from "./pickup-address";
import { PickupAddressFields, type PickupAddressDraft } from "./pickup-address-form";
import { ServiceMoveFields, type ServiceMoveDraft } from "./service-move-fields";
import type { ServiceMove } from "./editar/service-options";

type ReservationEditFormProps = {
  ficha: ContenidoFicha;
  cobros?: string;
  action: (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;
  code: string;
  passenger: PassengerDto;
  financial?: { operation: "price" | "correctPayment"; currency: string; total: string; method: string; reference: string };
  /** Quién derivó la venta (#109); vacío cuando la reserva se vendió directo. */
  referredBy: string;
  /**
   * Cantidad de pasajeros y adicionales editables (#267). `undefined` en una reserva cancelada:
   * ya liberó su lugar y la orden de servicio no se imprime.
   */
  counts?: {
    /** Base del total: tarifa, tarifas de menores y adicionales guardados. */
    price: ReservationPriceBasis;
    totalCents: number;
    currency: string;
    /** Es un traslado al aeropuerto: se edita el equipaje deportivo. */
    airport: boolean;
    /** Tarifa sin cargo por discapacidad: es de un solo pasajero adulto, sin menores. */
    disability: boolean;
    /** Tarifa entera de la ruta (la de bajar en el destino final). */
    route: PublicRouteDto;
    boardingStop: string;
    dropoffStop: string;
    /** Recargo por zona vigente hoy, para mostrar cuánto se suma si el punto entra en la zona. */
    extras: AirportQuoteOptions["extras"];
    /** El pago ya está cobrado: la diferencia del total se muestra y se confirma antes de guardar. */
    paymentApproved: boolean;
    /** Hay un comprobante por revisar: la plata no se mueve hasta resolverlo. */
    paymentReceiptPending: boolean;
  };
  /** Pasar a otra salida, vuelo o fecha. `undefined` en una reserva cancelada (primero se restituye). */
  service?: ServiceMove;
  airport: boolean;
  transfer?: { address: string; point: PickupPoint | null; notes: string; name: string; airport: boolean; direction?: string; coverage: AirportCoverage };
};

export function ReservationEditForm({ ficha, cobros, action, code, passenger, airport, transfer, financial, referredBy: initialReferredBy, counts, service }: ReservationEditFormProps) {
  const fichaRef = useRef<HTMLDivElement>(null);
  const [move, setMove] = useState<ServiceMoveDraft>(null);
  const [serviceIncomplete, setServiceIncomplete] = useState(false);
  const [draft, setDraft] = useState<PassengerDraft>({ ...passenger, nationality: passenger.nationality ?? "" });
  const [pickup, setPickup] = useState<PickupAddressDraft>({
    address: transfer?.address ?? "", point: transfer?.point ?? null, confirmed: false
  });
  const [notes, setNotes] = useState(transfer?.notes ?? "");
  const [total, setTotal] = useState(financial?.total ?? "");
  const [method, setMethod] = useState(financial?.method ?? "");
  const [reference, setReference] = useState(financial?.reference ?? "");
  const [referredBy, setReferredBy] = useState(initialReferredBy);
  const [passengerCount, setPassengerCount] = useState(counts ? String(counts.price.passengerCount) : "");
  const [sportsLuggage, setSportsLuggage] = useState(counts ? String(counts.price.sportsLuggageCount) : "");
  const [halfFare, setHalfFare] = useState(counts ? String(counts.price.halfFareCount) : "");
  const [freeFare, setFreeFare] = useState(counts ? String(counts.price.freeFareCount) : "");
  const [boarding, setBoarding] = useState(counts?.boardingStop ?? "");
  const [dropoff, setDropoff] = useState(counts?.dropoffStop ?? "");
  const [pickupName, setPickupName] = useState(transfer?.name ?? "");
  const [acknowledged, setAcknowledged] = useState(false);
  const [correctedFields, setCorrectedFields] = useState<Record<string, true>>({});

  function clearFieldErrors(...fields: string[]) {
    if (!fields.some((field) => state.fieldErrors[field] && !correctedFields[field])) return;
    setCorrectedFields((current) => ({ ...current, ...Object.fromEntries(fields.map((field) => [field, true])) }));
  }
  const priceChanged = Boolean(financial && total.trim() !== financial.total);
  const methodChanged = financial?.operation === "correctPayment" && method.trim() !== financial.method;
  const referenceChanged = financial?.operation === "correctPayment" && reference.trim() !== financial.reference;
  const changedPassenger = (Object.keys(draft) as (keyof PassengerDraft)[])
    .filter((field) => draft[field].trim() !== (passenger[field] ?? "").trim());
  const addressChanged = pickup.address.trim() !== (transfer?.address ?? "").trim()
    || pickup.point?.[0] !== transfer?.point?.[0] || pickup.point?.[1] !== transfer?.point?.[1];
  const notesChanged = notes.trim() !== (transfer?.notes ?? "").trim();
  const pickupNameChanged = pickupName.trim() !== (transfer?.name ?? "").trim();
  const referredByChanged = referredBy.trim() !== initialReferredBy.trim();
  const outside = Boolean(transfer?.coverage.enabled && pickup.point && !isInsideAirportPickupZone(pickup.point, transfer.coverage));
  const money = (cents: number) => new Intl.NumberFormat("es-AR", {
    style: "currency", currency: counts?.currency ?? "ARS", maximumFractionDigits: 2
  }).format(cents / 100);

  // La cantidad y el equipaje se validan acá para no mandar un número imposible; el cupo lo decide
  // el servidor, que es el único que ve las otras reservas del servicio.
  const parsedCount = Number(passengerCount);
  const countInRange = Number.isInteger(parsedCount) && parsedCount >= 1 && parsedCount <= MAX_STORED_PASSENGERS;
  const parsedHalf = Number(halfFare);
  const parsedFree = Number(freeFare);
  const validMinorCount = (value: number) => Number.isInteger(value) && value >= 0 && value <= MAX_STORED_PASSENGERS;
  const minorsInRange = validMinorCount(parsedHalf) && validMinorCount(parsedFree);
  const parsedLuggage = Number(sportsLuggage);
  const luggageValid = Number.isInteger(parsedLuggage) && parsedLuggage >= 0 && parsedLuggage <= MAX_SPORTS_LUGGAGE;
  const countTouched = Boolean(counts && parsedCount !== counts.price.passengerCount);
  const minorsTouched = Boolean(counts && (parsedHalf !== counts.price.halfFareCount || parsedFree !== counts.price.freeFareCount));
  const luggageTouched = Boolean(counts?.airport && parsedLuggage !== counts.price.sportsLuggageCount);
  // Otra salida de otra ruta: las paradas de esta ruta ya no aplican y la bajada vuelve al destino final.
  const otraRuta = move?.mode === "SEATED" && service?.mode === "SEATED" && move.routeId !== service.currentRouteId;
  const dropoffFinal = otraRuta ? "" : dropoff;
  const boardingChanged = Boolean(counts && !otraRuta && boarding !== counts.boardingStop);
  const dropoffChanged = Boolean(counts && !otraRuta && dropoff !== counts.dropoffStop);
  // Pasajeros y menores se validan juntos: los menores van dentro del total y siempre queda un adulto.
  const minorsError = counts && countInRange && minorsInRange && (countTouched || minorsTouched)
    ? errorDeMenores({ passengerCount: parsedCount, halfFareCount: parsedHalf, freeFareCount: parsedFree })
      ?? (counts.disability && (parsedCount > 1 || parsedHalf > 0 || parsedFree > 0) ? "La tarifa sin cargo por discapacidad es para un solo pasajero." : null)
    : null;
  const countValid = countInRange && minorsInRange && !minorsError;
  const countChanged = countTouched && countValid;
  const minorsChanged = minorsTouched && countValid;
  const luggageChanged = luggageTouched && luggageValid;
  // Una reserva vieja con datos fuera de regla no bloquea corregir otras cosas: sólo se exige un
  // valor válido cuando el operador toca el campo.
  const countsValid = !counts || ((!countTouched && !minorsTouched) || countValid) && (!luggageTouched || luggageValid);
  // Con un comprobante por revisar, el servidor no mueve la plata: ni se ofrece tocar lo que cambia el total.
  const countsLocked = Boolean(counts?.paymentReceiptPending);
  // Recargo por zona: el servidor lo cobra o lo descuenta si el punto cambia de zona, igual que el alta.
  const zoneNow = counts?.price.zoneExtraCents ?? 0;
  const editsFare = addressChanged || pickupNameChanged || countChanged || minorsChanged || luggageChanged || Boolean(move);
  const charges = counts?.airport && transfer && editsFare ? editedAirportCharges(counts.price, {
    currency: counts.currency, name: pickupNameChanged || !addressChanged || pickup.point ? pickupName : null,
    label: pickup.address, point: pickup.point
  }, { address: addressChanged, name: pickupNameChanged }, transfer.coverage, counts.extras) : counts?.price;
  const zoneNext = charges?.zoneExtraCents ?? 0;
  const zoneChanged = zoneNext !== zoneNow;
  const stopPrice = counts && segmentPrice(counts.route, boarding, dropoffFinal);
  // Tarifa por persona después del cambio de servicio: la de la ruta nueva o la del otro sentido.
  const movedPrice = move?.mode === "SEATED" && otraRuta ? move.priceCents
    : move?.mode === "AIRPORT" && service?.mode === "AIRPORT" && move.direction !== service.currentDirection
      ? service.prices[move.direction] ?? undefined
      : undefined;
  // Mismo cálculo que el servidor: si el total guardado fue corregido a mano, no se recalcula.
  const proposal = counts ? totalAlEditar({
    basis: counts.price,
    totalCents: counts.totalCents,
    passengerCount: countValid ? parsedCount : counts.price.passengerCount,
    halfFareCount: countValid ? parsedHalf : counts.price.halfFareCount,
    freeFareCount: countValid ? parsedFree : counts.price.freeFareCount,
    sportsLuggageCount: counts.airport && luggageValid ? parsedLuggage : counts.price.sportsLuggageCount,
    paihuenUnitCents: charges?.paihuenUnitCents,
    paihuenFareCents: charges?.paihuenFareCents,
    sportsLuggageUnitCents: charges?.sportsLuggageUnitCents,
    zoneExtraCents: zoneNext,
    priceCents: movedPrice ?? stopPrice
  }) : null;
  const totalChanged = Boolean(proposal?.seRecalcula && proposal.totalCents !== counts?.totalCents);
  const moved = move !== null;
  const movesTotal = countChanged || minorsChanged || luggageChanged || boardingChanged || dropoffChanged || zoneChanged || charges?.paihuenFareCents !== counts?.price.paihuenFareCents || moved;
  // Un precio escrito a mano manda sobre la cuenta automática: ahí no hay diferencia que confirmar.
  const needsAcknowledgement = Boolean(counts?.paymentApproved && totalChanged && !priceChanged);
  const hasChanges = changedPassenger.length > 0 || addressChanged || notesChanged || pickupNameChanged || referredByChanged
    || countChanged || minorsChanged || luggageChanged || boardingChanged || dropoffChanged || moved || priceChanged || methodChanged || referenceChanged;
  const savePickup = canSavePickup(addressChanged, pickup, { airport, outside });
  const priceInputError = priceChanged && !reservationPriceCents.safeParse(parseReservationPrice(total)).success
    ? reservationPriceError : undefined;
  const canSave = hasChanges && countsValid && !serviceIncomplete && !priceInputError && (!needsAcknowledgement || acknowledged) && savePickup;
  /**
   * Por qué el guardado no está disponible, dicho al pie del formulario (#343). Los avisos de campo
   * viven donde está el campo —el del mapa, arriba del domicilio—, así que un bloqueo por el tilde de
   * confirmación se leía como «el botón no anda» y «no veo el rojo».
   */
  const pickupBlock = pickupBlockReason(addressChanged, pickup, { airport: Boolean(transfer?.airport), outside });
  const saveBlockedReason = canSave ? null
    : !hasChanges ? null
    : !countsValid ? "Revisá la cantidad de pasajeros, menores o equipaje."
    : serviceIncomplete ? "Completá los datos del cambio de servicio."
    : priceInputError ? priceInputError
    : pickupBlock !== "ok" ? PICKUP_BLOCK_MESSAGES[pickupBlock]
    : needsAcknowledgement && !acknowledged ? "Confirmá la diferencia del total antes de guardar."
    : null;

  const [state, formAction, pending] = useActionState(async (previous: AdminFormState, _formData: FormData) => {
    if (!canSave) return previous;
    setCorrectedFields({});
    const changes = new FormData();
    changes.set("code", code);
    if (cobros) changes.set("cobros", cobros);
    for (const field of changedPassenger) changes.set(field, draft[field]);
    if (notesChanged) changes.set("notes", notes);
    if (pickupNameChanged) changes.set("pickupName", pickupName.trim());
    // Se manda siempre que cambió, incluso vacío: así el panel puede borrar el origen cargado.
    if (referredByChanged) changes.set("referredBy", referredBy.trim());
    if (countChanged) changes.set("passengerCount", String(parsedCount));
    if (luggageChanged) changes.set("sportsLuggageCount", String(parsedLuggage));
    if (minorsChanged) {
      changes.set("halfFareCount", String(parsedHalf));
      changes.set("freeFareCount", String(parsedFree));
    }
    // Vacío = baja en el destino final: viaja igual para poder volver atrás una parada intermedia.
    if (boardingChanged) changes.set("boardingStop", boarding);
    if (dropoffChanged) changes.set("dropoffStop", dropoff);
    if (move?.mode === "SEATED") changes.set("moveScheduleId", move.scheduleId);
    if (move?.mode === "AIRPORT") {
      changes.set("moveFlightId", move.flightId);
      if (move.allowStarted) changes.set("moveAllowStarted", "on");
      else changes.delete("moveAllowStarted");
    }
    if (move?.mode === "CHAPELCO") {
      changes.set("moveServiceDate", move.serviceDate);
      changes.set("moveAscentSlot", move.ascentSlot);
    }
    if (needsAcknowledgement && acknowledged) changes.set("acknowledgeTotalChange", "on");
    // `pickupFormFields` decide si viajan coordenadas: sin punto va sólo el texto (#268).
    if (addressChanged) {
      for (const [field, value] of Object.entries(pickupFormFields(pickup))) changes.set(field, value);
    }
    if (financial && (priceChanged || methodChanged || referenceChanged)) {
      changes.set("financialOperation", financial.operation);
      if (priceChanged) changes.set("customPrice", total);
      if (methodChanged) changes.set("method", method);
      if (referenceChanged) changes.set("reference", reference);
    }
    return action(previous, changes);
  }, initialAdminFormState);

  useEffect(() => {
    if (Object.keys(state.fieldErrors).length) {
      fichaRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')?.focus();
    }
  }, [state]);

  const errors = Object.fromEntries(Object.entries(state.fieldErrors).filter(([field]) => !correctedFields[field]));
  const countError = countTouched && !countInRange
    ? `Ingresá una cantidad entera entre 1 y ${MAX_STORED_PASSENGERS} pasajeros.` : counts?.disability && minorsError ? minorsError : errors.passengerCount;
  const minorRangeError = "Ingresá una cantidad válida de menores.";
  const halfError = minorsTouched && !validMinorCount(parsedHalf) ? minorRangeError : errors.halfFareCount;
  const freeError = minorsTouched && !validMinorCount(parsedFree) ? minorRangeError : errors.freeFareCount;
  const luggageError = luggageTouched && !luggageValid
    ? `Ingresá una cantidad entera entre 0 y ${MAX_SPORTS_LUGGAGE} bultos.` : errors.sportsLuggageCount;
  const combinedMinorsError = minorsError ?? errors.minors;
  const priceError = priceInputError ?? errors.customPrice;
  const totalError = needsAcknowledgement && !acknowledged
    ? "Confirmá la diferencia del total antes de guardar." : errors.totalChange;

  return <div ref={fichaRef}>
    <FichaLayout estado={ficha.estado} acciones={ficha.acciones}
      principal={<button form="editar-reserva" type="submit" className="button" disabled={pending || !canSave}
        aria-describedby={saveBlockedReason ? "reservation-save-blocked" : undefined}>{pending ? "Guardando…" : "Guardar cambios"}</button>}
      pago={<>
        {ficha.resumenPago}
        {financial && <div className="admin-form-grid ficha-finanzas">
          <label className="span-2">
            Precio total ({financial.currency})
            <input form="editar-reserva" name="customPrice" inputMode="decimal" value={total} disabled={pending}
              aria-invalid={Boolean(priceError)}
              aria-describedby={priceError ? "reservation-price-error" : undefined}
              onChange={(event) => { setTotal(event.target.value); clearFieldErrors("customPrice"); }} />
            <FieldError id="reservation-price-error" message={priceError} />
          </label>
          {financial.operation === "correctPayment" ? (
            <>
              <FormaDePagoCampo tarjetas form="editar-reserva" value={method} onValueChange={(value) => { setMethod(value); clearFieldErrors("method"); }} disabled={pending}
                errorId={errors.method ? "reservation-method-error" : undefined} />
              <FieldError id="reservation-method-error" message={errors.method} />
              <label>Referencia (opcional)
                <input form="editar-reserva" name="reference" maxLength={120} value={reference} disabled={pending}
                  aria-invalid={Boolean(errors.reference)} aria-describedby={errors.reference ? "reservation-reference-error" : undefined}
                  onChange={(event) => { setReference(event.target.value); clearFieldErrors("reference"); }} />
                <FieldError id="reservation-reference-error" message={errors.reference} />
              </label>
            </>
          ) : null}
        </div>}
        {(priceChanged || totalChanged) && <p className="ficha-aviso" role="status">
          {totalChanged && !priceChanged && proposal ? `Total al guardar: ${money(proposal.totalCents)}. ` : ""}
          Guardá el precio antes de operar sobre el pago.
        </p>}
        <fieldset className="ficha-operaciones-campo" aria-label="Acciones del pago" disabled={priceChanged || totalChanged || pending}>
          {ficha.operacionesPago}
        </fieldset>
      </>}>
      <form id="editar-reserva" className="reservation-edit-form" action={formAction} noValidate
        onChange={(event) => {
          const target = event.target;
          if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) {
            clearFieldErrors(target.name);
            if (["passengerCount", "halfFareCount", "freeFareCount"].includes(target.name)) {
              clearFieldErrors("passengerCount", "halfFareCount", "freeFareCount", "minors", "totalChange");
            }
          }
        }}>
        <SeccionFicha id="viaje" titulo="Viaje y traslado">
          {ficha.viaje}
          <div className="admin-form-grid">
            {service ? (
              <>
                <h3 className="reservation-edit-wide">
                  {service.mode === "SEATED" ? "Cambiar salida" : service.mode === "AIRPORT" ? "Cambiar vuelo" : "Cambiar fecha y franja"}
                </h3>
                <ServiceMoveFields service={service} disabled={pending} error={errors.move} dateError={errors.serviceDate} slotError={errors.ascentSlot}
                  onChange={(draft, incomplete = false) => {
                    setMove(draft);
                    setServiceIncomplete(incomplete);
                    setAcknowledged(false);
                    clearFieldErrors("move", "serviceDate", "ascentSlot", "totalChange");
                  }} />
              </>
            ) : null}
            {counts && counts.route.bookingMode === "SEATED" && !otraRuta && (
              <>
                <SegmentStopFields route={counts.route} boarding={boarding} dropoff={dropoff} disabled={pending || countsLocked}
                  dropoffErrorId={errors.dropoffStop ? "reservation-dropoff-error" : undefined}
                  onChange={(start, end) => { setBoarding(start); setDropoff(end); setAcknowledged(false); }} />
                <FieldError id="reservation-dropoff-error" message={errors.dropoffStop} />
              </>
            )}
            {transfer ? (
              <>
                <h3 className="reservation-edit-wide">{transfer.direction === "ARRIVAL" ? "Dirección de destino" : "Dirección de búsqueda"}</h3>
                <label className="reservation-edit-wide">
                  Nombre del lugar (hotel, cabaña…)
                  <input name="pickupName" maxLength={120} value={pickupName} disabled={pending}
                    placeholder="Opcional: sale en la orden del chofer junto al domicilio"
                    aria-invalid={Boolean(errors.pickupName)} aria-describedby={errors.pickupName ? "reservation-pickup-name-error" : undefined}
                    onChange={(event) => setPickupName(event.target.value)} />
                  <FieldError id="reservation-pickup-name-error" message={errors.pickupName} />
                </label>
                <PickupAddressFields pickup={pickup} coverage={transfer.coverage} airport={transfer.airport}
                  changed={addressChanged} outside={outside} disabled={pending} addressError={errors.address} pointError={errors.pickupPoint}
                  onChange={(next) => { setPickup(next); clearFieldErrors("address", "pickupPoint", "totalChange"); }}
                  onLodgingName={(name) => { setPickupName(name); clearFieldErrors("pickupName"); }} />
                <label className="reservation-edit-wide">
                  Notas del traslado
                  <textarea name="notes" maxLength={300} value={notes} disabled={pending}
                    aria-invalid={Boolean(errors.notes)} aria-describedby={errors.notes ? "reservation-notes-error" : undefined}
                    onChange={(event) => setNotes(event.target.value)} />
                  <FieldError id="reservation-notes-error" message={errors.notes} />
                </label>
              </>
            ) : null}
          </div>
        </SeccionFicha>
        <SeccionFicha id="contacto" titulo="Pasajero y contacto" accion={ficha.whatsapp}>
          <div className="admin-form-grid">
            <PassengerFields passenger={draft} errors={errors} disabled={pending} optionalDocument={airport}
              onChange={(field, value) => setDraft((current) => ({ ...current, [field]: value }))} />
          </div>
        </SeccionFicha>
        <SeccionFicha id="pasajeros" titulo="Pasajeros y equipaje">
          {counts ? <div className="admin-form-grid">
            <label>
              Lugares que ocupa la reserva
              <input name="passengerCount" type="number" inputMode="numeric" min={1} max={MAX_STORED_PASSENGERS} step={1}
                value={passengerCount} disabled={pending || countsLocked}
                aria-invalid={Boolean(countError)}
                aria-describedby={countError ? "reservation-count-error" : undefined}
                onChange={(event) => { setPassengerCount(event.target.value); setAcknowledged(false); }} />
              <small>
                {countsLocked
                  ? "Hay un comprobante por revisar: resolvé el pago para cambiar pasajeros, menores, bajada o equipaje."
                  : `Es la cantidad que sale en la orden de servicio y la que ocupa lugares en el ${counts.airport ? "vuelo" : "servicio"}. No puede superar los lugares libres.`}
              </small>
              <FieldError id="reservation-count-error" message={countError} />
            </label>
            {counts.disability ? (
              <p className="muted">Tarifa sin cargo por discapacidad: es para un solo pasajero, sin menores.</p>
            ) : (
              <>
                <label>
                  Media tarifa (4 a 8 años)
                  <input name="halfFareCount" type="number" inputMode="numeric" min={0} max={MAX_STORED_PASSENGERS} step={1}
                    value={halfFare} disabled={pending || countsLocked}
                    aria-invalid={Boolean(halfError || combinedMinorsError)}
                    aria-describedby={[halfError && "reservation-half-error", combinedMinorsError && "reservation-minors-error"].filter(Boolean).join(" ") || undefined}
                    onChange={(event) => { setHalfFare(event.target.value); setAcknowledged(false); }} />
                  <FieldError id="reservation-half-error" message={halfError} />
                </label>
                <label>
                  Sin cargo (menores de 4)
                  <input name="freeFareCount" type="number" inputMode="numeric" min={0} max={MAX_STORED_PASSENGERS} step={1}
                    value={freeFare} disabled={pending || countsLocked}
                    aria-invalid={Boolean(freeError || combinedMinorsError)}
                    aria-describedby={[freeError && "reservation-free-error", combinedMinorsError && "reservation-minors-error"].filter(Boolean).join(" ") || undefined}
                    onChange={(event) => { setFreeFare(event.target.value); setAcknowledged(false); }} />
                  <FieldError id="reservation-free-error" message={freeError} />
                </label>
                <p className="reservation-edit-wide muted">
                  Los menores van dentro de los lugares de la reserva y tiene que quedar al menos un pasajero de tarifa entera.
                </p>
                <FieldError id="reservation-minors-error" message={combinedMinorsError} />
              </>
            )}
            {counts.airport ? (
              <label>
                Equipaje deportivo (bultos)
                <input name="sportsLuggageCount" type="number" inputMode="numeric" min={0} max={MAX_SPORTS_LUGGAGE} step={1}
                  value={sportsLuggage} disabled={pending || countsLocked}
                  aria-invalid={Boolean(luggageError)}
                  aria-describedby={luggageError ? "reservation-luggage-error" : undefined}
                  onChange={(event) => { setSportsLuggage(event.target.value); setAcknowledged(false); }} />
                <small>
                  {charges?.sportsLuggageUnitCents
                    ? `${money(charges.sportsLuggageUnitCents)} por bulto: el total se recalcula con ese precio.`
                    : "Equipaje deportivo incluido."}
                </small>
                <FieldError id="reservation-luggage-error" message={luggageError} />
              </label>
            ) : null}
            {counts.airport && zoneChanged ? (
              <p className="reservation-edit-wide form-alert" role="status">
                {zoneNext > 0
                  ? `El punto nuevo está en la zona con recargo: se suman ${money(zoneNext)}.`
                  : `El punto nuevo ya no está en la zona con recargo: se descuentan ${money(zoneNow)}.`}
              </p>
            ) : counts.airport && zoneNow > 0 ? (
              <p className="reservation-edit-wide muted">Recargo por zona incluido en el total: {money(zoneNow)}. Si movés el punto fuera de esa zona, se descuenta.</p>
            ) : null}
          </div> : ficha.ocupacion}
          {ficha.adicionales}
          {proposal && !priceChanged && movesTotal ? (
            <div className="reservation-edit-wide">
              {proposal.seRecalcula ? (
                <p className={needsAcknowledgement ? "form-alert error" : "muted"} role="status">
                  {needsAcknowledgement ? "El pago ya está aprobado. " : ""}
                  El total pasa de {money(counts!.totalCents)} a <strong>{money(proposal.totalCents)}</strong>
                  {proposal.deltaCents !== 0 ? ` (diferencia ${proposal.deltaCents > 0 ? "+" : "−"}${money(Math.abs(proposal.deltaCents))})` : ""}.
                  {needsAcknowledgement ? " Se actualiza también el monto del pago." : ""}
                </p>
              ) : (
                <p className="muted">
                  El precio de esta reserva no sale del cálculo automático (está corregido a mano o tiene una tarifa
                  especial): cambiar pasajeros, menores, bajada o adicionales no lo modifica.
                </p>
              )}
              {needsAcknowledgement ? (
                <label className="checkbox-row">
                  <input type="checkbox" name="totalChange" checked={acknowledged} disabled={pending}
                    aria-invalid={Boolean(totalError)} aria-describedby={totalError ? "reservation-total-change-error" : undefined}
                    onChange={(event) => setAcknowledged(event.target.checked)} />
                  Confirmo la diferencia del total y la actualización del pago
                </label>
              ) : null}
              <FieldError id="reservation-total-change-error" message={totalError} />
            </div>
          ) : <FieldError id="reservation-total-change-error" message={errors.totalChange} />}
        </SeccionFicha>
        <SeccionFicha id="origen" titulo="Origen e historial">
          <div className="admin-form-grid"><ReferralAgencyField value={referredBy} disabled={pending} onChange={setReferredBy} /></div>
          {ficha.historial}
        </SeccionFicha>
        {!hasChanges && countsValid && savePickup && !serviceIncomplete && !pending ? <p className="muted reservation-edit-wide" role="status">No hay cambios para guardar.</p> : null}
        {saveBlockedReason ? (
          <p className="form-alert error reservation-edit-wide" role="status" id="reservation-save-blocked">{saveBlockedReason}</p>
        ) : null}
        <AdminFormAlert state={state} />
      </form>
    </FichaLayout>
  </div>;
}
