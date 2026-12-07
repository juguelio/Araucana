"use client";

import { TemporalField } from "@/components/temporal/temporal-field";
import { useActionState } from "react";
import { GRAVEDADES, GRAVEDAD_LABEL } from "@/lib/vehicles/ficha";
import { EXPENSE_METHODS, EXPENSE_METHOD_LABELS } from "@/lib/accounting/types";
import { AdminFormAlert, AdminSubmitButton, FieldError } from "../../form-ui";
import { initialAdminFormState, type AdminFormState } from "../../form-state";

type FormAction = (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;

function hoyEnArgentina() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

/** Anotar un daño de la nave: qué pasó, cuándo y qué tan grave es. */
export function DamageForm({ action, vehicleId }: { action: FormAction; vehicleId: string }) {
  const [state, formAction] = useActionState(action, initialAdminFormState);
  const errors = state.fieldErrors;
  return (
    <form className="admin-form-grid" action={formAction}>
      <AdminFormAlert state={state} />
      <input type="hidden" name="vehicleId" value={vehicleId} />
      <label className="span-2">
        Qué se dañó
        <textarea
          name="description"
          rows={2}
          maxLength={500}
          placeholder="Ej: rayón en la puerta lateral derecha, espejo roto, ruido en el tren delantero"
          required
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? "danio-description-error" : undefined}
        />
        <FieldError id="danio-description-error" message={errors.description} />
      </label>
      <TemporalField label="Fecha" name="occurredAt"
          kind="date"
          defaultValue={hoyEnArgentina()}
          required
          aria-invalid={Boolean(errors.occurredAt)}
          aria-describedby={errors.occurredAt ? "danio-occurredAt-error" : undefined}>
        <FieldError id="danio-occurredAt-error" message={errors.occurredAt} />
      </TemporalField>
      <label>
        Gravedad
        <select name="severity" defaultValue="LEVE" aria-invalid={Boolean(errors.severity)}>
          {GRAVEDADES.map((g) => (
            <option key={g} value={g}>
              {GRAVEDAD_LABEL[g]}
              {g === "GRAVE" ? " (no debería salir)" : ""}
            </option>
          ))}
        </select>
        <FieldError id="danio-severity-error" message={errors.severity} />
      </label>
      <label>
        Quién lo informó
        <input name="reportedBy" maxLength={120} placeholder="Chofer, mecánico…" />
      </label>
      <label>
        Nota
        <input name="notes" maxLength={1000} placeholder="Detalle opcional" />
      </label>
      <div className="form-actions span-2">
        <AdminSubmitButton>Anotar daño</AdminSubmitButton>
      </div>
    </form>
  );
}

/** Registrar un arreglo: es un egreso «Arreglo» de contabilidad con esta nave, y puede cerrar un daño. */
export function RepairForm({
  action,
  vehicleId,
  danios,
  danioElegido
}: {
  action: FormAction;
  vehicleId: string;
  danios: Array<{ id: string; label: string }>;
  danioElegido?: string;
}) {
  const [state, formAction] = useActionState(action, initialAdminFormState);
  return (
    <form className="admin-form-grid" action={formAction}>
      <AdminFormAlert state={state} />
      <input type="hidden" name="vehicleId" value={vehicleId} />
      <label>
        Monto
        <input name="amount" inputMode="decimal" placeholder="Ej: 85000" required />
      </label>
      <TemporalField label="Fecha" name="occurredAt" kind="date" defaultValue={hoyEnArgentina()} required />
      <label>
        Taller o proveedor
        <input name="vendor" maxLength={120} placeholder="Ej: Taller Pérez" />
      </label>
      <label>
        Con qué se pagó
        <select name="method" required defaultValue="">
          <option value="" disabled>Elegí una opción</option>
          {EXPENSE_METHODS.map((method) => (
            <option key={method} value={method}>
              {EXPENSE_METHOD_LABELS[method]}
            </option>
          ))}
        </select>
      </label>
      <label className="span-2">
        Qué se arregló
        <input name="notes" maxLength={1000} placeholder="Ej: cambio de pastillas y discos" />
      </label>
      {danios.length > 0 ? (
        <label className="span-2">
          Daño que repara
          <select name="damageId" defaultValue={danioElegido ?? ""}>
            <option value="">Ninguno (mantenimiento u otro arreglo)</option>
            {danios.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="form-actions span-2">
        <AdminSubmitButton>Registrar arreglo</AdminSubmitButton>
      </div>
    </form>
  );
}
