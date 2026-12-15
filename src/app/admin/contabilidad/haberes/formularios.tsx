"use client";

import { useActionState, useState } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { balanceHaberes, canales, camposImporte, importeOpcional, type DestinoBpn, type ImportesHaberes, type Registrado } from "@/lib/accounting/haberes";
import { formatearImportes } from "../caja/presentacion";
import { initialAdminFormState } from "../../form-state";
import { AdminFormAlert, AdminSubmitButton } from "../../form-ui";
import { guardarRecibo, prepararLote } from "./actions";
import s from "./haberes.module.css";

type Campo = keyof ImportesHaberes;
const claves = Object.keys(camposImporte) as Campo[];
const medios = Object.keys(canales) as (keyof typeof canales)[];
const editable = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export function ReciboForm({ month, currency, employeeId, nombre, actual, previo, destino }: {
  month: string; currency: string; employeeId: string; nombre: string; actual: Registrado;
  previo?: ImportesHaberes & { revision: number }; destino: DestinoBpn
}) {
  const [state, action] = useActionState(guardarRecibo, initialAdminFormState);
  const [inputs, setInputs] = useState(() => Object.fromEntries(claves.map(k => [k, previo && (previo[k] || k === "receiptCents") ? editable(previo[k]) : ""])));
  const valores = Object.fromEntries(claves.map(k => [k, importeOpcional(inputs[k])])) as Record<Campo, number | null>;
  const valido = claves.every(k => valores[k] !== null);
  const balance = valido ? balanceHaberes({ ...valores as ImportesHaberes, ...actual }) : null;
  const dinero = formatearImportes(currency);
  const [banco, setBanco] = useState(destino);
  function campo(k: Campo) {
    return <label key={k}>{camposImporte[k]}<input name={k} inputMode="decimal" required={k === "receiptCents"} placeholder="0,00"
      value={inputs[k]} onChange={e => setInputs({ ...inputs, [k]: e.target.value })} /></label>;
  }
  return <form action={action} className={s.editor}>
    <h2>Recibo de {nombre}</h2>
    <input type="hidden" name="month" value={month} /><input type="hidden" name="currency" value={currency} />
    <input type="hidden" name="employeeId" value={employeeId} /><input type="hidden" name="revision" value={previo?.revision ?? 0} />
    <input type="hidden" name="advances" value={actual.recordedAdvanceCents} /><input type="hidden" name="payments" value={actual.recordedPaymentCents} />
    <p>Registrado en el período · Adelantos {dinero(actual.recordedAdvanceCents)} · Pagos {dinero(actual.recordedPaymentCents)}</p>
    <div className={s.campos}>{claves.filter(k => !(k in canales)).map(campo)}</div>
    <p className="muted">En «Otros adelantos» cargá sólo los entregados fuera del sistema. Indicá cuánto de los adelantos ya se descontó en el neto del recibo.</p>
    <fieldset><legend>Distribución del saldo · {balance ? dinero(balance.pendiente) : "Revisá los importes"}</legend>
      <div className={s.campos}>{medios.map(campo)}</div>
      {balance && balance.diferencia > 0 && <button type="button" className="ghost-button"
        onClick={() => setInputs({ ...inputs, bpnCents: editable((valores.bpnCents ?? 0) + balance.diferencia) })}>Asignar lo restante a BPN</button>}
      <p role="status">{balance && (balance.diferencia === 0 ? "Distribución completa" : (balance.diferencia > 0 ? "Falta distribuir " : "Distribuido de más ") + dinero(Math.abs(balance.diferencia)))}</p>
    </fieldset>
    <fieldset hidden={!valores.bpnCents}><legend>Destino BPN</legend><div className={s.campos}>
      <label>Titular de la cuenta<input name="destinationName" maxLength={120} value={banco.destinationName} onChange={e => setBanco({ ...banco, destinationName: e.target.value })} /></label>
      <label>CBU de destino<input name="cbu" inputMode="numeric" maxLength={22} value={banco.cbu} onChange={e => setBanco({ ...banco, cbu: e.target.value })} /></label>
      <label>CUIT de destino<input name="cuit" inputMode="numeric" maxLength={11} value={banco.cuit} onChange={e => setBanco({ ...banco, cuit: e.target.value })} /></label>
    </div></fieldset>
    <AdminFormAlert state={state} /><AdminSubmitButton>Guardar recibo</AdminSubmitButton>
  </form>;
}

export function LoteForm({ month, currency, version, referencia, min }: { month: string; currency: string; version: string; referencia: string; min: string }) {
  const [state, action] = useActionState(prepararLote, initialAdminFormState);
  return <form action={action} className={s.editor}>
    {Object.entries({ month, currency, version }).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
    <div className={s.campos}>
      <TemporalField label="Fecha de acreditación" name="fecha" kind="date" min={min} required />
      <label>Referencia bancaria<input name="reference" maxLength={60} defaultValue={referencia} required /></label>
    </div>
    <label className={s.confirmar}><input type="checkbox" name="habil" value="si" required /> Confirmé que la fecha es hábil para el banco.</label>
    <p className="muted">El lote conserva una copia de los recibos BPN incluidos. Podés descargarlo nuevamente. La acreditación se verifica con el resultado del banco.</p>
    <AdminFormAlert state={state} /><AdminSubmitButton>Generar archivo BPN</AdminSubmitButton>
  </form>;
}
