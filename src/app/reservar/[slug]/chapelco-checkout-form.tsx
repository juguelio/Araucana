"use client";

import { TemporalField } from "@/components/temporal/temporal-field";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { PlacePicker } from "@/components/place-picker";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { useRouter } from "next/navigation";
import type { PublicRouteDto } from "@/lib/booking/types";
import type { ChapelcoAvailabilityDto } from "@/lib/chapelco/types";
import { chapelcoAscentSlots, type ChapelcoAscentSlot } from "@/lib/chapelco/constants";
import { buildPassengerPayload, initialPassenger, PassengerPhoneFields, validateCheckoutPassenger, type PassengerForm } from "./passenger-fields";
import { fareCounts, reservationTotalCents } from "@/lib/booking/passenger-fares";
import { createChapelcoReservationAction } from "./chapelco-actions";
import { FormErrorSummary, useFocusFirstError } from "@/components/form-errors";

/** Orden en que se ven los campos de Chapelco: define a cuál va el foco (#242). */
const CHAPELCO_FIELD_ORDER = [
  "serviceDate",
  "ascentSlot",
  "passengerCount",
  "pickupAddress",
  "pickupName",
  "firstName",
  "lastName",
  "email",
  "phoneCountryCode",
  "phone",
  "documentType",
  "documentId"
] as const;

type ChapelcoCheckoutFormProps = {
  route: PublicRouteDto;
  initialAvailability: ChapelcoAvailabilityDto;
};

type FieldErrors = Partial<
  Record<
    keyof PassengerForm | "serviceDate" | "ascentSlot" | "passengerCount" | "pickupName" | "pickupAddress" | "pickupLatitude" | "pickupLongitude",
    string
  >
>;

function todayInputValue() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Salta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function formatPrice(cents: number, currency: string) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(cents / 100);
}

function fieldError(errors: FieldErrors, key: keyof FieldErrors) {
  return errors[key] ? <span className="field-error">{errors[key]}</span> : null;
}

