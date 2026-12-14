import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { BarraDelMes, Cifras } from "@/components/modulo/modulo";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { consumoPorNave } from "@/lib/fleet/consumo-por-nave";
import { referenciaDeKm } from "@/lib/fleet/kilometraje";
import { comparacion, consumosCada100, diaArgentino, leerMes, mesVecino, navesDelChoferEseDia, nombreDelMes, rangoDelMes, resumir } from "@/lib/fleet/consumos-del-mes";
import { cargarJornada } from "@/lib/operations/cargar-jornada";
import { asignarCargaAction } from "./actions";
import { FormularioDeReporte } from "./formulario";
import "./consumos.css";

type Props = { searchParams?: Promise<Record<string, string | undefined>> };

const BASE = "/admin/naves/consumos";
const ZONA = "America/Argentina/Salta";
const PESOS = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const NUMERO = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", timeZone: ZONA });
const HORA = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
const FECHA_LARGA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: ZONA });

const href = (mes: string, extra: Record<string, string | undefined> = {}) => {
  const params = new URLSearchParams({ mes });
  for (const [clave, valor] of Object.entries(extra)) if (valor) params.set(clave, valor);
  return `${BASE}?${params}`;
};

/**
 * Consumos de combustible de la flota, por mes (rediseño del 4-dic).
 *
 * El reporte de YPF Ruta es mensual, así que la pantalla también: cuánto se gastó y cuántos litros
 * (contra el mes anterior), el gasto de cada nave con sus km y su consumo cada 100 km, las cargas que
 * llegaron por DNI del chofer —con la nave que ese chofer manejó ese día, para asignarlas— y todas las
 * cargas del mes. Arriba, subir el reporte. Antes sumaba toda la historia y listaba las últimas 25.
 */
