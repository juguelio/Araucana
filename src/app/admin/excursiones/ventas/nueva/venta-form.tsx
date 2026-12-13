"use client";

import styles from "./cupon.module.css";
import { CurrencyField } from "@/components/currency-field";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import { PassengerEmailField } from "@/components/passenger-email-field";
import { TemporalField } from "@/components/temporal/temporal-field";
import { startTransition, useActionState, useState, useTransition } from "react";
import { BookingLocationFields } from "@/components/booking-location-fields";
import { FieldError } from "@/app/admin/form-ui";
import { initialAdminFormState, type AdminFormState } from "@/app/admin/form-state";
import { consultarCuponExcursion, crearVentaDeExcursionAction } from "../actions";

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

  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(excursion?.currency || "ARS");
  const [coupon, setCoupon] = useState("");
  const [checking, check] = useTransition();
  const [preview, setPreview] = useState<{ key: string; result: Awaited<ReturnType<typeof consultarCuponExcursion>> } | null>(null);
  const code = coupon.trim().toUpperCase();
  const key = JSON.stringify([code, email.trim().toLowerCase(), amount, currency, excursionId]);
  const result = preview?.key === key ? preview.result : null;
  const canSubmit = !checking && (!code || result?.ok);
  function applyCoupon() {
    check(async () => {
      try {
        const result = await consultarCuponExcursion(code, email, amount);
        setPreview({ key, result });
      } catch {
        setPreview({ key, result: { ok: false, message: "No pudimos consultar el cupón. Volvé a intentar." } });
      }
    });
  }

  return (
    <form action={formAction} className="plain-card admin-section" onSubmit={event => {
      event.preventDefault();
      if (pending || !canSubmit) return;
      const form = new FormData(event.currentTarget);
      startTransition(() => formAction(form));
    }}>
      {state.status === "error" ? <p className="form-error">{state.message}</p> : null}

      <div className="admin-form-grid">
        <label>
          Excursión
          <select aria-label="Excursión" name="excursionId" value={excursionId} onChange={event => { setExcursionId(event.target.value); setCurrency(excursiones.find(e => e.id === event.target.value)?.currency || "ARS"); }} required>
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
        <PassengerEmailField value={email} onChange={setEmail} optional={!code} error={state.fieldErrors.email} />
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
        <CurrencyField label="Moneda del precio" name="currency" value={currency} onValueChange={setCurrency} />
        <label>
          Importe total antes de descuentos
          <input name="total" value={amount} onChange={event => setAmount(event.target.value)} inputMode="decimal" placeholder="0,00" required />
          <FieldError id="total-error" message={state.fieldErrors.total} />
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

      <section className="plain-card admin-section" aria-label="Descuento de la excursión">
        <h3>¿Tenés un cupón?</h3>
        <div className={styles.controles}>
          <label>Código de descuento
            <input name="surveyCoupon" value={coupon} onChange={event => setCoupon(event.target.value)} placeholder="EX-…" maxLength={19} autoCapitalize="characters" spellCheck={false} />
          </label>
          <button type="button" className="ghost-button" onClick={applyCoupon} disabled={pending || checking || !code || result?.ok}>
            {checking ? "Verificando…" : result?.ok ? "Cupón aplicado" : "Aplicar cupón"}
          </button>
          {code && <button type="button" className="ghost-button" disabled={pending} onClick={() => { setCoupon(""); setPreview(null); }}>Quitar cupón</button>}
        </div>
        <FieldError id="surveyCoupon-error" message={state.fieldErrors.surveyCoupon} />
        <div aria-live="polite">{result?.ok ? <dl className={styles.resumen}>
          <div><dt>Subtotal</dt><dd>{formatPrice(result.subtotalCents, currency)}</dd></div>
          <div><dt>Descuento ({result.percent}%)</dt><dd>−{formatPrice(result.discountCents, currency)}</dd></div>
          <div><dt>Total a cobrar</dt><dd><strong>{formatPrice(result.totalCents, currency)}</strong></dd></div>
        </dl> : result ? <p className="form-error">{result.message}</p> : code && <p>Aplicá el cupón para verificar el total antes de registrar la venta.</p>}</div>
      </section>
      <div className="form-actions">
        <button type="submit" disabled={pending || !canSubmit}>{pending ? "Guardando…" : "Registrar venta"}</button>
      </div>
    </form>
  );
}
