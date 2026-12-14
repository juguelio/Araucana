"use client";

import { OrigenDelFormulario } from "./origen-del-formulario";

import { TemporalField } from "@/components/temporal/temporal-field";
import { useActionState } from "react";
import { ACCOUNTING_CATEGORY_LABELS, EXPENSE_CATEGORIES, EXPENSE_METHODS, EXPENSE_METHOD_LABELS } from "@/lib/accounting/types";
import { IVA_RATES } from "@/lib/accounting/iva-tasas";
import { AdminFormAlert, AdminSubmitButton } from "../form-ui";
import { initialAdminFormState, type AdminFormState } from "../form-state";

type ExpenseFormAction = (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;

/**
 * El monto tal como lo espera `parseCurrencyToCents`: los puntos son miles y la coma, decimales. Con
 * «45000.00» el parser leería cuatro millones y medio, así que el valor que se precarga va en es-AR.
 */
function montoEditable(cents: number) {
  const entero = Math.trunc(Math.abs(cents) / 100);
  const decimales = Math.abs(cents) % 100;
  const miles = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(entero);
  return decimales === 0 ? miles : `${miles},${String(decimales).padStart(2, "0")}`;
}

export type EgresoEditable = {
  id: string;
  category: string;
  amountCents: number;
  currency: string;
  occurredAt: Date;
  vehicleId: string | null;
  vendor: string | null;
  method: string | null;
  notes: string | null;
  /** IVA informativo discriminado cuando se cargó («21», «10.5», «27»). */
  ivaRate?: string | null;
};

/**
 * Categorías que sólo se editan desde su propio flujo (sueldos y adelantos): el formulario no deja
 * cambiarlas de categoría, porque eso mueve el saldo del mes y el sueldo vuelve a figurar pendiente.
 * Devuelve la categoría fija, o `null` si se elige entre las de egreso.
 */
export function categoriaFijaDelEgreso(categoria?: string): keyof typeof ACCOUNTING_CATEGORY_LABELS | null {
  if (!categoria) return null;
  return (EXPENSE_CATEGORIES as readonly string[]).includes(categoria)
    ? null
    : categoria as keyof typeof ACCOUNTING_CATEGORY_LABELS;
}

type ExpenseFormProps = {
  combustible?: boolean;
  action: ExpenseFormAction;
  vehicles: Array<{
    id: string;
    name: string;
  }>;
  /** El mes que se está mirando (YYYY-MM): al guardar se vuelve a ese mes. */
  mes?: string;
  /** Fecha sugerida: hoy si es el mes que se mira; si no, el último día de ese mes. */
  fecha?: string;
  /** La sección de Contabilidad desde la que se abrió: al guardar se vuelve a ella. */
  seccion?: string;
  /** Para corregir un egreso: el que ya está cargado, con su id. */
  inicial?: EgresoEditable;
  /** Texto del botón (por defecto, «Guardar egreso»). */
  etiquetaGuardar?: string;
  /** Modo IVA informativo prendido: muestra la alícuota. Apagado, el formulario queda como siempre. */
  ivaActivo?: boolean;
};

export function ExpenseForm({ combustible, action, vehicles, mes, fecha, seccion, inicial, etiquetaGuardar, ivaActivo = false }: ExpenseFormProps) {
  const [state, formAction] = useActionState(action, initialAdminFormState);
  const categoriaFija = categoriaFijaDelEgreso(inicial?.category);
  const today = fecha ?? new Date().toISOString().slice(0, 10);

  return (
    <form className="admin-form-grid" action={formAction}>
      <AdminFormAlert state={state} />
      {mes ? <input type="hidden" name="volverA" value={mes} /> : null}
      {seccion ? <OrigenDelFormulario seccion={seccion} /> : null}
      {inicial ? <input type="hidden" name="id" value={inicial.id} /> : null}
      {combustible ? <input type="hidden" name="category" value="FUEL" /> : <label>
        Categoría
        {/* Un pago de sueldo o un adelanto no entran en EXPENSE_CATEGORIES: si se editara con el
            `<select>` de egresos, el navegador elegía la primera opción y el pago se convertía en un
            «Arreglo», dejando el sueldo otra vez como pendiente (#645). Se muestran fijos. */}
        {categoriaFija ? (
          <>
            <input type="text" value={ACCOUNTING_CATEGORY_LABELS[categoriaFija]} readOnly disabled />
            <input type="hidden" name="category" value={categoriaFija} />
          </>
        ) : (
          <select name="category" required defaultValue={inicial?.category}>
            {EXPENSE_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {ACCOUNTING_CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        )}
      </label>}
      <label>
        Monto ({inicial?.currency ?? "ARS"})
        <input name="amount" inputMode="decimal" placeholder="Ej: 85000" required
          defaultValue={inicial ? montoEditable(inicial.amountCents) : undefined} />
      </label>
      <TemporalField label="Fecha" name="occurredAt" kind="date" defaultValue={inicial ? inicial.occurredAt.toISOString().slice(0, 10) : today} required />
      <label>
        Proveedor
        <input name="vendor" maxLength={120} placeholder="Taller, aseguradora, proveedor"
          defaultValue={inicial?.vendor ?? undefined} />
      </label>
      <label>
        Con qué se pagó
        <select name="method" required defaultValue={inicial?.method ?? ""}>
          <option value="" disabled>Elegí una opción</option>
          {EXPENSE_METHODS.map((method) => (
            <option key={method} value={method}>
              {EXPENSE_METHOD_LABELS[method]}
            </option>
          ))}
        </select>
      </label>
      {ivaActivo ? (
        <label>
          IVA incluido
          <select name="ivaRate" defaultValue={inicial?.ivaRate ?? "0"}>
            {IVA_RATES.map((alicuota) => (
              <option key={alicuota.value} value={alicuota.value}>{alicuota.label}</option>
            ))}
          </select>
          <small className="muted">Informativo: no cambia el importe ni el saldo.</small>
        </label>
      ) : null}
      <label>
        Nave
        <select name="vehicleId" defaultValue={inicial?.vehicleId ?? ""}>
          <option value="">Sin nave</option>
          {vehicles.map((vehicle) => (
            <option key={vehicle.id} value={vehicle.id}>
              {vehicle.name}
            </option>
          ))}
        </select>
      </label>
      <label className="span-2">
        Nota
        <input name="notes" placeholder="Detalle opcional" defaultValue={inicial?.notes ?? undefined} />
      </label>
      <div className="form-actions span-2">
        <AdminSubmitButton>{etiquetaGuardar ?? "Guardar egreso"}</AdminSubmitButton>
      </div>
    </form>
  );
}
