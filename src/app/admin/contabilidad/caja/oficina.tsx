import { MovimientosCaja } from "./movimientos-caja";
import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import type { AppRole } from "@/lib/auth/roles";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { Paginador } from "@/components/admin-list/paginador";
import { MEDIO_LABELS } from "@/lib/accounting/caja";
import { paginar } from "@/lib/admin/list-order";
import { datosCaja } from "./data";
import { FechaCaja } from "./fecha-caja";
import { enlaceCaja, periodoCaja, type Seleccion } from "./periodo";
import { formatearImportes, Icono } from "./presentacion";
import { TurnosCaja } from "./turnos";
import s from "./caja.module.css";

export async function CajaOficina({ user, rango, hoy, moneda, pagina }: {
  user: { id: string; role: AppRole }; rango: ReturnType<typeof periodoCaja>; hoy: string; moneda: string; pagina: number;
}) {
  const { resumen, monedas, efectivo, movimientosCaja } = await datosCaja(rango.periodo, moneda, { detalle: true, conCobradores: false, actor: user });
  const seleccion: Seleccion = { vista: "servicios", moneda: resumen.moneda };
  const plata = formatearImportes(resumen.moneda);
  const cobros = paginar(resumen.movimientos.filter(m => m.tipo === "cobro"), pagina, 20);
  return <AdminShell role={user.role} eyebrow="Oficina" title="Caja" action={<>
    <Link className="ghost-button" href="/admin/reservas">Cobrar una reserva</Link>
    <Link className="ghost-button" href="/admin/viajes-especiales">Cobrar un viaje especial</Link>
  </>}>
    <div className={s.caja}>
      <div className={s.barraFecha}>
        <nav className={s.calendario} aria-label="Día de caja">
          <Link href={enlaceCaja(rango.anterior, seleccion)} aria-label="Día anterior"><Icono nombre="anterior" /></Link>
          <FechaCaja fecha={rango.fecha} texto={rango.texto} seleccion={seleccion} />
          <Link href={enlaceCaja(rango.siguiente, seleccion)} aria-label="Día siguiente"><Icono nombre="siguiente" /></Link>
        </nav>
        {!rango.actual && <Link className={s.hoy} href={enlaceCaja(hoy, seleccion)}>Hoy</Link>}
        {monedas.length > 1 && <nav className={s.monedas} aria-label="Moneda">{monedas.map(m =>
          <Link key={m} aria-current={m === resumen.moneda ? "page" : undefined} href={enlaceCaja(rango.fecha, { ...seleccion, moneda: m })}>{m}</Link>
        )}</nav>}
      </div>
      <TurnosCaja user={user} fecha={rango.fecha} hoy={hoy} efectivo={efectivo} />
      <section className={s.panel} aria-label="Resumen de caja">
        <header className={s.cabecera}><h2>Movimientos del día</h2><span>{resumen.moneda}</span></header>
        <table className={s.arqueo}><thead><tr><th scope="col">Medio</th><th scope="col">Ingresos</th><th scope="col">Egresos</th><th scope="col">Saldo</th></tr></thead>
          <tbody>{resumen.filas.map(f => <tr key={f.medio}><th scope="row">{f.label}</th><td data-label="Ingresos">{plata(f.ingresosCents)}</td><td data-label="Egresos">{plata(f.egresosCents)}</td><td data-label="Saldo">{plata(f.saldoCents)}</td></tr>)}</tbody>
          <tfoot><tr><th scope="row">Total</th><td data-label="Ingresos">{plata(resumen.saldoArqueo.ingresosCents)}</td><td data-label="Egresos">{plata(resumen.saldoArqueo.egresosCents)}</td><td data-label="Saldo">{plata(resumen.saldoArqueo.saldoCents)}</td></tr></tfoot>
        </table>
      </section>
      <section className={s.panel} aria-label="Movimientos de efectivo">
        <MovimientosCaja filas={movimientosCaja} administrar moneda={resumen.moneda} />
      </section>
      <section className={s.panel} aria-label="Cobros registrados">
        <header className={s.cabecera}><h2>Cobros registrados</h2><span>{resumen.moneda}</span></header>
        {cobros.total ? <table className={s.lista}><thead><tr><th>Hora</th><th>Operación</th><th>Medio</th><th>Importe</th></tr></thead>
          <tbody><FilasContinuas pagina={cobros.page}>{cobros.items.map(m => <tr key={m.id}><td data-label="Hora">{m.hora || "—"}</td><th scope="row">
            {m.href ? <Link href={m.href}>{m.concepto}</Link> : m.concepto}<small>{m.referencia}</small>
          </th><td data-label="Medio">{MEDIO_LABELS[m.medio] ?? m.medio}</td><td>{plata(m.importe)}</td></tr>)}</FilasContinuas></tbody>
        </table> : <p className={s.vacio}>Sin cobros registrados para este día.</p>}
        <Paginador {...cobros} etiqueta="cobros" hrefPagina={pagina => enlaceCaja(rango.fecha, { ...seleccion, pagina })} />
      </section>
    </div>
  </AdminShell>;
}