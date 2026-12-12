"use client";

import { CurrencyField } from "@/components/currency-field";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import { PassengerEmailField } from "@/components/passenger-email-field";
import { TemporalField } from "@/components/temporal/temporal-field";
import { startTransition, useActionState, useState } from "react";
import { BookingLocationFields } from "@/components/booking-location-fields";
import { FieldError } from "@/app/admin/form-ui";
import { initialAdminFormState, type AdminFormState } from "@/app/admin/form-state";
import { crearVentaDeExcursionAction } from "../actions";

type ExcursionOption = { id: string; name: string; priceCents: number | null; currency: string };

/**
 * Formulario de venta manual de una excursión (#110). Mismo criterio que el alta del aeropuerto: el
 * botón de «Derivado por» está al lado de los datos del pasajero, porque la derivación se carga a mano.
 */
export function VentaDeExcursionForm({ excursiones, bookingCode, porDefecto }: {
  excursiones: ExcursionOption[];
  bookingCode: string;
  porDefecto: { excursionId?: string; date?: string; referredBy?: string };
}) {
  const [excursionId, setExcursionId] = useState(porDefecto.excursionId ?? excursiones[0]?.id ?? "");
  const excursion = excursiones.find(item => item.id === excursionId);
  const [email, setEmail] = useState("");
  const [attempt] = useState(bookingCode);
  const [state, formAction, pending] = useActionState<AdminFormState, FormData>(
    crearVentaDeExcursionAction.bind(null, attempt),
    initialAdminFormState
  );

  return (
    <form action={formAction} className="plain-card admin-section" onSubmit={event => {
      event.preventDefault();
      if (pending) return;
      const form = new FormData(event.currentTarget);
      startTransition(() => formAction(form));
    }}>
      {state.status === "error" ? <p className="form-error">{state.message}</p> : null}

      <div className="admin-form-grid">
        <label>
          Excursión
          <select aria-label="Excursión" name="excursionId" value={excursionId} onChange={event => setExcursionId(event.target.value)} required>
            {excursiones.map((excursion) => (
              <option key={excursion.id} value={excursion.id}>
                {excursion.name}
                {excursion.priceCents != null ? ` · ${formatPrice(excursion.priceCents, excursion.currency)}` : ""}
              </option>
            ))}
          </select>
          <FieldError id="excursionId-error" message={state.fieldErrors.excursionId} />
        </label>
        <TemporalField label="Fecha de la salida" name="date" kind="date" defaultValue={porDefecto.date ?? ""} required>
          <FieldError id="date-error" message={state.fieldErrors.date} />
        </TemporalField>
        <TemporalField label="Hora de la salida" name="time" kind="time" defaultValue="09:00" required>
          <FieldError id="time-error" message={state.fieldErrors.time} />
        </TemporalField>
        <label>
          Cantidad de lugares
          <input name="passengerCount" type="number" min="1" defaultValue="1" required />
          <FieldError id="passengerCount-error" message={state.fieldErrors.passengerCount} />
        </label>
      </div>

      <BookingLocationFields disabled={pending} error={state.fieldErrors.locations} />

      <h3>Pasajero</h3>
      <div className="admin-form-grid">
        <label>
          Nombre
          <input name="firstName" autoComplete="given-name" required />
          <FieldError id="firstName-error" message={state.fieldErrors.firstName} />
        </label>
        <label>
          Apellido
          <input name="lastName" autoComplete="family-name" required />
          <FieldError id="lastName-error" message={state.fieldErrors.lastName} />
        </label>
        <PassengerEmailField value={email} onChange={setEmail} optional error={state.fieldErrors.email} />
        <label>
          Teléfono
          <input name="phone" type="tel" autoComplete="tel" placeholder="+54 9 2944..." required />
          <FieldError id="phone-error" message={state.fieldErrors.phone} />
        </label>
        <label>
          Tipo de documento
          <select name="documentType" defaultValue="DNI" required>
            <option>DNI</option>
            <option>Pasaporte</option>
            <option>Cedula</option>
          </select>
          <FieldError id="documentType-error" message={state.fieldErrors.documentType} />
        </label>
        <label>
          Documento
          <input name="documentId" required placeholder="7 u 8 dígitos si es DNI" />
          <FieldError id="documentId-error" message={state.fieldErrors.documentId} />
        </label>
      </div>

      <h3>Cómo se vendió</h3>
      <div className="admin-form-grid">
        <CurrencyField label="Moneda del precio" name="currency" key={excursionId} defaultValue={excursion?.currency} />
        <label>
          Importe total antes de descuentos
          <input name="total" inputMode="decimal" placeholder="0,00" required />
          <FieldError id="total-error" message={state.fieldErrors.total} />
        </label>
        <label>
          Cupón de encuesta (opcional)
          <input name="surveyCoupon" placeholder="EX-…" maxLength={19} />
          <small>Aplicá el cupón al importe total usando el email del titular.</small>
          <FieldError id="surveyCoupon-error" message={state.fieldErrors.surveyCoupon} />
        </label>
        <label>
          Derivado por (opcional)
          <input name="referredBy" defaultValue={porDefecto.referredBy} maxLength={120} placeholder="Ej. una agencia de viajes" />
          <small>Si la venta la trajo una agencia, sale en la planilla. La venta directa va vacía.</small>
          <FieldError id="referredBy-error" message={state.fieldErrors.referredBy} />
        </label>
        <label className="span-2">
          Nota (opcional)
          <input name="notes" maxLength={400} />
          <FieldError id="notes-error" message={state.fieldErrors.notes} />
        </label>
      </div>

      <div className="form-actions">
        <button type="submit" disabled={pending}>{pending ? "Guardando…" : "Registrar venta"}</button>
      </div>
    </form>
  );
}
