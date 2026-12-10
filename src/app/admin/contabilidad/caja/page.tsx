import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentAccountingReaderOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { SIN_MEDIO } from "@/lib/accounting/caja";
import { medios } from "@/lib/accounting/caja-detalle";
import { leerPagina } from "@/lib/admin/list-order";
import { datosCaja } from "./data";
import { Actividad, Arqueo, Matriz } from "./desglose";
import { Detalle, DetalleActividad } from "./detalle";
import { FechaCaja } from "./fecha-caja";
import { VuelosCaja } from "./vuelos";
import { cantidad, formatearImportes, Icono, type Enlace } from "./presentacion";
import { enlaceCaja, periodoCaja, periodos, vistas, type PeriodoCaja, type VistaCaja } from "./periodo";
import s from "./caja.module.css";

export const metadata = { title: "Caja · Contabilidad" };

export default async function CajaPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getCurrentAccountingReaderOrRedirect();
  const query = await searchParams;
  const valor = (clave: string) => typeof query[clave] === "string" ? query[clave] : "";
  const hoy = argentinaDateKey();
  const rango = periodoCaja({ periodo: valor("periodo"), fecha: valor("fecha"), month: valor("month") }, hoy);
  const { tipo, fecha, periodo } = rango;
  const vista: VistaCaja = query.vista === "choferes" || query.vista === "medios" ? query.vista : "servicios";
  const grupo = valor("grupo");
  const pagina = leerPagina(query.pagina);
  const actividad = vista === "servicios" && (grupo === "concesiones" || grupo === "excursiones");
  const vuelos = vista === "servicios" && grupo === "aeropuerto";
  const medio = medios.find(m => m === query.medio) ?? "";
  const vuelo = valor("vuelo");
  const pago = medios.find(m => m === query.pago && (!medio || m === medio));
  const detalle = !!grupo && !actividad && (!vuelos || !!(vuelo && pago));
  const datos = await datosCaja(periodo, valor("moneda"), { detalle, conCobradores: vista === "choferes" || (detalle && grupo !== "confirmadas") });
  const { resumen, monedas } = datos;
  const { saldo, moneda, total, cantidadEgresos, confirmadas } = resumen;
  const plata = formatearImportes(moneda);
  const seleccion = { vista, moneda, ...(vuelos && { grupo, medio }) };
  const enlace: Enlace = (cambios = {}, ancla = "desglose") =>
    enlaceCaja(tipo, fecha, { vista, moneda, ...cambios }) + "#" + encodeURIComponent(ancla);
  const titulo = vista === "medios" ? "Arqueo por medio de pago" : vista === "choferes" ? "Cobros por chofer" : "Cobros por servicio";
  const sinDatos = !resumen.movimientos.length && !confirmadas.length;
  const props = { resumen, enlace, plata };

  return <AdminShell role={actor.role} eyebrow="Contabilidad" title="Caja" action={
    <Link className={s.retorno} href={`/admin/contabilidad?month=${rango.mes}`}><Icono nombre="volver" /> Volver a Contabilidad</Link>}>
    <div className={s.caja}>
      <div className={s.barraFecha}>
        <nav className={s.calendario} aria-label="Navegación del período">
          <Link href={enlaceCaja(tipo, rango.anterior, seleccion)} scroll={false} aria-label="Período anterior"><Icono nombre="anterior" /></Link>
          <FechaCaja fecha={fecha} tipo={tipo} texto={rango.texto} seleccion={seleccion} />
          <Link href={enlaceCaja(tipo, rango.siguiente, seleccion)} scroll={false} aria-label="Período siguiente"><Icono nombre="siguiente" /></Link>
        </nav>
        {!rango.actual && <Link className={s.hoy} href={enlaceCaja(tipo, hoy, seleccion)} scroll={false}>
          {tipo === "mes" ? "Este mes" : tipo === "semana" ? "Esta semana" : "Hoy"}
        </Link>}
        <nav className={s.selector} aria-label="Período de caja">
          {(Object.keys(periodos) as PeriodoCaja[]).map(p => <Link key={p} href={enlaceCaja(p, fecha, seleccion)}
            aria-current={p === tipo ? "page" : undefined} scroll={false} prefetch={false}>{periodos[p]}</Link>)}
        </nav>
      </div>

      <section className={s.resumen} aria-label={`Resumen de caja en ${moneda}`}>
        <div className={s.neto}>
          <span><Icono nombre="caja" />Saldo de caja <b>{moneda}</b></span>
          <strong>{plata(saldo.saldoCents)}</strong>
          <small>{cantidad(resumen.movimientos.length, "movimiento")}</small>
        </div>
        <div className={s.entrada}>
          <span><Icono nombre="entrada" />Cobrado</span>
          <strong>{plata(saldo.ingresosCents)}</strong>
          <small>{cantidad(total.cantidad, "cobro")}</small>
        </div>
        <div className={s.salida}>
          <span><Icono nombre="salida" />Egresos</span>
          <strong>{plata(saldo.egresosCents)}</strong>
          <small>{cantidad(cantidadEgresos, "egreso")}</small>
        </div>
      </section>

      {monedas.length > 1 && <nav className={s.monedas} aria-label="Moneda">
        Ver en {monedas.map(m => <Link key={m} href={enlaceCaja(tipo, fecha, { ...seleccion, moneda: m })}
          aria-current={m === moneda ? "page" : undefined} prefetch={false} scroll={false}>{m}</Link>)}
      </nav>}
      <div className={s.avisos}>
        {saldo.movimientosSinMedio > 0 && <Link href={enlace({ vista: "medios", grupo: SIN_MEDIO })} prefetch={false}>
          <Icono nombre="aviso" />{cantidad(saldo.movimientosSinMedio, "movimiento")} sin medio registrado<Icono nombre="siguiente" />
        </Link>}
        {!!confirmadas.length && <Link href={enlace({ vista: "servicios", grupo: "confirmadas" })} prefetch={false}>
          <Icono nombre="detalle" />{cantidad(confirmadas.length, "reserva confirmada", "reservas confirmadas")} sin cobro · {plata(resumen.importeConfirmado)}<Icono nombre="siguiente" />
        </Link>}
      </div>
      <nav id="desglose" className={s.vistas} aria-label="Desglose de caja">
        {(Object.keys(vistas) as VistaCaja[]).map(v => <Link key={v} aria-current={vista === v ? "page" : undefined}
          href={enlaceCaja(tipo, fecha, { vista: v, moneda })} prefetch={false} scroll={false}>{vistas[v]}</Link>)}
      </nav>
      <section className={s.panel} aria-label={vuelos ? "Aeropuerto por vuelo" : titulo}>
        {vuelos ? <VuelosCaja {...props} periodo={periodo} medio={medio} vuelo={vuelo} pago={pago}
          pagina={pagina} abrirFichas={isAdminRole(actor.role)} />
          : actividad ? <DetalleActividad grupo={grupo} periodo={periodo} datos={datos} pagina={pagina} enlace={enlace} plata={plata} />
          : grupo ? <Detalle {...props} vista={vista} grupo={grupo} medio={medio} pagina={pagina} abrirFichas={isAdminRole(actor.role)} />
          : <>
            <header className={s.cabecera}><h2>{titulo}</h2><span>Importes en {moneda}</span></header>
            {sinDatos && vista === "servicios" && <p className={s.vacio}>Sin movimientos en este período.</p>}
            {vista === "medios" ? <Arqueo {...props} /> : <Matriz {...props} choferes={vista === "choferes"} />}
          </>}
      </section>
      {vista === "servicios" && !grupo && <Actividad datos={datos} enlace={enlace} plata={plata} />}
      <p className={s.criterio}>El saldo incluye pagos aprobados, señas y cobros de viajes especiales, menos los egresos vigentes.
        {!!confirmadas.length && <> El saldo contable con las reservas confirmadas sin pago es {plata(saldo.saldoCents + resumen.importeConfirmado)}.</>}
      </p>
    </div>
  </AdminShell>;
}
