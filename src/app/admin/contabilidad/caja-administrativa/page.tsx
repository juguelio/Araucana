import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import { Paginador } from "@/components/admin-list/paginador";
import { NavegacionContable } from "../navegacion";
import { vueltaDesdeCaja } from "@/lib/accounting/secciones";
import { cierreDelMes, estaCerrado } from "@/lib/accounting/cierre";
import { createMonthPeriod, enHoraArgentina } from "@/lib/accounting/period";
import { mesVecino } from "@/lib/accounting/sueldos";
import { leerPagina, rangoDePagina } from "@/lib/admin/list-order";
import { getCurrentAccountingReaderOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { MovimientoForm } from "../caja/movimiento-form";
import { rutaCajaAdministrativa } from "../caja/periodo";
import { cantidad, formatearImportes, Icono } from "../caja/presentacion";
import { SelectorPeriodo } from "../selector-periodo";
import s from "../caja/caja.module.css";

export const metadata = { title: "Caja administrativa · Contabilidad" };
const fechaHora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export default async function CajaAdministrativa({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getCurrentAccountingReaderOrRedirect();
  const params = await searchParams;
  const hoy = argentinaDateKey();
  const mesActual = hoy.slice(0, 7);
  const mes = typeof params.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : mesActual;
  const moneda = params.moneda === "USD" ? "USD" : "ARS";
  const { from, to, label } = enHoraArgentina(createMonthPeriod(mes));
  const tipo = params.tipo === "ingresos" || params.tipo === "egresos" ? params.tipo : "";
  const buscar = typeof params.q === "string" ? params.q.trim().slice(0, 250) : "";
  const origen = typeof params.origen === "string" && params.origen.length <= 4096 ? params.origen : "";
  const vuelta = vueltaDesdeCaja(origen, mes);
  const filtros = { moneda, ...(origen && { origen }), ...(tipo && { tipo }), ...(buscar && { q: buscar }) };
  const href = (cambios: Record<string, string> = {}) => {
    const query = new URLSearchParams({ month: mes, ...filtros, ...cambios });
    for (const [clave, valor] of [...query]) if (!valor) query.delete(clave);
    return rutaCajaAdministrativa + "?" + query;
  };
  const caja = { register: "ADMINISTRATION", currency: moneda } as const;
  const where = { ...caja, createdAt: { gte: from, lt: to } };
  const filtroDeTipo = tipo === "ingresos" ? { amountCents: { gt: 0 } } : tipo === "egresos" ? { amountCents: { lt: 0 } } : {};
  const texto = { contains: buscar, mode: "insensitive" as const };
  const historial = { ...where, ...filtroDeTipo, ...(buscar && { OR: [{ reason: texto }, { actorName: texto }] }) };
  const [cierre, datos] = await Promise.all([
    cierreDelMes(mes),
    prisma.$transaction(async tx => {
      const anterior = await tx.cashMovement.aggregate({ where: { ...caja, createdAt: { lt: from } }, _sum: { amountCents: true } });
      const entradas = await tx.cashMovement.aggregate({ where: { ...where, amountCents: { gt: 0 } }, _sum: { amountCents: true }, _count: true });
      const salidas = await tx.cashMovement.aggregate({ where: { ...where, amountCents: { lt: 0 } }, _sum: { amountCents: true }, _count: true });
      const total = buscar ? await tx.cashMovement.count({ where: historial }) :
        tipo === "ingresos" ? entradas._count : tipo === "egresos" ? salidas._count : entradas._count + salidas._count;
      const rango = rangoDePagina(total, leerPagina(params.pagina), 25);
      const filas = await tx.cashMovement.findMany({ where: historial, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: rango.skip, take: 25 });
      return { anterior: anterior._sum.amountCents ?? 0, entradas, salidas, rango, filas };
    }, { isolationLevel: "RepeatableRead" })
  ]);
  const { anterior, entradas, salidas, rango, filas } = datos;
  const ingresos = entradas._sum.amountCents ?? 0;
  const egresos = Math.abs(salidas._sum.amountCents ?? 0);
  const plata = formatearImportes(moneda);
  const cerrado = estaCerrado(cierre);
  return <AdminShell role={actor.role} eyebrow="Contabilidad" title="Caja administrativa" action={
    <Link className={s.retorno} href={vuelta.href}><Icono nombre="volver" />Volver a {vuelta.etiqueta}</Link>
  }>
    <NavegacionContable seccion="caja" mes={mes} origen={origen} />
    <div className={s.caja}>
      <div className={s.barraAdministrativa}>
        <SelectorPeriodo valor={mes} etiqueta={label} base={rutaCajaAdministrativa} filtros={new URLSearchParams(filtros).toString()}
          anterior={href({ month: mesVecino(mes, -1) })} siguiente={href({ month: mesVecino(mes, 1) })}
          actual={mes !== mesActual ? href({ month: mesActual }) : undefined} />
        <nav className={s.divisas} aria-label="Moneda de caja">
          {(["ARS", "USD"] as const).map(m => <Link key={m} href={href({ moneda: m })} aria-current={m === moneda ? "page" : undefined}>{m}</Link>)}
        </nav>
      </div>
      <section className={s.resumen} aria-label={"Efectivo administrativo en " + moneda}>
        <div className={s.saldoAdministrativo}><span><Icono nombre="caja" />Saldo acumulado · {moneda}</span>
          <strong>{plata(anterior + ingresos - egresos)}</strong><small>Al inicio del mes {plata(anterior)}</small></div>
        <div className={s.entrada} data-seleccionado={tipo === "ingresos" || undefined}>
          <span><Icono nombre="entrada" />Ingresos del mes</span>
          <strong><Link href={href({ tipo: "ingresos", q: "" }) + "#historial"} aria-label="Ver ingresos del mes">{plata(ingresos)}</Link></strong>
          <small>{cantidad(entradas._count, "ingreso")} <Icono nombre="siguiente" /></small>
        </div>
        <div className={s.salida} data-seleccionado={tipo === "egresos" || undefined}>
          <span><Icono nombre="salida" />Egresos del mes</span>
          <strong><Link href={href({ tipo: "egresos", q: "" }) + "#historial"} aria-label="Ver egresos del mes">{plata(egresos)}</Link></strong>
          <small>{cantidad(salidas._count, "egreso")} <Icono nombre="siguiente" /></small>
        </div>
      </section>
      <section id="historial" className={s.panel + " " + s.libro} aria-labelledby="movimientos-administrativos">
        <header className={s.cabecera}>
          <div><h2 id="movimientos-administrativos">{tipo === "ingresos" ? "Ingresos de efectivo" : tipo === "egresos" ? "Egresos de efectivo" : "Movimientos de efectivo"}</h2>
            <p>Caja compartida de Quique, Vale y Kevin.</p></div>
          {mes === mesActual && !cerrado && isAdminRole(actor.role) && <MovimientoForm fecha={hoy} moneda={moneda} />}
        </header>
        {cerrado && <p className={s.nota}>Mes cerrado.</p>}
        <form className={s.buscarLibro} method="get" action={rutaCajaAdministrativa + "#historial"} role="search" aria-label="Buscar en caja administrativa">
          <input type="hidden" name="month" value={mes} /><input type="hidden" name="moneda" value={moneda} />
          {origen && <input type="hidden" name="origen" value={origen} />}
          {tipo && <input type="hidden" name="tipo" value={tipo} />}
          <input key={buscar} aria-label="Motivo o responsable" name="q" type="search" defaultValue={buscar} maxLength={250} placeholder="Buscar motivo o responsable" />
          <button type="submit" className="ghost-button">Buscar</button>
          {(tipo || buscar) && <Link href={href({ tipo: "", q: "" }) + "#historial"}>Ver todos</Link>}
        </form>
        {filas.length ? <table className={s.lista} aria-labelledby="movimientos-administrativos">
          <thead><tr><th scope="col">Motivo</th><th scope="col">Fecha y hora</th><th scope="col">Registrado por</th><th scope="col">Importe · {moneda}</th></tr></thead>
          <tbody><FilasContinuas pagina={rango.page}>{filas.map(f => <tr key={f.id}>
            <th scope="row">{f.reason}</th><td data-label="Fecha y hora"><time dateTime={f.createdAt.toISOString()}>{fechaHora.format(f.createdAt)}</time></td>
            <td data-label="Registrado por">{f.actorName}</td><td data-tipo={f.amountCents > 0 ? "Ingreso" : "Egreso"}>{f.amountCents > 0 ? "+" : ""}{plata(f.amountCents)}</td>
          </tr>)}</FilasContinuas></tbody>
        </table> : <p className={s.vacio}>{tipo || buscar ? "Sin coincidencias para estos filtros" : "Sin movimientos"} en {moneda} durante {label.toLowerCase()}.</p>}
        <Paginador {...rango} hrefPagina={p => href({ pagina: String(p) })} etiqueta="movimientos de caja" />
      </section>
    </div>
  </AdminShell>;
}
