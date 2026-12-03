import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { BarraDelDia, BarraDelMes, BarraDeSemana, SelectorDeVista } from "@/components/modulo/modulo";
import { leerPagina } from "@/lib/admin/list-order";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { opcionesParaAsignar } from "@/lib/fleet/opciones";
import { cargarJornada } from "@/lib/operations/cargar-jornada";
import { lugarDeJornada } from "@/lib/operations/jornada";
import { etiquetaDeSemana, leerSemana, lunesDe, sumarDias } from "@/lib/school-runs/week";
import { LogoutButton } from "./logout-button";
import { AREAS_DEL_PANEL, ETIQUETA_AREA, ahoraEnArgentina, diasDelMes, leerAreas, alternarArea, hrefPanel, mesVecino, type Recursos, type Vista } from "./panel-datos";
import { claveDeTramo } from "./panel-disponibilidad";
import { BuscadorDeRecursos, PanelJornada, type Ausencia, type Vencimiento } from "./panel-jornada";
import { AlertasDelPanel, AlertasDeLaJornada } from "./alertas-del-panel";
import "./panel.css";
import "./panel-jornada.css";

type Query = { vista?: string; date?: string; semana?: string; month?: string; area?: string | string[]; recursos?: string; q?: string; page?: string; notice?: string };

const VENCIMIENTOS = [["rtoDueAt", "RTO"], ["technicalInspectionDueAt", "técnica"], ["policyDueAt", "póliza"]] as const;

/** Minutos de viaje entre dos lugares, de la duración de las rutas cargadas (el más corto si hay varias). */
async function cargarTraslados() {
  const rutas = await prisma.travelRoute.findMany({ where: { durationMin: { gt: 0 } }, select: { from: true, to: true, durationMin: true } });
  const traslados: Record<string, number> = {};
  for (const ruta of rutas) {
    const de = lugarDeJornada(ruta.from), a = lugarDeJornada(ruta.to);
    if (!de || !a) continue;
    const clave = claveDeTramo(de, a);
    traslados[clave] = Math.min(traslados[clave] ?? Infinity, ruta.durationMin);
  }
  return traslados;
}

