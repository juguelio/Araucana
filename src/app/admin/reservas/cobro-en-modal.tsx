"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { MonedaDelCobro } from "@/components/moneda-del-cobro";
import { FormaDePagoCampo } from "@/components/forma-de-pago-campo";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import { initialAdminFormState } from "../form-state";
import { manageReservationAction } from "./actions";
import { registerAirportPaymentAction } from "./[code]/pago/actions";
import { buscarParaCobro, type ReservaParaCobro } from "./buscar-para-cobro";
import { CampoComprobante } from "./campo-comprobante";

function ReservaElegida({ row }: { row: ReservaParaCobro }) {
  return <span><strong>{row.passenger}</strong><small>{row.shortCode}{row.flightNumber && " · " + row.flightNumber} · {formatPrice(row.totalCents, row.currency)}</small></span>;
}

export function CobroEnModal({ base, permiteAgrupar, otroTramo, listQuery, validar }: {
  base: ReservaParaCobro; permiteAgrupar: boolean; otroTramo?: string; listQuery: string; validar?: ReactNode;
}) {
  const [otras, setOtras] = useState<ReservaParaCobro[]>([]);
  const [busqueda, setBusqueda] = useState(otroTramo ?? "");
  const [resultado, setResultado] = useState<{ term: string; rows: ReservaParaCobro[]; error?: boolean }>();
  const [error, setError] = useState("");
  const [pending, startPayment] = useTransition();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const term = busqueda.trim();
  const grupo = otras.length > 0;
  const seleccion = [base, ...otras];
  const total = seleccion.reduce((sum, row) => sum + row.totalCents, 0);
  const tieneArchivo = grupo && seleccion.some(r => r.hasReceipt);
  useEffect(() => {
    if (!permiteAgrupar || term.length < 2) return;
    let vigente = true;
    const timer = setTimeout(async () => {
      try {
        const rows = await buscarParaCobro(term, base.currency, [base.code, ...otras.map(r => r.code)]);
        if (vigente) setResultado({ term, rows });
      } catch {
        if (vigente) setResultado({ term, rows: [], error: true });
      }
    }, 200);
    return () => { vigente = false; clearTimeout(timer); };
  }, [term, base.code, base.currency, permiteAgrupar, otras]);

  function agregar(row: ReservaParaCobro) {
    setOtras(prev => prev.some(r => r.code === row.code) ? prev : [...prev, row]);
    setBusqueda("");
    setResultado(undefined);
    setError("");
    input.current?.focus();
  }

  function quitar(code: string) {
    setOtras(prev => prev.filter(row => row.code !== code));
    setResultado(undefined);
    setError("");
  }

  return <>
    {permiteAgrupar && <section className="cobro-seleccion">
      <label htmlFor={inputId}>Agregar reservas a este pago</label>
      <input ref={input} id={inputId} type="search" value={busqueda} maxLength={100} placeholder="Nombre, apellido o código de reserva"
        autoComplete="off" disabled={pending} onChange={e => { setBusqueda(e.target.value); setResultado(undefined); }} />
      {otroTramo && term === otroTramo && <small>Otro tramo de la ida y vuelta · agregalo si lo cubre este pago.</small>}
      {term.length >= 2 && (resultado?.term !== term ? <small role="status">Buscando reservas…</small>
        : resultado.rows.length ? <ul className="cobro-resultados" aria-label="Resultados de la búsqueda">{resultado.rows.map(row =>
          <li key={row.code}><ReservaElegida row={row} /><button type="button" className="ghost-button" disabled={pending}
            aria-label={"Agregar reserva " + row.shortCode} title="Agregar reserva" onClick={() => agregar(row)}>+</button></li>
        )}</ul> : <small role="status">{resultado.error ? "Falló la búsqueda. Volvé a escribir el nombre o código." : "Sin reservas pendientes que coincidan en " + base.currency + "."}</small>)}
      {grupo && <><ul aria-label="Reservas incluidas en el pago">{seleccion.map((row, index) =>
        <li key={row.code}><ReservaElegida row={row} />{index > 0 && <button type="button" className="ghost-button" disabled={pending}
          aria-label={"Quitar reserva " + row.shortCode} onClick={() => quitar(row.code)}>Quitar</button>}</li>
      )}</ul><strong aria-live="polite">Total de {seleccion.length} reservas · {formatPrice(total, base.currency)}</strong></>}
    </section>}
    {!grupo && validar ? validar : <form className="reservas-modal-form reservas-registro-pago" onSubmit={event => {
      event.preventDefault();
      if (pending) return;
      const data = new FormData(event.currentTarget);
      setError("");
      startPayment(async () => {
        if (grupo) {
          const quote = seleccion.map(({ code, totalCents, currency }) => ({ code, totalCents, currency }));
          const result = await registerAirportPaymentAction(quote, undefined, initialAdminFormState, data, listQuery);
          setError(result.message);
        } else {
          await manageReservationAction(data);
        }
      });
    }}>
      <input type="hidden" name="code" value={base.code} />
      <input type="hidden" name="listQuery" value={listQuery} />
      <input type="hidden" name="operation" value="payment" />
      <input type="hidden" name="expectedTotalCents" value={base.totalCents} />
      <div className="reservas-registro-campos">
        {!grupo && <MonedaDelCobro currency={base.currency} />}
        {grupo ? <strong className="cobro-metodo">Transferencia bancaria · {base.currency}</strong> : <FormaDePagoCampo tarjetas />}
        <label>Referencia (opcional)<input name="reference" maxLength={120} placeholder="Ej. número de operación" /></label>
        <CampoComprobante label="Comprobante (opcional)" disabled={tieneArchivo} />
        {tieneArchivo && <small>Este pago usa el comprobante ya cargado en una de las reservas.</small>}
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="reservas-registro-enviar"><small>Registrá el pago cuando hayas recibido el total.</small>
        <button className="button" type="submit" disabled={pending}>{pending ? "Registrando…" : grupo ? "Registrar pago de " + seleccion.length + " reservas" : "Registrar pago"}</button>
      </div>
    </form>}
  </>;
}
