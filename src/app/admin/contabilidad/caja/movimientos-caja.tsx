import type { DatosCaja } from "./data";
import { cantidad, formatearImportes, Icono } from "./presentacion";
import s from "./caja.module.css";

const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function MovimientosCaja({ filas, moneda }: { filas: DatosCaja["movimientosCaja"]; moneda: string }) {
  const plata = formatearImportes(moneda);
  const neto = filas.reduce((total, m) => total + m.amountCents, 0);
  return <details className={s.manual}>
    <summary>
      <span className={s.simbolo}><Icono nombre="caja" /></span>
      <span>Caja<small>{cantidad(filas.length, "movimiento")}</small></span>
      <strong>Neto {plata(neto)}</strong><Icono nombre="desplegar" />
    </summary>
    <p className={s.nota}>Movimientos de efectivo en {moneda}. No se incluyen en el total cobrado por servicios.</p>
    {filas.map(m => <div key={m.id} className={s.registro}>
      <time dateTime={m.createdAt.toISOString()}>{hora.format(m.createdAt)}</time>
      <span>{m.actorName}</span><span>{m.reason}</span>
      <strong data-tipo={m.amountCents > 0 ? "Ingreso" : "Egreso"}>
        {m.amountCents > 0 ? "Ingreso +" : "Egreso "}{plata(m.amountCents)}
      </strong>
    </div>)}
  </details>;
}