async function cargarVencimientos(desde: string, hasta: string): Promise<Vencimiento[]> {
  const rango = { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T23:59:59Z`) };
  const naves = await prisma.vehicle.findMany({
    where: { isActive: true, OR: VENCIMIENTOS.map(([campo]) => ({ [campo]: rango })) },
    select: { id: true, name: true, rtoDueAt: true, technicalInspectionDueAt: true, policyDueAt: true }
  });
  return naves.flatMap((nave) => VENCIMIENTOS.flatMap(([campo, que]) => {
    const dia = nave[campo]?.toISOString().slice(0, 10);
    return dia && dia >= desde && dia <= hasta ? [{ dia, vehicleId: nave.id, nave: nave.name, que }] : [];
  }));
}

/** Vacaciones, licencias y francos pedidos de los choferes que tocan el rango (se cargan en Choferes). */
async function cargarAusencias(desde: string, hasta: string): Promise<Ausencia[]> {
  const ausencias = await prisma.driverAbsence.findMany({
    where: { fromDate: { lte: new Date(`${hasta}T00:00:00Z`) }, toDate: { gte: new Date(`${desde}T00:00:00Z`) } },
    select: { driverId: true, kind: true, fromDate: true, toDate: true, approved: true }
  });
  return ausencias.map((a) => ({ driverId: a.driverId, motivo: a.kind, aprobada: a.approved,
    desde: a.fromDate.toISOString().slice(0, 10), hasta: a.toDate.toISOString().slice(0, 10) }));
}

export default async function AdminPage({ searchParams }: { searchParams?: Promise<Query> }) {
  const user = await getCurrentAdminOrRedirect();
  const params = (await searchParams) ?? {};
  const ahora = Date.now();
  const hoy = ahoraEnArgentina(ahora).dia;
  const vista: Vista = params.vista === "semana" || params.vista === "mes" ? params.vista : "dia";
  const area = leerAreas(params.area);
  const recursos: Recursos = params.recursos === "choferes" ? "choferes" : "naves";
  const fecha = vista === "semana" ? leerSemana(params.semana) : vista === "mes" ? leerSemana(`${params.month}-01`) : leerSemana(params.date);
  const dia = fecha ?? hoy;
  const diaElegido = leerSemana(params.date);
  const foco = vista === "mes" && diaElegido?.slice(0, 7) === dia.slice(0, 7) ? diaElegido : dia;
  const busqueda = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const pagina = leerPagina(params.page);
  const lunes = lunesDe(dia);

  // El día se lee con el anterior y el siguiente: dónde quedó cada nave anoche y qué sale mañana temprano.
  const [desde, hasta] = vista === "dia" ? [sumarDias(dia, -1), sumarDias(dia, 1)]
    : vista === "semana" ? [lunes, sumarDias(lunes, 6)] : [diasDelMes(dia)[0], diasDelMes(dia).at(-1)!];

  const [servicios, { naves, choferes }, traslados, vencimientos, ausencias, alertas] = await Promise.all([
    cargarJornada(desde, hasta), opcionesParaAsignar(), vista === "dia" ? cargarTraslados() : {}, cargarVencimientos(desde, hasta),
    cargarAusencias(desde, hasta), prisma.panelAlert.findMany({
      where: { resolvedAt: null, fromDay: { lte: new Date((vista === "dia" ? dia : hasta) + "T00:00:00Z") } },
      select: { id: true, message: true, fromDay: true, vehicle: { select: { id: true, name: true } }, driver: { select: { id: true, name: true, email: true } } },
      orderBy: [{ fromDay: "desc" }, { createdAt: "desc" }, { id: "asc" }]
    })
  ]);

  const href = (en: string, tipo = vista, rubro = area) => hrefPanel(en, tipo, rubro, recursos, busqueda);
  const ocultos = { vista, area: area.join(",") || undefined, recursos: recursos === "choferes" ? recursos : undefined, q: busqueda };
  const buscador = <BuscadorDeRecursos dia={foco} vista={vista} area={area} recursos={recursos} busqueda={busqueda} />;

  return <AdminShell role={user.role} title="Panel" eyebrow="Operaciones" action={<LogoutButton />} notice={params.notice}>
    <div className="panel-herramientas">
      <SelectorDeVista actual={vista} opciones={[
        { id: "dia", etiqueta: "Día", href: href(foco, "dia") },
        { id: "semana", etiqueta: "Semana", href: href(foco, "semana") },
        { id: "mes", etiqueta: "Mes", href: href(foco, "mes") }
      ]} />
      <nav className="inline-actions" aria-label="Accesos rápidos">
        <a className="table-link" href="#alertas">Alertas</a>
        <Link className="table-link" href={`/admin/aeropuerto?date=${foco}`}>Ver vuelos</Link>
        <Link className="ghost-button" href="/admin/reservas/nueva">Nueva reserva</Link>
      </nav>
    </div>
    {vista === "dia" && <BarraDelDia key={dia} accion="/admin" fecha={dia} anterior={href(sumarDias(dia, -1))}
      siguiente={href(sumarDias(dia, 1))} ocultos={ocultos}>{buscador}</BarraDelDia>}
    {vista === "semana" && <BarraDeSemana key={lunes} accion="/admin" lunes={lunes} rango={etiquetaDeSemana(lunes)}
      anterior={href(sumarDias(lunes, -7))} siguiente={href(sumarDias(lunes, 7))} ocultos={ocultos}>{buscador}</BarraDeSemana>}
    {vista === "mes" && <BarraDelMes key={dia} accion="/admin" mes={dia.slice(0, 7)}
      anterior={href(mesVecino(dia, -1))} siguiente={href(mesVecino(dia, 1))} ocultos={ocultos}>{buscador}</BarraDelMes>}
    <nav aria-label="Tipos de servicio" className="panel-servicios">
      <span>Servicios</span>
      <Link scroll={false} aria-current={!area.length ? "true" : undefined} href={hrefPanel(foco, vista, [], recursos, busqueda)}>Todos</Link>
      {AREAS_DEL_PANEL.map((id) => <Link key={id} scroll={false} aria-label={`${area.includes(id) ? "Quitar" : "Ver"} ${ETIQUETA_AREA[id]}`}
        aria-current={area.includes(id) ? "true" : undefined} href={href(foco, vista, alternarArea(area, id))}>
        <span aria-hidden="true">{area.includes(id) ? "✓" : "+"}</span> {ETIQUETA_AREA[id]}</Link>)}
    </nav>
    <AlertasDeLaJornada key={foco + recursos} recursos={recursos}>
    <AlertasDelPanel dia={foco} naves={naves} choferes={choferes}
      busqueda={busqueda} desde={vista === "dia" ? dia : desde} hasta={vista === "dia" ? dia : hasta}
      vencimientos={vencimientos} ausencias={ausencias}
      alertas={alertas.map((a) => ({ id: a.id, mensaje: a.message, fecha: a.fromDay.toISOString().slice(0, 10),
        tipo: a.vehicle ? "naves" : "choferes", recurso: a.vehicle?.id ?? a.driver!.id, nombre: a.vehicle?.name ?? a.driver?.name ?? a.driver!.email }))} />

    <PanelJornada vista={vista} dia={dia} area={area} recursos={recursos} busqueda={busqueda} pagina={pagina}
      servicios={servicios} naves={naves} choferes={choferes.map(({ id, label }) => ({ id, label }))} traslados={traslados}
      vencimientos={vencimientos} ausencias={ausencias} ahora={ahora} />

    </AlertasDeLaJornada>
  </AdminShell>;
}
