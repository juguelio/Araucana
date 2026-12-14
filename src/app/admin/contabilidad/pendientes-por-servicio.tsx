import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import { Icono } from "./caja/presentacion";
import { Paginador } from "@/components/admin-list/paginador";
import { leerPagina, paginar } from "@/lib/admin/list-order";
import { pendientesDelMes, serviciosDeCobro, sumarPendientes, type ServicioDeCobro } from "@/lib/accounting/pendientes-de-cobro";
import type { AccountingPeriod } from "@/lib/accounting/types";
import { plata } from "../clientes/corporativos/formato";

export async function PendientesPorServicio({ periodo, seleccionado, pagina, soloLectura }: {
  periodo: AccountingPeriod; seleccionado?: string; pagina?: string; soloLectura: boolean;
}) {
  const pendientes = await pendientesDelMes(periodo);
  const servicios = Object.keys(serviciosDeCobro) as ServicioDeCobro[];
  const abierto = servicios.find((s) => s === seleccionado);
  const listado = paginar(pendientes.filter((p) => p.servicio === abierto), leerPagina(pagina), 12);
  const mes = periodo.from.toISOString().slice(0, 7);
  const href = (s?: ServicioDeCobro, n = 1) => `/admin/contabilidad?${new URLSearchParams({
    month: mes, ...(s ? { pendientes: s } : {}), ...(n > 1 ? { paginaCobros: String(n) } : {})
  })}#pendientes-de-cobro`;
  const mostrarSaldo = (valores: ReturnType<typeof sumarPendientes>) =>
    valores.map(([moneda, importe]) => plata(importe, moneda)).join(" · ");
  const total = mostrarSaldo(sumarPendientes(pendientes));
  return <section className="plain-card admin-section cont-por-cobrar" id="pendientes-de-cobro" aria-labelledby="titulo-por-cobrar">
    <header className="cont-seccion-cabeza">
      <div><h2 id="titulo-por-cobrar">Pendiente de cobro por servicio</h2>
        <p className="muted">Saldo actual de los servicios con salida en {periodo.label.toLowerCase()}, descontando los pagos registrados.</p></div>
      {total && <strong>Total pendiente · {total}</strong>}
    </header>
    {pendientes.length === 0 ? <p className="cont-sin-deudas"><Icono nombre="listo" />Todos los servicios están al día.</p> :
      <div className="cont-servicios-cobro">{servicios.map(s => {
        const filas = pendientes.filter(p => p.servicio === s);
        if (!filas.length) return null;
        const revisar = filas.filter(p => p.saldo === null).length;
        return <Link key={s} href={href(s === abierto ? undefined : s)} aria-expanded={s === abierto} aria-controls={s === abierto ? "detalle-pendientes" : undefined}>
          <Icono nombre={s === "chapelco" ? "excursiones" : s} />
          <span><strong>{serviciosDeCobro[s]}</strong><small>{filas.length} {filas.length === 1 ? "pendiente" : "pendientes"}{revisar > 0 && ` · ${revisar} a revisar`}</small></span>
          <b>{mostrarSaldo(sumarPendientes(filas)) || "A determinar"}</b><Icono nombre="desplegar" />
        </Link>;
      })}</div>}
    {abierto && <div id="detalle-pendientes" className="cont-detalle-deuda"><header className="cont-seccion-cabeza">
      <h3>{serviciosDeCobro[abierto]} · {listado.total} pendientes</h3><Link className="table-link" href={href()}>Cerrar detalle</Link></header>
      <ul className="cont-deudas"><FilasContinuas pagina={listado.page}>{listado.items.map((p, i) => {
        const filtros = new URLSearchParams({ month: mes, pendientes: abierto });
        if (listado.page > 1) filtros.set("paginaCobros", String(listado.page));
        const contexto = p.accionReserva ? `?cobros=${encodeURIComponent(filtros.toString())}` : "";
        return <li key={p.href + p.nombre + i}>
        <div>{soloLectura && p.servicio !== "especiales" ? p.nombre : <Link href={p.href + contexto}>{p.nombre}</Link>}<small className="muted">{p.fecha.split("-").reverse().join("/")}</small></div>
        <span className="cont-num">{p.saldo == null ? "Importe a revisar" : plata(p.saldo, p.moneda)}</span>
        {!soloLectura && p.accionReserva && <div className="cont-acciones-reserva">
          <Link className="table-link" href={p.href + "/editar" + contexto}>Editar reserva</Link>
          {p.accionReserva === "cobrar" && <Link className="table-link" href={p.href + "/pago" + contexto}>Registrar pago</Link>}
          {p.accionReserva === "revisar" && <Link className="table-link" href={p.href + contexto + "#revisar-pago"}>Revisar comprobante</Link>}
        </div>}
      </li>})}</FilasContinuas></ul>
      <Paginador page={listado.page} total={listado.total} totalPages={listado.totalPages} desde={listado.desde} hasta={listado.hasta}
        etiqueta="pendientes de cobro" hrefPagina={(n) => href(abierto, n)}/>
    </div>}
  </section>;
}
