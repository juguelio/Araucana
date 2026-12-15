"use client";

import { useId, useState } from "react";
import { MovimientoForm } from "./movimiento-form";
import type { DatosCaja } from "./data";
import { cantidad, formatearImportes, Icono } from "./presentacion";
import s from "./caja.module.css";

const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function MovimientosCaja({ filas, moneda, columnas, administrar = false }: {
  filas: DatosCaja["movimientosCaja"]; moneda: string; columnas?: string[]; administrar?: boolean;
}) {
  const [abierto, mostrar] = useState(false);
  const id = useId();
  const plata = formatearImportes(moneda);
  const neto = filas.reduce((total, m) => total + m.amountCents, 0);
  const nombre = <>
    <span className={s.simbolo}><Icono nombre="caja" /></span>
    <span>Caja<small>{cantidad(filas.length, "movimiento")}</small></span>
  </>;
  const detalle = <div className={s.detalleManual}>
    <p className={s.nota}>Movimientos de efectivo en {moneda}. No se incluyen en el total cobrado por servicios.</p>
    {filas.map(m => <div key={m.id} className={s.registro}>
      <time dateTime={m.createdAt.toISOString()}>{hora.format(m.createdAt)}</time>
      <span>{m.actorName}</span><span>{m.reason}</span>
      <strong data-tipo={m.amountCents > 0 ? "Ingreso" : "Egreso"}>
        {m.amountCents > 0 ? "Ingreso +" : "Egreso "}{plata(m.amountCents)}
      </strong>
      {administrar && m.editable && <MovimientoForm movimiento={m} />}
    </div>)}
  </div>;
  if (!columnas) return <details className={s.manual}>
    <summary>{nombre}<strong>Efectivo {plata(neto)}</strong><Icono nombre="desplegar" /></summary>
    {detalle}
  </details>;
  return <>
    <tr data-expandido={abierto || undefined}>
      <th scope="row">
        <button type="button" className={s.abrirCaja} aria-expanded={abierto} aria-controls={abierto ? id : undefined}
          onClick={() => mostrar(!abierto)}>{nombre}<Icono nombre="desplegar" /></button>
      </th>
      {columnas.map(medio => medio === "CASH" ? <td key={medio}>
        <span className={s.etiqueta}><i data-medio="CASH" />Efectivo</span>
        <strong data-tipo={neto < 0 ? "Egreso" : neto > 0 ? "Ingreso" : undefined}>{plata(neto)}</strong>
      </td> : <td key={medio} data-vacio>—</td>)}
      <td className={s.ultimo} data-vacio>—</td>
    </tr>
    {abierto && <tr className={s.filaDesplegada}>
      <td colSpan={columnas.length + 2}><div id={id} className={s.desplegado}>{detalle}</div></td>
    </tr>}
  </>;
}