export function ChapelcoCheckoutForm({ route, initialAvailability }: ChapelcoCheckoutFormProps) {
  const router = useRouter();
  const [serviceDate, setServiceDate] = useState(initialAvailability.serviceDate || todayInputValue());
  const [availability, setAvailability] = useState(initialAvailability);
  const [ascentSlot, setAscentSlot] = useState<ChapelcoAscentSlot>("08:30");
  const [passengerCount, setPassengerCount] = useState(1);
  const [halfFareCount, setHalfFareCount] = useState(0);
  const [freeFareCount, setFreeFareCount] = useState(0);
  const [nameOverride, setNameOverride] = useState("");
  const [pickupAddress, setPickupAddress] = useState("");
  const [pickupPoint, setPickupPoint] = useState<PickupPoint | null>(null);
  const pickupName = nameOverride || (pickupPoint ? pickupAddress.split(",")[0].trim().slice(0, 120) : "");
  const [pickupNotes, setPickupNotes] = useState("");
  const [passenger, setPassenger] = useState<PassengerForm>({ ...initialPassenger, nationality: "" });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const formRef = useRef<HTMLFormElement>(null);

  // El error tiene que quedar a la vista y el foco ir al campo culpable, no a un cartel lejano.
  useFocusFirstError(fieldErrors as Record<string, string>, CHAPELCO_FIELD_ORDER, formRef);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const selectedAvailability = availability.slots.find((slot) => slot.slot === ascentSlot);
  const totalCents = useMemo(
    () => reservationTotalCents(route.priceCents, fareCounts(passengerCount, halfFareCount, freeFareCount)),
    [passengerCount, halfFareCount, freeFareCount, route.priceCents]
  );
  const menoresCargados = halfFareCount + freeFareCount;
  const hasCapacity = availability.isServiceActive && selectedAvailability ? selectedAvailability.availablePeople >= passengerCount : false;
  const minServiceDate = route.serviceStartDate && route.serviceStartDate > todayInputValue() ? route.serviceStartDate : todayInputValue();

  useEffect(() => {
    let cancelled = false;

    async function loadAvailability() {
      const response = await fetch(`/api/v1/chapelco/availability?routeId=${route.id}&date=${serviceDate}`);

      if (!response.ok) {
        return;
      }

      const nextAvailability = (await response.json()) as ChapelcoAvailabilityDto;

      if (!cancelled) {
        setAvailability(nextAvailability);
      }
    }

    loadAvailability();

    return () => {
      cancelled = true;
    };
  }, [route.id, serviceDate]);

  function updatePassenger(field: keyof PassengerForm, value: string) {
    setPassenger((current) => ({
      ...current,
      [field]: value
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const passengerErrors = validateCheckoutPassenger(passenger);
    const nextErrors: FieldErrors = { ...passengerErrors };

    if (!serviceDate) {
      nextErrors.serviceDate = "Selecciona una fecha.";
    }

    if (!availability.isServiceActive) {
      nextErrors.serviceDate = "Chapelco no esta activo para esa fecha.";
    }

    if (passengerCount < 1) {
      nextErrors.passengerCount = "Ingresa al menos una persona.";
    } else if (menoresCargados > passengerCount) {
      nextErrors.passengerCount = "Los menores no pueden ser más que la cantidad de personas.";
    }

    if (!pickupName.trim()) {
      nextErrors.pickupName = "Ingresa el hotel o lugar.";
    }

    if (!pickupPoint) {
      nextErrors.pickupAddress = "Elegí una dirección de la lista o marcá el punto en el mapa.";
    }

    if (availability.isServiceActive && !hasCapacity) {
      nextErrors.passengerCount = "No quedan cupos suficientes para ese horario.";
    }

    if (!pickupPoint || Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setError("Revisa los campos marcados.");
      return;
    }

    setIsSubmitting(true);
    const result = await createChapelcoReservationAction({
      routeId: route.id,
      serviceDate,
      ascentSlot,
      passengerCount,
      halfFareCount,
      freeFareCount,
      pickupName,
      pickupAddress,
      pickupLatitude: pickupPoint[0],
      pickupLongitude: pickupPoint[1],
      pickupNotes: pickupNotes.trim() || null,
      passenger: buildPassengerPayload(passenger)
    });

    if (result.ok) {
      router.push(`/reservas/${result.code}`);
      return;
    }

    setFieldErrors(result.fieldErrors ?? {});
    setError(result.message);
    setIsSubmitting(false);
  }

  return (
    <form className="checkout-layout" onSubmit={handleSubmit} ref={formRef} noValidate>
      <div className="checkout-main">
        <section className="form-panel checkout-panel">
          <div>
            <p className="eyebrow">Chapelco</p>
            <h2 className="route-title">Dia y horario</h2>
          </div>
          <TemporalField label="Fecha" kind="date"
              value={serviceDate}
              min={minServiceDate}
              max={route.serviceEndDate ?? undefined}
              onValueChange={setServiceDate}
              disabled={isSubmitting}>
            {fieldError(fieldErrors, "serviceDate")}
          </TemporalField>
          {!availability.isServiceActive ? (
            <p className="muted">
              Servicio activo del {availability.serviceStartDate ?? "inicio no configurado"} al{" "}
              {availability.serviceEndDate ?? "fin no configurado"}.
            </p>
          ) : null}
          <div className="chapelco-slot-grid">
            {chapelcoAscentSlots.map((slot) => {
              const slotAvailability = availability.slots.find((item) => item.slot === slot);
              const available = slotAvailability?.availablePeople ?? 0;

              return (
                <button
                  className={slot === ascentSlot ? "slot-button selected" : "slot-button"}
                  type="button"
                  key={slot}
                  onClick={() => setAscentSlot(slot)}
                  disabled={isSubmitting || !availability.isServiceActive || available <= 0}
                >
                  <strong>{slot}</strong>
                  <span>{available} cupos</span>
                </button>
              );
            })}
          </div>
          {fieldError(fieldErrors, "ascentSlot")}
        </section>

        <section className="form-panel checkout-panel">
          <div>
            <p className="eyebrow">Grupo</p>
            <h2 className="route-title">Responsable y cupos</h2>
          </div>
          <label>
            Cantidad de personas
            <input
              type="number"
              min={1}
              max={selectedAvailability?.availablePeople}
              value={passengerCount}
              onChange={(event) => {
                const total = Math.max(1, Math.min(selectedAvailability?.availablePeople ?? Infinity, Number(event.target.value) || 1));
                setPassengerCount(total);
                // Siempre queda un pasajero de tarifa entera: un grupo de sólo menores no es una reserva.
                setFreeFareCount((valor) => Math.min(valor, Math.max(total - halfFareCount - 1, 0)));
                setHalfFareCount((valor) => Math.min(valor, Math.max(total - freeFareCount - 1, 0)));
              }}
              disabled={isSubmitting}
            />
            {fieldError(fieldErrors, "passengerCount")}
          </label>
          <div className="checkout-fields">
            <label>
              De ellas, menores de 4 a 8 (media tarifa)
              <input
                type="number"
                min={0}
                max={passengerCount}
                value={halfFareCount}
                onChange={(event) => setHalfFareCount(Math.max(0, Math.min(passengerCount - freeFareCount - 1, Number(event.target.value) || 0)))}
                disabled={isSubmitting}
              />
            </label>
            <label>
              De ellas, menores de 4 (sin cargo)
              <input
                type="number"
                min={0}
                max={passengerCount}
                value={freeFareCount}
                onChange={(event) => setFreeFareCount(Math.max(0, Math.min(passengerCount - halfFareCount - 1, Number(event.target.value) || 0)))}
                disabled={isSubmitting}
              />
            </label>
            <p className="muted" style={{ gridColumn: "1 / -1" }}>
              De 4 a 8 años pagan media tarifa. Los menores de 4 no pagan, pero ocupan un lugar del vehículo.
            </p>
          </div>
          <div className="checkout-fields">
            <label>
              Nombre
              <input value={passenger.firstName} onChange={(event) => updatePassenger("firstName", event.target.value)} disabled={isSubmitting} />
              {fieldError(fieldErrors, "firstName")}
            </label>
            <label>
              Apellido
              <input value={passenger.lastName} onChange={(event) => updatePassenger("lastName", event.target.value)} disabled={isSubmitting} />
              {fieldError(fieldErrors, "lastName")}
            </label>
            <label>
              Email
              <input type="email" value={passenger.email} onChange={(event) => updatePassenger("email", event.target.value)} disabled={isSubmitting} />
              {fieldError(fieldErrors, "email")}
            </label>
            <PassengerPhoneFields passenger={passenger} fieldErrors={fieldErrors} disabled={isSubmitting} onChange={updatePassenger} />
            <label>
              Tipo documento
              <select value={passenger.documentType} onChange={(event) => updatePassenger("documentType", event.target.value)}>
                <option value="DNI">DNI</option>
                <option value="Pasaporte">Pasaporte</option>
                <option value="Cedula">Cedula</option>
              </select>
              {fieldError(fieldErrors, "documentType")}
            </label>
            <label>
              Documento
              <input inputMode={passenger.documentType === "DNI" ? "numeric" : "text"} value={passenger.documentId} onChange={(event) => updatePassenger("documentId", event.target.value)} disabled={isSubmitting} />
              {fieldError(fieldErrors, "documentId")}
            </label>
          </div>
        </section>

        <section className="form-panel checkout-panel">
          <div>
            <p className="eyebrow">Busqueda</p>
            <h2 className="route-title">Hotel y mapa</h2>
          </div>
          <div className="pickup-fields">
            <fieldset className="pickup-place-field" disabled={isSubmitting}>
              <PlacePicker label="Dirección de búsqueda" name="pickupAddress" scope="shared" maxLength={180} required
                locationLabel="del punto de búsqueda" mapActionLabel="Ubicar el punto de búsqueda en el mapa"
                value={pickupAddress} point={pickupPoint} onChange={(address, point) => {
                  setPickupAddress(address);
                  setPickupPoint(point);
                  if (point) setFieldErrors((errors) => ({ ...errors, pickupAddress: undefined }));
                }} />
              {fieldError(fieldErrors, "pickupAddress")}
            </fieldset>
            <label>
              Hotel o lugar
              <input name="pickupName" maxLength={120} value={pickupName} onChange={(event) => setNameOverride(event.target.value)} disabled={isSubmitting} />
              {fieldError(fieldErrors, "pickupName")}
            </label>
            <label>
              Observaciones
              <textarea value={pickupNotes} onChange={(event) => setPickupNotes(event.target.value)} disabled={isSubmitting} />
            </label>
          </div>
        </section>
      </div>

      <aside className="checkout-summary plain-card">
        <p className="eyebrow">Resumen</p>
        <h2 className="route-title">Chapelco</h2>
        <div className="summary-list">
          <div>
            <span>Fecha</span>
            <strong>{serviceDate}</strong>
          </div>
          <div>
            <span>Subida</span>
            <strong>{ascentSlot}</strong>
          </div>
          <div>
            <span>Personas</span>
            <strong>
              {passengerCount}
              {menoresCargados ? ` (${halfFareCount ? `${halfFareCount} media` : ""}${halfFareCount && freeFareCount ? " · " : ""}${freeFareCount ? `${freeFareCount} sin cargo` : ""})` : ""}
            </strong>
          </div>
          <div>
            <span>Regreso</span>
            <strong>Incluido desde las 17:00</strong>
          </div>
          <div>
            <span>Total</span>
            <strong className="price">{formatPrice(totalCents, route.currency)}</strong>
          </div>
        </div>
        <FormErrorSummary fieldErrors={fieldErrors as Record<string, string>} order={CHAPELCO_FIELD_ORDER} />
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="button checkout-submit cta-reserva" type="submit" disabled={isSubmitting || !hasCapacity}>
          {isSubmitting ? "Confirmando..." : "Confirmar reserva"}
        </button>
      </aside>
    </form>
  );
}
