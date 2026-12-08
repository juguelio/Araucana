"use client";

import { TemporalField } from "@/components/temporal/temporal-field";

import { RowModal } from "@/app/admin/reservas/row-modal";
import type { AdminFormState } from "../form-state";
import { EXPENSE_METHODS, EXPENSE_METHOD_LABELS } from "@/lib/accounting/types";
import type { ConfigHorasExtras } from "@/lib/accounting/horas-de-choferes";
import { ExpenseForm, type EgresoEditable } from "./expense-form";
import { SalaryPaymentForm } from "./salary-payment-form";

type Accion = (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;

/** «Agregar egreso» como modal (antes un desplegable al medio de la página). */
export function NuevoEgreso({ combustible = false, action, vehicles, mes, fecha, mesLabel, closeKey, seccion, ivaActivo = false }: {
  combustible?: boolean;
  /** La sección de Contabilidad a la que se vuelve al guardar. */
  seccion?: string;
  action: Accion;
  vehicles: { id: string; name: string }[];
  mes: string;
  fecha: string;
  mesLabel: string;
  closeKey?: string;
  /** Modo IVA informativo prendido: el formulario muestra la alícuota. */
  ivaActivo?: boolean;
}) {
  const trigger = combustible ? "Cargar combustible" : "Agregar egreso";
  return (
    <RowModal trigger={trigger} triggerLabel={trigger} triggerClassName="ghost-button" modalClassName="cont-modal" closeKey={closeKey}
      eyebrow="Contabilidad" title={combustible ? "Gasto de combustible" : "Nuevo egreso"} subtitle={`Se suma a ${mesLabel} si la fecha cae en ese mes.`}>
      <ExpenseForm combustible={combustible} action={action} vehicles={vehicles} mes={mes} fecha={fecha} seccion={seccion} ivaActivo={ivaActivo} />
    </RowModal>
  );
}

/**
 * «Corregir» un egreso cargado: el mismo formulario del alta, con lo que ya tiene. Sin esto, un cero de
 * más en el importe sólo se arreglaba borrando la fila a mano en la base.
 */
export function EditarEgreso({ action, vehicles, mes, mesLabel, closeKey, seccion, egreso, ivaActivo = false }: {
  action: Accion;
  vehicles: { id: string; name: string }[];
  mes: string;
  mesLabel: string;
  closeKey?: string;
  seccion?: string;
  egreso: EgresoEditable;
  ivaActivo?: boolean;
}) {
  return (
    <RowModal trigger="Corregir" triggerLabel={`Corregir el egreso de ${mesLabel}`} triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Contabilidad" title="Corregir egreso"
      subtitle="Queda registrado en la auditoría quién lo cambió y qué cambió.">
      <ExpenseForm action={action} vehicles={vehicles} mes={mes} seccion={seccion} inicial={egreso} etiquetaGuardar="Guardar cambios" ivaActivo={ivaActivo} />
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
        <TemporalField label="Fecha" kind="date" name="occurredAt" required defaultValue={fecha} />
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

/** Monto en pesos tal como lo escribe la gente: 500.000 (los puntos son miles, la coma decimales). */
function montoEditable(cents: number) {
  const pesos = cents / 100;
  return pesos.toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/** El sueldo pactado se carga y se corrige desde la fila de Sueldos, no desde Usuarios. */
export function EditarSueldo({ action, persona, mes, mesLabel, seccion, closeKey }: {
  action: (formData: FormData) => Promise<void>;
  persona: { id: string; nombre: string; sueldoCents: number | null; moneda: string };
  mes: string;
  mesLabel: string;
  seccion?: string;
  closeKey?: string;
}) {
  const tiene = persona.sueldoCents != null;
  return (
    <RowModal trigger={tiene ? "Cambiar" : "Cargar sueldo"} triggerLabel={tiene ? `Cambiar el sueldo de ${persona.nombre}` : `Cargar el sueldo de ${persona.nombre}`}
      triggerClassName={tiene ? "ghost-button" : "cont-falta-dato"} modalClassName="cont-modal" closeKey={closeKey}
      eyebrow="Sueldos" title={`Sueldo de ${persona.nombre}`}
      subtitle={`Es el sueldo mensual contra el que se mide lo pagado y lo adelantado de ${mesLabel}. Dejalo vacío para sacarlo.`}>
      <form className="admin-form-grid" action={action}>
        <input type="hidden" name="userId" value={persona.id} />
        <input type="hidden" name="volverA" value={mes} />
        {seccion ? <input type="hidden" name="volverSeccion" value={seccion} /> : null}
        <label>
          Sueldo mensual
          <input name="amount" inputMode="decimal" placeholder="Ej: 500.000" defaultValue={tiene ? montoEditable(persona.sueldoCents!) : ""} />
        </label>
        <label>
          Moneda
          <select name="currency" defaultValue={persona.moneda}>
            <option value="ARS">Pesos</option>
            <option value="USD">Dólares</option>
          </select>
        </label>
        <div className="form-actions span-2">
          <button className="button" type="submit">Guardar sueldo</button>
        </div>
      </form>
    </RowModal>
  );
}

/** Corregir un adelanto: importe, fecha, medio o nota. Mueve también el egreso que lo respalda. */
export function EditarAdelanto({ action, adelanto, mes, seccion, closeKey }: {
  action: (formData: FormData) => Promise<void>;
  adelanto: { id: string; driverId: string; nombre: string; amountCents: number; occurredAt: string; method: string | null; notes: string | null };
  mes: string;
  seccion?: string;
  closeKey?: string;
}) {
  return (
    <RowModal trigger="Corregir" triggerLabel={`Corregir el adelanto de ${adelanto.nombre}`} triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Sueldos" title={`Adelanto a ${adelanto.nombre}`}
      subtitle="Queda registrado en la auditoría quién lo cambió y qué cambió.">
      <form className="admin-form-grid" action={action}>
        <input type="hidden" name="id" value={adelanto.id} />
        <input type="hidden" name="driverId" value={adelanto.driverId} />
        <input type="hidden" name="volverA" value={mes} />
        {seccion ? <input type="hidden" name="volverSeccion" value={seccion} /> : null}
        <label>
          Monto
          <input name="amount" inputMode="decimal" required defaultValue={montoEditable(adelanto.amountCents)} />
        </label>
        <TemporalField label="Fecha" kind="date" name="occurredAt" required defaultValue={adelanto.occurredAt} />
        <label>
          Con qué se pagó
          <select name="method" required defaultValue={adelanto.method ?? ""}>
            <option value="" disabled>Elegí una opción</option>
            {EXPENSE_METHODS.map((method) => (
              <option key={method} value={method}>{EXPENSE_METHOD_LABELS[method]}</option>
            ))}
          </select>
        </label>
        <label>
          Nota
          <input name="notes" maxLength={120} defaultValue={adelanto.notes ?? ""} placeholder="Motivo o detalle" />
        </label>
        <div className="form-actions span-2">
          <button className="button" type="submit">Guardar cambios</button>
        </div>
      </form>
    </RowModal>
  );
}

/** Anular un adelanto: deja de descontarse del sueldo y el egreso sale de los totales, con el motivo. */
export function AnularAdelanto({ action, adelanto, mes, seccion, closeKey }: {
  action: (formData: FormData) => Promise<void>;
  adelanto: { id: string; nombre: string; amountCents: number; moneda: string };
  mes: string;
  seccion?: string;
  closeKey?: string;
}) {
  return (
    <RowModal trigger="Anular" triggerLabel={`Anular el adelanto de ${adelanto.nombre}`} triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Sueldos" title="Anular adelanto"
      subtitle="Deja de descontarse del sueldo y el egreso deja de sumar en los totales. Queda la fila con el motivo.">
      <form className="admin-form-grid" action={action}>
        <input type="hidden" name="id" value={adelanto.id} />
        <input type="hidden" name="volverA" value={mes} />
        {seccion ? <input type="hidden" name="volverSeccion" value={seccion} /> : null}
        <label className="span-2">
          Por qué se anula
          <input name="motivo" required minLength={3} maxLength={120} placeholder="Ej: se cargó dos veces, era un pago de sueldo" />
        </label>
        <div className="form-actions span-2">
          <button className="button" type="submit">Anular el adelanto</button>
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
        <label className="span-2">
          Cuánto tiempo queda reabierto
          <select name="horas" defaultValue="24">
            <option value="1">1 hora</option>
            <option value="4">4 horas</option>
            <option value="24">Hasta mañana (24 horas)</option>
            <option value="72">3 días</option>
            <option value="168">Una semana</option>
          </select>
          <small className="muted">Cuando se cumple el plazo, el mes vuelve a cerrarse solo. No hace falta acordarse.</small>
        </label>
        <div className="form-actions span-2">
          <button className="button" type="submit">Reabrir {mesLabel}</button>
        </div>
      </form>
    </RowModal>
  );
}

/**
 * Horas extras (8-dic): cómo se cuentan los viajes largos (todavía no definido por la empresa), desde
 * cuántas horas por día son extras y, si se quiere ver la plata, el divisor del sueldo y el recargo.
 */
export function ConfigurarHorasExtras({ action, config, volver, closeKey }: {
  action: (formData: FormData) => Promise<void>;
  config: ConfigHorasExtras;
  volver: string;
  closeKey?: string;
}) {
  const modo = config.criterio?.modo ?? "";
  return (
    <RowModal trigger="Horas extras" triggerLabel="Configurar cómo se cuentan las horas extras" triggerClassName="ghost-button"
      modalClassName="cont-modal" closeKey={closeKey} eyebrow="Sueldos" title="Cómo se cuentan las horas extras"
      subtitle="Las horas salen de todos los servicios de la Jornada. Cambiar esto no toca ningún pago: sólo cómo se cuentan y se muestran las horas.">
      <form className="admin-form-grid" action={action}>
        <input type="hidden" name="volver" value={volver} />
        <label className="cont-form-ancho">
          Viajes largos (los que pasan de un día a otro)
          <select name="criterio" defaultValue={modo}>
            <option value="">Sin definir (de punta a punta)</option>
            <option value="punta-a-punta">De punta a punta (noche incluida)</option>
            <option value="tope-diario">Con tope por día (la noche no suma)</option>
          </select>
        </label>
        <label>
          Tope por día de viaje largo (horas)
          <input name="tope" inputMode="decimal" placeholder="Ej: 12" defaultValue={config.criterio?.modo === "tope-diario" ? String(config.criterio.topeHoras) : ""} />
          <small className="muted">Sólo con «Con tope por día».</small>
        </label>
        <label>
          Extras desde (horas por día)
          <input name="umbral" inputMode="decimal" required defaultValue={String(config.umbralDiario)} />
        </label>
        <fieldset className="cont-form-ancho cont-fieldset">
          <legend>Para ver la plata (opcional)</legend>
          <p className="muted">Valor hora = sueldo mensual ÷ divisor. La hora extra vale el valor hora más el recargo. Los dos los define el contador; vacíos, se ven sólo las horas.</p>
          <label>
            Divisor (horas del mes)
            <input name="divisor" inputMode="decimal" defaultValue={config.divisorMensual ? String(config.divisorMensual) : ""} />
          </label>
          <label>
            Recargo (%)
            <input name="recargo" inputMode="decimal" defaultValue={config.recargoPct != null ? String(config.recargoPct) : ""} />
          </label>
        </fieldset>
        <div className="form-actions cont-form-ancho">
          <button className="button" type="submit">Guardar</button>
        </div>
      </form>
    </RowModal>
  );
}
