"use client";

import { OrigenDelFormulario } from "./origen-del-formulario";

import { centavosDePago } from "@/lib/accounting/sueldos";
import { consultarSaldoParaPago } from "./actions";
import type { SaldoSalarial } from "@/lib/accounting/saldo-salarial";
import { EXPENSE_METHOD_LABELS, EXPENSE_METHODS } from "@/lib/accounting/types";
const FORMATOS = new Map<string, Intl.NumberFormat>();

/**
 * Para mostrar plata: **dos decimales cuando hay centavos** y ninguno cuando el importe es redondo.
 *
 * El formateador compartido usa `minimumFractionDigits: 0`, así que un saldo de $ 39.999,50 salía
 * como «$ 39.999,5». En una pantalla de sueldos eso parece un error de cuentas, no un formato.
 */
export function importeConCentavos(cents: number, moneda = "ARS") {
  const conCentavos = cents % 100 !== 0;
  const clave = `${moneda}/${conCentavos}`;
  let formato = FORMATOS.get(clave);
  if (!formato) {
    formato = new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: moneda,
      minimumFractionDigits: conCentavos ? 2 : 0,
      maximumFractionDigits: 2
    });
    FORMATOS.set(clave, formato);
  }
  return formato.format(cents / 100);
}
import { TemporalField } from "@/components/temporal/temporal-field";
import { useActionState, useEffect, useState } from "react";
import { AdminFormAlert, AdminSubmitButton } from "../form-ui";
import { initialAdminFormState, type AdminFormState } from "../form-state";

type SalaryPaymentFormAction = (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;

type SalaryUser = {
  id: string;
  name: string | null;
  email: string;
  role: string;
  monthlySalaryCents: number | null;
};

type SalaryPaymentFormProps = {
  action: SalaryPaymentFormAction;
  users: SalaryUser[];
  /** Desde la fila de «Sueldos del mes»: la persona, el período y lo que falta pagar ya puestos. */
  userId?: string;
  periodo?: string;
  fecha?: string;
  /** La sección de Contabilidad desde la que se abrió: al guardar se vuelve a ella. */
  seccion?: string;
};

function userLabel(user: SalaryUser) {
  const role = user.role === "DRIVER" ? "Chofer" : "Secretaria";
  return `${user.name || user.email} · ${role}`;
}

export function centsToAmount(cents: number | null) {
  // El input entiende coma decimal (parseCurrencyToCents saca los puntos de miles): 79999.5
  // tenía que viajar como «79999,5», no como «79999.5».
  return cents ? String(cents / 100).replace(".", ",") : "";
}

function DatosDelPago({ userId, mes }: { userId: string; mes: string }) {
  const [saldo, setSaldo] = useState<SaldoSalarial | null>(null);
  const [importe, setImporte] = useState("");
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let vigente = true;
    consultarSaldoParaPago(userId, mes).then((nuevo) => {
      if (!vigente) return;
      setSaldo(nuevo);
      setImporte(centsToAmount(nuevo.pendiente));
    }).catch(() => { if (vigente) setError(true); });
    return () => { vigente = false; };
  }, [mes, userId, revision]);

  const actualizar = () => {
    setError(false);
    setSaldo(null);
    setRevision((anterior) => anterior + 1);
  };
  if (!saldo) return <p className="span-2" role="status">{error
    ? <>No se pudo consultar el saldo. <button type="button" className="ghost-button" onClick={actualizar}>Reintentar</button></>
    : "Consultando saldo…"}</p>;
  const valor = saldo.pendiente;
  const centavos = centavosDePago(importe);
  const excedente = valor !== null && centavos !== null && centavos > valor;
  return <>
    <input type="hidden" name="version" value={saldo.version} />
    <div className="span-2 sueldo-saldo">
      <strong>{valor === null ? "Sueldo de ficha sin cargar" : `Pendiente de pago · ${importeConCentavos(valor, saldo.moneda)}`}</strong>
      <small>{saldo.sueldo !== null && <>Sueldo de ficha {importeConCentavos(saldo.sueldo, saldo.moneda)} · </>}
        Pagos {importeConCentavos(saldo.pagado, saldo.moneda)} · Adelantos entregados {importeConCentavos(saldo.adelantado, saldo.moneda)}</small>
      <button type="button" className="cont-ver-todo" onClick={actualizar}>Actualizar saldo</button>
    </div>
    <label>Importe a pagar ({saldo.moneda})
      <input name="amount" inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} required />
    </label>
    <label>Medio de pago
      <select name="method" defaultValue="" required>
        <option value="" disabled>Elegí el medio</option>
        {EXPENSE_METHODS.map((m) => <option key={m} value={m}>{EXPENSE_METHOD_LABELS[m]}</option>)}
      </select>
    </label>
    {importe && centavos === null && <p className="span-2" role="status">Ingresá un importe mayor a cero. Usá coma para los centavos.</p>}
    {valor !== null && centavos !== null && (
      <p className="span-2" role="status">{excedente
        ? `El pago supera el saldo en ${importeConCentavos(centavos - valor, saldo.moneda)}.`
        : `Después del pago quedan ${importeConCentavos(valor - centavos, saldo.moneda)} pendientes.`}</p>
    )}
    {excedente && <label className="span-2"><span><input type="checkbox" name="excedente" value="si" required /> Confirmo el pago con excedente</span></label>}
    <label className="span-2">{excedente ? "Motivo del excedente" : "Nota (opcional)"}
      <input name="notes" required={excedente} />
    </label>
    <div className="form-actions span-2"><AdminSubmitButton>Registrar pago</AdminSubmitButton></div>
  </>;
}

export function SalaryPaymentForm({ action, users, userId, periodo, fecha, seccion }: SalaryPaymentFormProps) {
  const [state, formAction] = useActionState(action, initialAdminFormState);
  const [selectedUserId, setSelectedUserId] = useState(userId ?? users[0]?.id ?? "");
  const today = fecha ?? new Date().toISOString().slice(0, 10);
  const [mes, setMes] = useState(periodo ?? today.slice(0, 7));
  return (
    <form className="admin-form-grid sueldo-form" action={formAction}>
      <AdminFormAlert state={state} />
      {seccion && <OrigenDelFormulario seccion={seccion} />}
      <label className="span-2">Persona
        <select name="userId" required value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)}>
          {users.map((user) => <option key={user.id} value={user.id}>{userLabel(user)}</option>)}
        </select>
      </label>
      <TemporalField label="Mes salarial" name="salaryPeriod" kind="month" value={mes} onValueChange={setMes} required />
      <TemporalField label="Fecha de pago" name="occurredAt" kind="date" defaultValue={today} required />
      {selectedUserId && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) &&
        <DatosDelPago key={`${selectedUserId}/${mes}`} userId={selectedUserId} mes={mes} />}
    </form>
  );
}
