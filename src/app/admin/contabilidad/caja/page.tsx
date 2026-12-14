import { TurnosCaja } from "./turnos";
import { CajaOficina } from "./oficina";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentCashReaderOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { SIN_MEDIO } from "@/lib/accounting/caja";
import { medios } from "@/lib/accounting/caja-detalle";
import { leerPagina } from "@/lib/admin/list-order";
import { datosCaja } from "./data";
import { Actividad, Arqueo, esServicioDesplegable, Matriz } from "./desglose";
import { Detalle, DetalleActividad } from "./detalle";
import { FechaCaja } from "./fecha-caja";
import { VuelosCaja } from "./vuelos";
import { ViajesCaja } from "./viajes";
import { cantidad, formatearImportes, Icono, type Enlace } from "./presentacion";
import { enlaceCaja, periodoCaja, vistas, type VistaCaja } from "./periodo";
import s from "./caja.module.css";

export const metadata = { title: "Caja · Contabilidad" };

export default async function CajaPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getCurrentCashReaderOrRedirect();
  const query = await searchParams;
  const valor = (clave: string) => typeof query[clave] === "string" ? query[clave] : "";
  const hoy = argentinaDateKey();
  const rango = periodoCaja(valor("fecha"), hoy);
  const { fecha, periodo } = rango;
  if (actor.role === "SECRETARY") return <CajaOficina user={actor} rango={rango} hoy={hoy} moneda={valor("moneda")} pagina={leerPagina(query.pagina)} />;
  const vista: VistaCaja = query.vista === "choferes" || query.vista === "medios" ? query.vista : "servicios";
  const grupo = valor("grupo");
  const pagina = leerPagina(query.pagina);
  const actividad = vista === "servicios" && (grupo === "concesiones" || grupo === "excursiones");
  const servicioDesplegado = vista === "servicios" && esServicioDesplegable(grupo) ? grupo : undefined;
  const medio = medios.find(m => m === query.medio) ?? "";
  const vuelo = valor("vuelo");
  const viaje = valor("viaje");
  const pago = medios.find(m => m === query.pago && (!medio || m === medio));
  const detalle = Boolean(grupo && !actividad && (!servicioDesplegado || ((vuelo || viaje) && pago)));
  const datos = await datosCaja(periodo, valor("moneda"), { detalle, conCobradores: vista === "choferes" || (detalle && grupo !== "confirmadas") });
  const { resumen, monedas } = datos;
  const { saldo, moneda, total, cantidadEgresos, confirmadas } = resumen;
  const egresosManuales = datos.movimientosCaja.filter(m => m.amountCents < 0);
  const egresosDelDia = egresosManuales.reduce((suma, m) => suma - m.amountCents, saldo.egresosCents);
  const plata = formatearImportes(moneda);
  const seleccion = { vista, moneda, ...(servicioDesplegado && { grupo: servicioDesplegado, medio }) };
  const enlace: Enlace = (cambios = {}, ancla = "desglose") =>
    enlaceCaja(fecha, { vista, moneda, ...cambios }) + (ancla ? "#" + encodeURIComponent(ancla) : "");
  const titulo = vista === "medios" ? "Arqueo por medio de pago" : vista === "choferes" ? "Cobros por chofer" : "Cobros por servicio";
  const sinDatos = !datos.movimientosCaja.length && !resumen.movimientos.length && !confirmadas.length;
  const props = { resumen, enlace, plata };
  const abrirFichas = isAdminRole(actor.role);
  const detalleDesplegado = servicioDesplegado === "aeropuerto"
    ? <VuelosCaja {...props} {...{ periodo, fecha, medio, vuelo, pago, pagina, abrirFichas }} />
    : servicioDesplegado && <ViajesCaja {...props} {...{ fecha, medio, viaje, pago, pagina, abrirFichas }} grupo={servicioDesplegado} />;

  return <AdminShell role={actor.role} eyebrow="Contabilidad" title="Caja" action={
    <>
      <a className="ghost-button" href={`/admin/reportes/export?month=${rango.mes}`} download>Descargar Excel del mes</a>
      <Link className={s.retorno} href={`/admin/contabilidad?month=${rango.mes}`}><Icono nombre="volver" /> Volver a Contabilidad</Link>
    </>}>
    <div className={s.caja}>
      <div className={s.barraFecha}>
        <nav className={s.calendario} aria-label="Día de caja">
          <Link href={enlaceCaja(rango.anterior, seleccion)} scroll={false} aria-label="Día anterior"><Icono nombre="anterior" /></Link>
          <FechaCaja fecha={fecha} texto={rango.texto} seleccion={seleccion} />
          <Link href={enlaceCaja(rango.siguiente, seleccion)} scroll={false} aria-label="Día siguiente"><Icono nombre="siguiente" /></Link>
        </nav>
        {!rango.actual && <Link className={s.hoy} href={enlaceCaja(hoy, seleccion)} scroll={false}>Hoy</Link>}
        <a className={s.diaria} href={`/admin/reportes/export?from=${fecha}&to=${fecha}`} download>Descargar Excel del día</a>
      </div>

      <TurnosCaja user={actor} fecha={fecha} hoy={hoy} efectivo={datos.efectivo}>
        <section className={s.resumen} aria-label={`Resumen de caja en ${moneda}`}>
          <div className={s.neto}>
            <span><Icono nombre="caja" />Neto de todos los medios <b>{moneda}</b></span>
            <strong>{plata(saldo.saldoCents)}</strong>
            <small>{cantidad(resumen.movimientos.length, "movimiento")}</small>
          </div>
          <div className={s.entrada}>
            <span><Icono nombre="entrada" />Cobrado en el día</span>
            <strong>{plata(saldo.ingresosCents)}</strong>
            <small>{cantidad(total.cantidad, "cobro")}</small>
          </div>
          <div className={s.salida}>
            <span><Icono nombre="salida" />Egresos del día</span>
            <strong>{plata(egresosDelDia)}</strong>
            <small>{cantidad(cantidadEgresos + egresosManuales.length, "egreso")}</small>
          </div>
        </section>
      </TurnosCaja>
      <nav className={s.monedas} aria-label="Movimientos contables del mes">
        <Link href={`/admin/contabilidad?month=${rango.mes}&seccion=ingresos`}>Ingresos del mes</Link>
        <Link href={`/admin/contabilidad?month=${rango.mes}&seccion=egresos`}>Egresos del mes</Link>
      </nav>

      {monedas.length > 1 && <nav className={s.monedas} aria-label="Moneda">
        Ver en {monedas.map(m => <Link key={m} href={enlaceCaja(fecha, { ...seleccion, moneda: m })}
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
          href={enlaceCaja(fecha, { vista: v, moneda })} prefetch={false} scroll={false}>{vistas[v]}</Link>)}
      </nav>
      <section className={s.panel} aria-label={titulo}>
        {actividad ? <DetalleActividad grupo={grupo} periodo={periodo} datos={datos} pagina={pagina} enlace={enlace} plata={plata} />
          : grupo && !servicioDesplegado ? <Detalle {...props} {...{ vista, grupo, medio, pagina, abrirFichas }} />
          : <>
            <header className={s.cabecera}><h2>{titulo}</h2><span>Importes en {moneda}</span></header>
            {sinDatos && vista === "servicios" && <p className={s.vacio}>Sin movimientos en este día.</p>}
            {vista === "medios" ? <Arqueo {...props} /> : <Matriz {...props} caja={datos.movimientosCaja} administrarCaja={isAdminRole(actor.role)} choferes={vista === "choferes"}
              desplegado={servicioDesplegado && { grupo: servicioDesplegado, contenido: detalleDesplegado }} />}
          </>}
      </section>
      {vista === "servicios" && (!grupo || servicioDesplegado) && <Actividad datos={datos} enlace={enlace} plata={plata} />}
      <p className={s.criterio}>El neto resta los gastos contables de los cobros del día. Los egresos manuales de Caja se incluyen en Egresos del día y se descuentan del efectivo, sin modificar el neto.
        {!!confirmadas.length && <> El saldo contable con las reservas confirmadas sin pago es {plata(saldo.saldoCents + resumen.importeConfirmado)}.</>}
      </p>
    </div>
  </AdminShell>;
}
