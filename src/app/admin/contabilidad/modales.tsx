"use client";

import { RowModal } from "@/app/admin/reservas/row-modal";
import type { AdminFormState } from "../form-state";
import { EXPENSE_METHODS, EXPENSE_METHOD_LABELS } from "@/lib/accounting/types";
import { ExpenseForm, type EgresoEditable } from "./expense-form";
import { SalaryPaymentForm } from "./salary-payment-form";

type Accion = (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;

/** «Agregar egreso» como modal (antes un desplegable al medio de la página). */
export function NuevoEgreso({ combustible = false, action, vehicles, mes, fecha, mesLabel, closeKey, seccion }: {
  combustible?: boolean;
  /** La sección de Contabilidad a la que se vuelve al guardar. */
  seccion?: string;
  action: Accion;
  vehicles: { id: string; name: string }[];
  mes: string;
  fecha: string;
  mesLabel: string;
  closeKey?: string;
}) {
  const trigger = combustible ? "Cargar combustible" : "Agregar egreso";
  return (
    <RowModal trigger={trigger} triggerLabel={trigger} triggerClassName="ghost-button" modalClassName="cont-modal" closeKey={closeKey}
      eyebrow="Contabilidad" title={combustible ? "Gasto de combustible" : "Nuevo egreso"} subtitle={`Se suma a ${mesLabel} si la fecha cae en ese mes.`}>
      <ExpenseForm combustible={combustible} action={action} vehicles={vehicles} mes={mes} fecha={fecha} seccion={seccion} />
    </RowModal>
  );
}

/**
 * «Corregir» un egreso cargado: el mismo formulario del alta, con lo que ya tiene. Sin esto, un cero de
 * más en el importe sólo se arreglaba borrando la fila a mano en la base.
 */
export function EditarEgreso({ action, vehicles, mes, mesLabel, closeKey, seccion, egreso }: {
  action: Accion;
  vehicles: { id: string; name: string }[];
  mes: string;
  mesLabel: string;
  closeKey?: string;
  seccion?: string;
  egreso: EgresoEditable;
}) {
  return (
    <RowModal trigger="Corregir" triggerLabel={`Corregir el egreso de ${mesLabel}`} triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Contabilidad" title="Corregir egreso"
      subtitle="Queda registrado en la auditoría quién lo cambió y qué cambió.">
      <ExpenseForm action={action} vehicles={vehicles} mes={mes} seccion={seccion} inicial={egreso} etiquetaGuardar="Guardar cambios" />
    </RowModal>
  );
}

/**
 * «Adelantar» a un chofer: plata que sale antes de la liquidación. Carga el monto y nada más — el
 * egreso del mes se crea solo, con la categoría «Adelanto a chofer».
 */
export function AdelantoDeChofer({ action, persona, mes, mesLabel, fecha, seccion, closeKey }: {
  action: (formData: FormData) => Promise<void>;
  persona: { id: string; nombre: string };
  mes: string;
  mesLabel: string;
  fecha?: string;
  seccion?: string;
  closeKey?: string;
}) {
  return (
    <RowModal trigger="Adelantar" triggerLabel={`Adelantar plata a ${persona.nombre}`} triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Sueldos" title={`Adelanto a ${persona.nombre}`}
      subtitle={`Sale ahora y se descuenta del sueldo de ${mesLabel}. El egreso queda cargado en Contabilidad.`}>
      <form className="admin-form-grid" action={action}>
        <input type="hidden" name="driverId" value={persona.id} />
        <input type="hidden" name="volverA" value={mes} />
        {seccion ? <input type="hidden" name="volverSeccion" value={seccion} /> : null}
        <label>
          Monto
          <input name="amount" inputMode="decimal" placeholder="Ej: 20000" required />
        </label>
        <label>
          Fecha
          <input name="occurredAt" type="date" required defaultValue={fecha} />
        </label>
        <label>
          Con qué se pagó
          <select name="method" required defaultValue="">
            <option value="" disabled>Elegí una opción</option>
            {EXPENSE_METHODS.map((method) => (
              <option key={method} value={method}>{EXPENSE_METHOD_LABELS[method]}</option>
            ))}
          </select>
        </label>
        <label>
          Nota
          <input name="notes" maxLength={120} placeholder="Motivo o detalle" />
        </label>
        <div className="form-actions span-2">
          <button className="button" type="submit">Registrar adelanto</button>
        </div>
      </form>
    </RowModal>
  );
}

/** «Anular»: el egreso deja de sumar y queda con el motivo. No se borra (el contador tiene que poder explicarlo). */
export function AnularEgreso({ action, egreso, mes, seccion, closeKey }: {
  action: (formData: FormData) => Promise<void>;
  egreso: EgresoEditable;
  mes: string;
  seccion?: string;
  closeKey?: string;
}) {
  const comoSeLlama = egreso.vendor?.trim() || egreso.category;
  return (
    <RowModal trigger="Anular" triggerLabel={`Anular ${comoSeLlama}`} triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Contabilidad" title="Anular egreso"
      subtitle="Deja de sumar en los totales y queda en la lista con el motivo. Se puede ver, pero no se borra.">
      <form className="admin-form-grid" action={action}>
        <input type="hidden" name="id" value={egreso.id} />
        <input type="hidden" name="volverA" value={mes} />
        {seccion ? <input type="hidden" name="volverSeccion" value={seccion} /> : null}
        <label className="span-2">
          Por qué se anula
          <input name="motivo" required minLength={3} maxLength={120} placeholder="Ej: cargado dos veces, era de otro mes" />
        </label>
        <div className="form-actions span-2">
          <button className="button" type="submit">Anular el egreso</button>
        </div>
      </form>
    </RowModal>
  );
}

/** Cerrar el mes: desde ahí no se toca nada con fecha de ese mes. */
export function CerrarMes({ action, mes, mesLabel, seccion, closeKey }: {
  action: (formData: FormData) => Promise<void>;
  mes: string;
  mesLabel: string;
  seccion?: string;
  closeKey?: string;
}) {
  return (
    <RowModal trigger="Cerrar mes" triggerLabel={`Cerrar ${mesLabel}`} triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Contabilidad" title={`Cerrar ${mesLabel}`}
      subtitle={`Desde el cierre no se puede cargar, corregir ni anular nada con fecha de ${mesLabel}. Lo que falte entra como ajuste del mes siguiente.`}>
      <form className="admin-form-grid" action={action}>
        <input type="hidden" name="period" value={mes} />
        <input type="hidden" name="volverA" value={mes} />
        {seccion ? <input type="hidden" name="volverSeccion" value={seccion} /> : null}
        <label className="span-2">
          Nota del cierre (opcional)
          <input name="note" maxLength={120} placeholder="Ej: cerrado para el contador" />
        </label>
        <div className="form-actions span-2">
          <button className="button" type="submit">Cerrar {mesLabel}</button>
        </div>
      </form>
    </RowModal>
  );
}

/** Reabrir con motivo: queda en la auditoría y no borra el cierre. */
export function ReabrirMes({ action, mes, mesLabel, seccion, closeKey }: {
  action: (formData: FormData) => Promise<void>;
  mes: string;
  mesLabel: string;
  seccion?: string;
  closeKey?: string;
}) {
  return (
    <RowModal trigger="Reabrir" triggerLabel={`Reabrir ${mesLabel}`} triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Contabilidad" title={`Reabrir ${mesLabel}`}
      subtitle="Se puede volver a corregir, pero queda registrado quién lo reabrió y por qué.">
      <form className="admin-form-grid" action={action}>
        <input type="hidden" name="period" value={mes} />
        <input type="hidden" name="volverA" value={mes} />
        {seccion ? <input type="hidden" name="volverSeccion" value={seccion} /> : null}
        <label className="span-2">
          Por qué se reabre
          <input name="motivo" required minLength={3} maxLength={120} placeholder="Ej: faltó cargar los peajes de diciembre" />
        </label>
        <div className="form-actions span-2">
          <button className="button" type="submit">Reabrir {mesLabel}</button>
        </div>
      </form>
    </RowModal>
  );
}

type Persona = { id: string; name: string | null; email: string; role: string; monthlySalaryCents: number | null };

/**
 * «Registrar pago»: desde la cabecera (elegís a la persona) o desde su fila de «Sueldos del mes», con
 * la persona, el período y lo que falta pagar ya puestos.
 */
export function PagoDeSueldo({ action, users, mes, fecha, userId, montoCents, trigger, triggerClassName, nombre, closeKey, seccion }: {
  action: Accion;
  /** La sección de Contabilidad a la que se vuelve al guardar. */
  seccion?: string;
  users: Persona[];
  mes: string;
  fecha: string;
  userId?: string;
  montoCents?: number | null;
  trigger: string;
  triggerClassName: string;
  nombre?: string;
  closeKey?: string;
}) {
  return (
    <RowModal trigger={trigger} triggerLabel={nombre ? `Registrar pago de sueldo a ${nombre}` : "Registrar pago de sueldo"} triggerClassName={triggerClassName} closeKey={closeKey}
      modalClassName="cont-modal" eyebrow="Pago de sueldo" title={nombre ?? "Registrar pago"} subtitle="El período es el mes del sueldo, aunque se pague a principio del siguiente.">
      <SalaryPaymentForm action={action} users={users} userId={userId} periodo={mes} fecha={fecha} montoCents={montoCents} seccion={seccion} />
    </RowModal>
  );
}
