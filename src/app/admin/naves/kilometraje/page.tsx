import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { BarraDelMes, Cifras } from "@/components/modulo/modulo";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { comparacion, diaArgentino, leerMes, mesVecino, nombreDelMes, rangoDelMes } from "@/lib/fleet/consumos-del-mes";
import { kmCreible, referenciaDeKm } from "@/lib/fleet/kilometraje";
import { diasHastaService, kmDelMes, textoDelMotivo, type Fuente, type LecturaConFuente } from "@/lib/fleet/kilometraje-del-mes";
import { estadoKilometraje } from "@/lib/vehicles/odometer";
import "../consumos/consumos.css";
import "./kilometraje.css";

type Props = { searchParams?: Promise<Record<string, string | undefined>> };

const BASE = "/admin/naves/kilometraje";
const ZONA = "America/Argentina/Salta";
const KM = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: ZONA });
const FUENTE: Record<Fuente, string> = { YPF: "YPF", PANEL: "ficha", SERVICE: "service" };
const href = (mes: string) => `${BASE}?mes=${mes}`;

/**
 * Kilometraje de la flota por mes (4-dic), hermano de «Consumos de combustible»: cuánto anduvo cada
 * nave, de dónde sale el km, por qué falta cuando falta y cuándo le toca el service a este ritmo. Es
 * el punto de partida para el mantenimiento preventivo.
 */