export default async function ConsumosDeFlotaPage({ searchParams }: Props) {
  const sessionUser = await getCurrentOfficeUserOrRedirect();
  const params = (await searchParams) ?? {};

  const ultima = await prisma.fuelLoad.findFirst({ orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
  const mesDeHoy = diaArgentino(new Date()).slice(0, 7);
  const mesUltimo = ultima ? diaArgentino(ultima.occurredAt).slice(0, 7) : mesDeHoy;
  // Sin mes en la URL abre el del último reporte: en diciembre se sube el de noviembre.
  const mes = leerMes(params.mes) ?? mesUltimo;
  const mesAnterior = mesVecino(mes, -1);
  const rango = rangoDelMes(mes);
  const rangoAnterior = rangoDelMes(mesAnterior);

  const [cargas, anteriores, naves] = await Promise.all([
    prisma.fuelLoad.findMany({
      where: { occurredAt: { gte: rango.desde, lt: rango.hasta } },
      orderBy: { occurredAt: "desc" },
      select: {
        id: true, vehicleId: true, plate: true, occurredAt: true, station: true, liters: true, amountArs: true, odometerKm: true,
        driverName: true, driverDoc: true, vehicle: { select: { id: true, name: true, internalNumber: true } }
      }
    }),
    prisma.fuelLoad.findMany({ where: { occurredAt: { gte: rangoAnterior.desde, lt: rangoAnterior.hasta } }, select: { liters: true, amountArs: true } }),
    prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, internalNumber: true } })
  ]);

  const resumen = resumir(cargas);
  const previo = resumir(anteriores);
  // El km creíble de cada nave al cierre del mes, para que tres km mal tipeados que crecen
  // (`1 → 1000 → 2000`) no se cuenten como «1.999 km en el mes». Se arma con las tres fuentes: el
  // odómetro del playero, las lecturas de la ficha y las planillas de service —estas últimas como ancla,
  // porque si el playero sólo tipeó basura el service es el único km confiable que hay.
  const ids = [...new Set(cargas.map((c) => c.vehicleId).filter((id): id is string => Boolean(id)))];
  const [historico, fichas, services] = await Promise.all([
    prisma.fuelLoad.findMany({
      where: { vehicleId: { in: ids }, odometerKm: { not: null }, occurredAt: { lt: rango.hasta } },
      select: { vehicleId: true, odometerKm: true, occurredAt: true }
    }),
    prisma.vehicleOdometerReading.findMany({ where: { vehicleId: { in: ids }, readAt: { lt: rango.hasta } }, select: { vehicleId: true, km: true, readAt: true } }),
    prisma.vehicleServiceSheet.findMany({ where: { vehicleId: { in: ids }, servicedAt: { lt: rango.hasta } }, select: { vehicleId: true, odometerKm: true, servicedAt: true } })
  ]);
  const agruparLecturas = <T,>(filas: readonly T[], id: (fila: T) => string, km: (fila: T) => number, at: (fila: T) => Date) => {
    const mapa = new Map<string, { km: number; at: Date }[]>();
    for (const fila of filas) mapa.set(id(fila), [...(mapa.get(id(fila)) ?? []), { km: km(fila), at: at(fila) }]);
    return mapa;
  };
  const deYpf = agruparLecturas(historico, (c) => c.vehicleId!, (c) => c.odometerKm!, (c) => c.occurredAt);
  const deFicha = agruparLecturas(fichas, (f) => f.vehicleId, (f) => f.km, (f) => f.readAt);
  const deService = agruparLecturas(services, (s) => s.vehicleId, (s) => s.odometerKm, (s) => s.servicedAt);
  const referencias = new Map(ids.flatMap((id) => {
    const anclas = deService.get(id) ?? [];
    const km = referenciaDeKm([...(deYpf.get(id) ?? []), ...(deFicha.get(id) ?? []), ...anclas], anclas);
    return km == null ? [] : [[id, km] as const];
  }));
  const porNave = consumoPorNave(cargas.filter((c) => c.vehicleId), referencias);
  // L/100 km medidos entre cargas encadenadas: no cuentan los litros de la primera carga ni las
  // lecturas de odómetro fuera de la serie.
  const cada100 = consumosCada100(cargas.filter((c) => c.vehicleId), referencias);
  const mayorGasto = Math.max(1, ...porNave.map((fila) => fila.importeArs));
  const sinUnidad = cargas.filter((c) => !c.vehicleId).sort((a, b) => +a.occurredAt - +b.occurredAt);

  // Para cada carga por DNI: el chofer de ese DNI y la nave que manejó ese día según la Jornada.
  const perfiles = sinUnidad.length
    ? await prisma.driverProfile.findMany({
      where: { documentNumber: { in: [...new Set(sinUnidad.map((c) => c.driverDoc?.replace(/\D/g, "")).filter((doc): doc is string => Boolean(doc)))] } },
      select: { documentNumber: true, userId: true, user: { select: { name: true, email: true } } }
    })
    : [];
  const choferDe = new Map(perfiles.map((p) => [p.documentNumber, p]));
  const dias = [...new Set(sinUnidad.map((c) => diaArgentino(c.occurredAt)))].slice(0, 31);
  const jornadas = new Map(await Promise.all(dias.map(async (dia) => [dia, await cargarJornada(dia)] as const)));
  const nombreDeNave = new Map(naves.map((n) => [n.id, n.name]));
  const pendientes = sinUnidad.map((carga) => {
    const chofer = choferDe.get(carga.driverDoc?.replace(/\D/g, "") ?? "");
    const dia = diaArgentino(carga.occurredAt);
    const manejo = chofer ? navesDelChoferEseDia(jornadas.get(dia) ?? [], chofer.userId, dia) : [];
    const sugerida = manejo.length === 1 ? manejo[0] : null;
    const motivo = !chofer ? "El DNI no es de ningún chofer cargado en el sistema."
      : sugerida ? `Ese día ${chofer.user.name ?? "el chofer"} manejó ${nombreDeNave.get(sugerida) ?? "una sola nave"}.`
        : manejo.length ? `Ese día manejó ${manejo.length} naves: ${manejo.map((id) => nombreDeNave.get(id)).join(" y ")}.`
          : "Ese día no tiene servicios cargados en el sistema.";
    return { carga, sugerida, motivo, choferId: chofer?.userId ?? null };
  });

  const filtroNave = params.nave && naves.some((n) => n.id === params.nave) ? params.nave : null;
  const lista = filtroNave ? cargas.filter((c) => c.vehicleId === filtroNave) : cargas;

  const aviso = params.error
    ? `No se pudo importar: ${params.error === "sin-archivo" ? "no elegiste ningún archivo." : params.error}`
    : params.creadas !== undefined
      ? `Reporte ${params.archivo ?? ""} importado: ${params.creadas} cargas nuevas, ${params.repetidas} ya estaban, ${params.sinUnidad} sin nave.`
      : params.asignada === "ya-tenia" ? "Esa carga ya tenía nave: no se cambió."
        : params.asignada === "falta-nave" ? "Elegí una nave para asignar la carga."
          : params.asignada ? `Carga asignada a ${params.asignada}.` : undefined;

  const nombre = nombreDelMes(mes);
  return (
    <AdminShell role={sessionUser.role} title="Consumos de combustible" eyebrow="Naves · Consumos" notice={aviso}>
      <section className="consumos-importar-tarjeta" id="importar" aria-labelledby="importar-titulo">
        <div>
          <h2 id="importar-titulo">Reporte de YPF Ruta</h2>
          <p className="muted">
            Subí el <code>.xlsx</code> del mes tal como llega. Cada carga queda en su nave por patente; si lo volvés a subir, no se duplica.
            {ultima ? <> Última carga importada: <strong>{FECHA_LARGA.format(ultima.occurredAt)}</strong>.</> : null}
          </p>
        </div>
        <FormularioDeReporte />
      </section>

      <BarraDelMes accion={BASE} nombre="mes" mes={mes} anterior={href(mesAnterior)} siguiente={href(mesVecino(mes, 1))}
        esteMes={mes !== mesDeHoy ? href(mesDeHoy) : null} />

      {cargas.length === 0 ? (
        <section className="plain-card consumos-vacio">
          <h2>Sin cargas en {nombre}</h2>
          <p className="muted">{ultima ? <>El último reporte llega hasta {FECHA_LARGA.format(ultima.occurredAt)}. <Link href={href(mesUltimo)}>Ver {nombreDelMes(mesUltimo)}</Link>.</> : "Todavía no se subió ningún reporte de YPF."}</p>
        </section>
      ) : (
        <>
          <div className="consumos-cifras"><Cifras etiqueta={`Combustible de ${nombre}`} cifras={[
            { rotulo: "Gasto en combustible", valor: PESOS.format(resumen.importe), detalle: comparacion(resumen.importe, previo.importe, mesAnterior) },
            { rotulo: "Litros", valor: `${NUMERO.format(resumen.litros)} L`, detalle: comparacion(resumen.litros, previo.litros, mesAnterior) },
            { rotulo: "Precio promedio", valor: resumen.precioPorLitro ? `${PESOS.format(resumen.precioPorLitro)}/L` : "—",
              detalle: previo.precioPorLitro ? `${PESOS.format(previo.precioPorLitro)}/L el mes anterior` : null },
            { rotulo: "Cargas", valor: resumen.cargas },
            { rotulo: "Sin nave", valor: sinUnidad.length, alerta: sinUnidad.length > 0, href: sinUnidad.length ? "#sin-unidad" : undefined,
              detalle: sinUnidad.length ? "por DNI del chofer" : "todas con nave" }
          ]} /></div>

          <section className="plain-card admin-section consumos-seccion" id="por-nave" aria-labelledby="por-nave-titulo">
            <header>
              <h2 id="por-nave-titulo">Por nave</h2>
              <p className="muted">De la que más gastó a la que menos. Los km salen del odómetro que anota el playero; si no es confiable, no se calculan y la nave queda sin consumo cada 100 km.</p>
            </header>
            <div className="consumos-tabla-scroll">
              <table className="data-table consumos-tabla consumos-naves">
                <thead><tr><th>Nave</th><th>Gasto</th><th>Litros</th><th>Cargas</th><th>Km del mes</th><th>$ por km</th><th>L cada 100 km</th></tr></thead>
                <tbody>
                  {porNave.map((fila) => {
                    const consumo = cada100.get(fila.clave) ?? null;
                    return (
                      <tr key={fila.clave}>
                        <td data-l="Nave"><Link href={`/admin/naves/${fila.clave}/consumos`}><strong>{fila.nave}</strong></Link>{fila.interno ? <small className="muted"> · int. {fila.interno}</small> : null}</td>
                        <td data-l="Gasto" className="consumos-gasto">
                          <span className="consumos-barra" aria-hidden="true"><span style={{ width: `${(fila.importeArs / mayorGasto) * 100}%` }} /></span>
                          <span className="consumos-num">{PESOS.format(fila.importeArs)}</span>
                        </td>
                        <td data-l="Litros" className="consumos-num">{NUMERO.format(fila.litros)}</td>
                        <td data-l="Cargas" className="consumos-num">{fila.cargas}</td>
                        <td data-l="Km del mes" className="consumos-num">{fila.km ? NUMERO.format(fila.km) : <span className="muted" title="El odómetro del reporte no forma una serie creíble">sin dato</span>}</td>
                        <td data-l="$ por km" className="consumos-num">{fila.costoPorKm ? PESOS.format(fila.costoPorKm) : "—"}</td>
                        <td data-l="L cada 100 km" className="consumos-num">{consumo ? NUMERO.format(consumo) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td data-l="Flota">Toda la flota{sinUnidad.length ? <small className="muted"> · sin las {sinUnidad.length} cargas sin nave</small> : null}</td>
                    <td data-l="Gasto" className="consumos-num">{PESOS.format(porNave.reduce((t, f) => t + f.importeArs, 0))}</td>
                    <td data-l="Litros" className="consumos-num">{NUMERO.format(porNave.reduce((t, f) => t + f.litros, 0))}</td>
                    <td data-l="Cargas" className="consumos-num">{porNave.reduce((t, f) => t + f.cargas, 0)}</td>
                    <td colSpan={3} aria-hidden="true" />
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="muted consumos-pie">
              Cada carga ya entra como egreso de combustible en Contabilidad ·{" "}
              <Link href={`/admin/contabilidad?month=${mes}&seccion=egresos&gasto=combustible`}>ver los egresos de {nombre.split(" de ")[0]}</Link>
            </p>
          </section>

          {pendientes.length > 0 && (
            <section className="plain-card admin-section consumos-seccion consumos-sin-unidad" id="sin-unidad" aria-labelledby="sin-unidad-titulo">
              <header>
                <h2 id="sin-unidad-titulo">Cargas sin nave · {pendientes.length}</h2>
                <p className="muted">YPF las trajo con el DNI del chofer en vez de la patente. Si ese día el chofer manejó una sola nave, ya viene elegida: revisala y asignala para que el consumo cuente en esa nave.</p>
              </header>
              <ul className="consumos-pendientes">
                {pendientes.map(({ carga, sugerida, motivo }) => (
                  <li key={carga.id} data-sugerida={sugerida ? true : undefined}>
                    <div className="consumos-pendiente-dato">
                      <strong>{FECHA.format(carga.occurredAt)} · {HORA.format(carga.occurredAt)}</strong>
                      <span>{carga.driverName ?? "Chofer sin nombre"}{carga.driverDoc ? <small className="muted"> · DNI {carga.driverDoc}</small> : null}</span>
                      <span className="muted">{NUMERO.format(Number(carga.liters))} L · {PESOS.format(Number(carga.amountArs))}{carga.station ? ` · ${carga.station}` : ""}</span>
                    </div>
                    <p className="consumos-motivo">{motivo}</p>
                    <form action={asignarCargaAction} className="consumos-asignar">
                      <input type="hidden" name="carga" value={carga.id} />
                      <input type="hidden" name="mes" value={mes} />
                      <label className="sr-only" htmlFor={`nave-${carga.id}`}>Nave</label>
                      <select id={`nave-${carga.id}`} name="nave" defaultValue={sugerida ?? ""} required>
                        <option value="" disabled>Elegí la nave</option>
                        {naves.map((n) => <option key={n.id} value={n.id}>{n.name}{n.internalNumber ? ` · int. ${n.internalNumber}` : ""}</option>)}
                      </select>
                      <button type="submit" className="button">Asignar</button>
                    </form>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="plain-card admin-section consumos-seccion" id="cargas" aria-labelledby="cargas-titulo">
            <header className="consumos-cargas-cabeza">
              <div>
                <h2 id="cargas-titulo">Cargas de {nombre}</h2>
                <p className="muted">{lista.length} {lista.length === 1 ? "carga" : "cargas"}{filtroNave ? ` de ${nombreDeNave.get(filtroNave)}` : ""}, de la más nueva a la más vieja.</p>
              </div>
              <form method="get" action={`${BASE}#cargas`} className="consumos-filtro">
                <input type="hidden" name="mes" value={mes} />
                <label htmlFor="filtro-nave">Nave</label>
                <select id="filtro-nave" name="nave" defaultValue={filtroNave ?? ""}>
                  <option value="">Todas</option>
                  {naves.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                </select>
                <button type="submit" className="ghost-button">Ver</button>
              </form>
            </header>
            <div className="consumos-tabla-scroll">
              <table className="data-table consumos-tabla consumos-cargas">
                <thead><tr><th>Fecha</th><th>Nave</th><th>Litros</th><th>Importe</th><th>$ por litro</th><th>Odómetro</th><th>Estación</th><th>Chofer</th></tr></thead>
                <tbody>
                  {lista.map((c) => {
                    const litros = Number(c.liters), importe = Number(c.amountArs);
                    return (
                      <tr key={c.id}>
                        <td data-l="Fecha" className="consumos-num">{FECHA.format(c.occurredAt)} <small className="muted">{HORA.format(c.occurredAt)}</small></td>
                        <td data-l="Nave">{c.vehicle ? <Link href={`/admin/naves/${c.vehicle.id}/consumos`}>{c.vehicle.name}</Link> : <a className="consumos-sin-nave" href="#sin-unidad">sin nave</a>}</td>
                        <td data-l="Litros" className="consumos-num">{NUMERO.format(litros)}</td>
                        <td data-l="Importe" className="consumos-num">{PESOS.format(importe)}</td>
                        <td data-l="$ por litro" className="consumos-num">{litros ? PESOS.format(importe / litros) : "—"}</td>
                        <td data-l="Odómetro" className="consumos-num">{c.odometerKm ? NUMERO.format(c.odometerKm) : "—"}</td>
                        <td data-l="Estación">{c.station ?? "—"}</td>
                        <td data-l="Chofer">{c.driverName ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </AdminShell>
  );
}