export default async function KilometrajeDeFlotaPage({ searchParams }: Props) {
  const sessionUser = await getCurrentOfficeUserOrRedirect();
  const params = (await searchParams) ?? {};

  const ultima = await prisma.fuelLoad.findFirst({ where: { vehicleId: { not: null } }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
  const mesDeHoy = diaArgentino(new Date()).slice(0, 7);
  const mesUltimo = ultima ? diaArgentino(ultima.occurredAt).slice(0, 7) : mesDeHoy;
  const mes = leerMes(params.mes) ?? mesUltimo;
  const mesAnterior = mesVecino(mes, -1);
  const { desde } = rangoDelMes(mesAnterior);
  const { hasta } = rangoDelMes(mes);
  const inicioDelMes = rangoDelMes(mes).desde;

  const [naves, cargas, lecturas, services, historico, fichas, servicesTodos] = await Promise.all([
    prisma.vehicle.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true, name: true, internalNumber: true, serviceIntervalKm: true,
        serviceSheets: { orderBy: { servicedAt: "desc" }, take: 1, select: { servicedAt: true, odometerKm: true } }
      }
    }),
    // Este mes y el anterior, para comparar.
    prisma.fuelLoad.findMany({ where: { vehicleId: { not: null }, occurredAt: { gte: desde, lt: hasta } }, select: { vehicleId: true, odometerKm: true, occurredAt: true } }),
    prisma.vehicleOdometerReading.findMany({ where: { readAt: { gte: desde, lt: hasta } }, select: { vehicleId: true, km: true, readAt: true } }),
    prisma.vehicleServiceSheet.findMany({ where: { servicedAt: { gte: desde, lt: hasta } }, select: { vehicleId: true, odometerKm: true, servicedAt: true } }),
    // Todo el odómetro del playero, para el km actual: el mismo cálculo que la lista de Naves.
    prisma.fuelLoad.findMany({ where: { vehicleId: { not: null }, odometerKm: { not: null } }, select: { vehicleId: true, odometerKm: true, occurredAt: true } }),
    // El historial completo de la ficha y de los services: sin él, una nave cuyos únicos km son tres
    // lecturas de ficha queda con «—» de odómetro, y tres km mal tipeados que crecen pasan por serie.
    prisma.vehicleOdometerReading.findMany({ select: { vehicleId: true, km: true, readAt: true } }),
    prisma.vehicleServiceSheet.findMany({ select: { vehicleId: true, odometerKm: true, servicedAt: true } })
  ]);

  type Juego = { lecturas: LecturaConFuente[]; sinOdometro: number };
  const nuevo = (): Record<"actual" | "anterior", Juego> => ({ actual: { lecturas: [], sinOdometro: 0 }, anterior: { lecturas: [], sinOdometro: 0 } });
  const porNave = new Map(naves.map((n) => [n.id, nuevo()]));
  const juego = (vehicleId: string | null, at: Date) => (vehicleId ? porNave.get(vehicleId)?.[at >= inicioDelMes ? "actual" : "anterior"] : undefined);
  for (const c of cargas) {
    const j = juego(c.vehicleId, c.occurredAt);
    if (!j) continue;
    if (c.odometerKm) j.lecturas.push({ km: c.odometerKm, at: c.occurredAt, fuente: "YPF" });
    else j.sinOdometro += 1;
  }
  for (const l of lecturas) juego(l.vehicleId, l.readAt)?.lecturas.push({ km: l.km, at: l.readAt, fuente: "PANEL" });
  for (const s of services) juego(s.vehicleId, s.servicedAt)?.lecturas.push({ km: s.odometerKm, at: s.servicedAt, fuente: "SERVICE" });

  const agrupar = <T,>(filas: readonly T[], id: (fila: T) => string | null, km: (fila: T) => number | null, at: (fila: T) => Date) => {
    const mapa = new Map<string, { km: number; at: Date }[]>();
    for (const fila of filas) {
      const clave = id(fila);
      const valor = km(fila);
      if (!clave || valor == null) continue;
      mapa.set(clave, [...(mapa.get(clave) ?? []), { km: valor, at: at(fila) }]);
    }
    return mapa;
  };
  const historicoPorNave = agrupar(historico, (c) => c.vehicleId, (c) => c.odometerKm, (c) => c.occurredAt);
  const fichasPorNave = agrupar(fichas, (f) => f.vehicleId, (f) => f.km, (f) => f.readAt);
  // Las planillas de service son ancla: una sola alcanza y lo que dice el taller manda sobre el playero.
  const servicesPorNave = agrupar(servicesTodos, (s) => s.vehicleId, (s) => s.odometerKm, (s) => s.servicedAt);

  const filas = naves.map((nave) => {
    const datos = porNave.get(nave.id)!;
    const anclas = servicesPorNave.get(nave.id) ?? [];
    const todas = [...(fichasPorNave.get(nave.id) ?? []), ...(historicoPorNave.get(nave.id) ?? []), ...anclas];
    const actual = kmCreible(todas, anclas);
    // El km creíble de la nave al cierre del mes sirve de referencia para descartar km mal tipeados.
    // Al cierre del mes y no hoy: mirando un mes viejo, la nave tenía bastantes menos km que ahora.
    const alCierre = referenciaDeKm(todas.filter((l) => l.at < hasta), anclas.filter((a) => a.at < hasta)) ?? actual?.km ?? null;
    const delMes = kmDelMes(datos.actual.lecturas, datos.actual.sinOdometro, alCierre);
    const anterior = kmDelMes(datos.anterior.lecturas, datos.anterior.sinOdometro, alCierre);
    const service = nave.serviceSheets[0] ?? null;
    const preventivo = estadoKilometraje({ intervalo: nave.serviceIntervalKm, ultimoServiceKm: service?.odometerKm ?? null, ultimaLecturaKm: actual?.km ?? null });
    return { nave, delMes, anterior, actual, service, preventivo, dias: diasHastaService(preventivo.faltan, delMes.kmPorDia) };
  });

  const conKm = filas.filter((f) => f.delMes.km != null).sort((a, b) => (b.delMes.km ?? 0) - (a.delMes.km ?? 0));
  const sinKm = filas.filter((f) => f.delMes.km == null);
  const mayor = Math.max(1, ...conKm.map((f) => f.delMes.km ?? 0));
  const kmFlota = conKm.reduce((t, f) => t + (f.delMes.km ?? 0), 0);
  const kmFlotaAnterior = filas.reduce((t, f) => t + (f.anterior.km ?? 0), 0);
  const conService = filas.filter((f) => f.preventivo.estado !== "sin-dato").sort((a, b) => (a.preventivo.faltan ?? 0) - (b.preventivo.faltan ?? 0));
  const vencidos = conService.filter((f) => f.preventivo.estado === "vencido").length;
  const proximos = conService.filter((f) => f.preventivo.estado === "proximo").length;
  const sinIntervalo = filas.filter((f) => !f.nave.serviceIntervalKm);
  const nombre = nombreDelMes(mes);

  const textoService = (f: (typeof filas)[number]) => {
    const { preventivo, dias, nave } = f;
    if (!nave.serviceIntervalKm) return { texto: "sin intervalo", detalle: "definilo en la ficha", estado: "sin-dato" as const };
    if (preventivo.estado === "sin-dato") {
      // Sin planilla de service el km está (ficha o YPF) pero falta el service: no es «sin km».
      return { texto: f.service ? "sin km de service" : "sin service anotado", detalle: `cada ${KM.format(nave.serviceIntervalKm)} km`, estado: "sin-dato" as const };
    }
    if (preventivo.estado === "vencido") return { texto: `vencido hace ${KM.format(Math.abs(preventivo.faltan ?? 0))} km`, detalle: `cada ${KM.format(nave.serviceIntervalKm)} km`, estado: preventivo.estado };
    return {
      texto: `en ${KM.format(preventivo.faltan ?? 0)} km`,
      detalle: dias != null ? `≈ ${dias === 1 ? "1 día" : `${dias} días`} a este ritmo` : `cada ${KM.format(nave.serviceIntervalKm)} km`,
      estado: preventivo.estado
    };
  };

  return (
    <AdminShell role={sessionUser.role} title="Kilometraje de la flota" eyebrow="Naves · Kilometraje"
      action={<Link className="ghost-button" href={`/admin/naves/consumos?mes=${mes}`}>Ver consumos</Link>}>
      <p className="km-intro muted">
        El km sale del odómetro que anota el playero de YPF en cada carga, de las lecturas anotadas en la ficha de cada nave y del km de cada service.
        Como el playero se equivoca seguido, sólo se cuenta una serie creíble de al menos tres lecturas que crecen.
      </p>

      <BarraDelMes accion={BASE} nombre="mes" mes={mes} anterior={href(mesAnterior)} siguiente={href(mesVecino(mes, 1))}
        esteMes={mes !== mesDeHoy ? href(mesDeHoy) : null} />

      <div className="consumos-cifras"><Cifras etiqueta={`Kilometraje de ${nombre}`} cifras={[
        { rotulo: "Km de la flota", valor: `${KM.format(kmFlota)} km`, detalle: comparacion(kmFlota, kmFlotaAnterior, mesAnterior) },
        { rotulo: "Naves con km", valor: `${conKm.length} de ${filas.length}`, detalle: sinKm.length ? `${sinKm.length} sin dato` : "todas con dato",
          alerta: sinKm.length > 0, href: sinKm.length ? "#sin-km" : undefined },
        { rotulo: "Service vencido", valor: vencidos, alerta: vencidos > 0, href: "#services" },
        { rotulo: "Service en menos de 1.000 km", valor: proximos, href: "#services" },
        { rotulo: "Sin intervalo de service", valor: sinIntervalo.length, detalle: "se define en la ficha", href: "#services" }
      ]} /></div>

      <section className="plain-card admin-section consumos-seccion" id="por-nave" aria-labelledby="km-por-nave">
        <header>
          <h2 id="km-por-nave">Por nave</h2>
          <p className="muted">De la que más anduvo a la que menos. El odómetro es el último km creíble, sea de este mes o anterior; el service se calcula con ese km.</p>
        </header>
        {conKm.length ? (
          <div className="consumos-tabla-scroll">
            <table className="data-table consumos-tabla km-tabla">
              <thead><tr><th>Nave</th><th>Km del mes</th><th>Km por día</th><th>Odómetro</th><th>De dónde</th><th>Próximo service</th></tr></thead>
              <tbody>
                {conKm.map((f) => {
                  const service = textoService(f);
                  return (
                    <tr key={f.nave.id}>
                      <td data-l="Nave"><Link href={`/admin/naves/${f.nave.id}`}><strong>{f.nave.name}</strong></Link>{f.nave.internalNumber ? <small className="muted"> · int. {f.nave.internalNumber}</small> : null}</td>
                      <td data-l="Km del mes" className="consumos-gasto">
                        <span className="consumos-barra" aria-hidden="true"><span style={{ width: `${((f.delMes.km ?? 0) / mayor) * 100}%` }} /></span>
                        <span className="consumos-num">{KM.format(f.delMes.km ?? 0)}</span>
                      </td>
                      <td data-l="Km por día" className="consumos-num">{f.delMes.kmPorDia ? KM.format(f.delMes.kmPorDia) : "—"}</td>
                      <td data-l="Odómetro" className="consumos-num">{f.actual ? <>{KM.format(f.actual.km)} <small className="muted">{FECHA.format(f.actual.at)}</small></> : "—"}</td>
                      <td data-l="De dónde" className="km-fuente">
                        {f.delMes.fuentes.map((fuente) => FUENTE[fuente]).join(" + ")}
                        <small className="muted"> · sirven {f.delMes.enSerie} de {f.delMes.lecturas + f.delMes.cargasSinOdometro}</small>
                      </td>
                      <td data-l="Próximo service" className="km-service" data-estado={service.estado}>
                        <Link href={`/admin/naves/${f.nave.id}/service`}><strong>{service.texto}</strong></Link>
                        <small className="muted">{service.detalle}</small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td data-l="Flota">Toda la flota <small className="muted">· {conKm.length} naves con dato</small></td>
                  <td data-l="Km del mes" className="consumos-num">{KM.format(kmFlota)}</td>
                  <td colSpan={4} aria-hidden="true" />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : <p className="muted">Ninguna nave tiene una serie de km creíble en {nombre}.</p>}
      </section>

      {sinKm.length > 0 && (
        <section className="plain-card admin-section consumos-seccion" id="sin-km" aria-labelledby="km-sin-dato">
          <header>
            <h2 id="km-sin-dato">Sin km en {nombre.split(" de ")[0]} · {sinKm.length}</h2>
            <p className="muted">Por qué falta el dato en cada nave. Lo que más ayuda: pedirle al playero que anote el km en cada carga, o anotar el odómetro en la ficha una vez por semana.</p>
          </header>
          <ul className="km-sin-dato">
            {sinKm.map((f) => (
              <li key={f.nave.id}>
                <div><Link href={`/admin/naves/${f.nave.id}`}><strong>{f.nave.name}</strong></Link>{f.nave.internalNumber ? <small className="muted"> · int. {f.nave.internalNumber}</small> : null}</div>
                <p>{textoDelMotivo(f.delMes)}</p>
                <Link className="ghost-button" href={`/admin/naves/${f.nave.id}/service`}>Anotar km</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="plain-card admin-section consumos-seccion" id="services" aria-labelledby="km-services">
        <header>
          <h2 id="km-services">Services por km</h2>
          <p className="muted">Del más urgente al que más falta, con el km actual de cada nave y su intervalo. Es la lista para empezar a planificar el mantenimiento preventivo.</p>
        </header>
        {conService.length ? (
          <ol className="km-services">
            {conService.map((f) => {
              const service = textoService(f);
              return (
                <li key={f.nave.id} data-estado={service.estado}>
                  <Link href={`/admin/naves/${f.nave.id}/service`}><strong>{f.nave.name}</strong></Link>
                  <span className="km-services-dato"><strong>{service.texto}</strong> <small className="muted">· {service.detalle}</small></span>
                  <small className="muted">último service {f.service ? `${KM.format(f.service.odometerKm)} km · ${FECHA.format(f.service.servicedAt)}` : "sin dato"}</small>
                </li>
              );
            })}
          </ol>
        ) : <p className="muted">Ninguna nave tiene a la vez intervalo de service, km del último service y un km actual creíble.</p>}
        {sinIntervalo.length > 0 && (
          <p className="km-sin-intervalo">
            <strong>Sin intervalo de service ({sinIntervalo.length}):</strong>{" "}
            {sinIntervalo.map((f, i) => <span key={f.nave.id}>{i ? ", " : ""}<Link href={`/admin/naves/${f.nave.id}/service`}>{f.nave.name}</Link></span>)}.
            {" "}Se define en la ficha de cada nave, en Service («Service cada… km»).
          </p>
        )}
      </section>
    </AdminShell>
  );
}
