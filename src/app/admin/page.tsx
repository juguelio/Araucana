import { AdminShell } from "@/components/admin-shell";
import { BarraDelDia, BarraDelMes, BarraDeSemana, ChipsDeFiltro, SelectorDeVista } from "@/components/modulo/modulo";
import { leerPagina } from "@/lib/admin/list-order";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { countAdminReservations, listPublicRoutes } from "@/lib/booking/repository";
import { getAdminOperationsSummary } from "@/lib/booking/operations";
import { prisma } from "@/lib/db/prisma";
import { opcionesParaAsignar } from "@/lib/fleet/opciones";
import { cargarJornada } from "@/lib/operations/cargar-jornada";
import { lugarDeJornada } from "@/lib/operations/jornada";
import { etiquetaDeSemana, leerSemana, lunesDe, sumarDias } from "@/lib/school-runs/week";
import { LogoutButton } from "./logout-button";
import { AREAS_DEL_PANEL, ETIQUETA_AREA, ahoraEnArgentina, diasDelMes, esArea, hrefPanel, mesVecino, type Recursos, type Vista } from "./panel-datos";
import { claveDeTramo } from "./panel-disponibilidad";
import { BuscadorDeRecursos, PanelJornada, type Ausencia, type Vencimiento } from "./panel-jornada";
import { AccesosRapidos, ResumenComercial } from "./resumen-comercial";
import "./panel.css";
import "./panel-jornada.css";

type Query = { vista?: string; date?: string; semana?: string; month?: string; area?: string; recursos?: string; q?: string; page?: string; notice?: string };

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
  const area = esArea(params.area) ? params.area : undefined;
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

  const [servicios, { naves, choferes }, traslados, vencimientos, ausencias, rutas, reservas, operaciones] = await Promise.all([
    cargarJornada(desde, hasta), opcionesParaAsignar(), vista === "dia" ? cargarTraslados() : {}, cargarVencimientos(desde, hasta),
    cargarAusencias(desde, hasta), listPublicRoutes(), countAdminReservations(), getAdminOperationsSummary()
  ]);

  const href = (en: string, tipo = vista, rubro = area) => hrefPanel(en, tipo, rubro, recursos, busqueda);
  const ocultos = { vista, area, recursos: recursos === "choferes" ? recursos : undefined, q: busqueda };
  const buscador = <BuscadorDeRecursos dia={foco} vista={vista} area={area} recursos={recursos} busqueda={busqueda} />;

  return <AdminShell role={user.role} title="Panel" eyebrow="Gestión comercial y operativa" action={<LogoutButton />} notice={params.notice}>
    <p className="panel-session muted">Sesión de {user.email}</p>
    <AccesosRapidos operaciones={operaciones} />

    <SelectorDeVista actual={vista} opciones={[
      { id: "dia", etiqueta: "Día", href: href(foco, "dia") },
      { id: "semana", etiqueta: "Semana", href: href(foco, "semana") },
      { id: "mes", etiqueta: "Mes", href: href(foco, "mes") }
    ]} />
    {vista === "dia" && <BarraDelDia key={dia} accion="/admin" fecha={dia} anterior={href(sumarDias(dia, -1))}
      siguiente={href(sumarDias(dia, 1))} ocultos={ocultos}>{buscador}</BarraDelDia>}
    {vista === "semana" && <BarraDeSemana key={lunes} accion="/admin" lunes={lunes} rango={etiquetaDeSemana(lunes)}
      anterior={href(sumarDias(lunes, -7))} siguiente={href(sumarDias(lunes, 7))} ocultos={ocultos}>{buscador}</BarraDeSemana>}
    {vista === "mes" && <BarraDelMes key={dia} accion="/admin" mes={dia.slice(0, 7)}
      anterior={href(mesVecino(dia, -1))} siguiente={href(mesVecino(dia, 1))} ocultos={ocultos}>{buscador}</BarraDelMes>}
    <ChipsDeFiltro etiqueta="Área de servicio" actual={area ?? "todas"} filtros={[
      { id: "todas", etiqueta: "Todas las áreas", href: hrefPanel(foco, vista, undefined, recursos, busqueda) },
      ...AREAS_DEL_PANEL.map((id) => ({ id, etiqueta: ETIQUETA_AREA[id], href: href(foco, vista, id) }))
    ]} />

    <PanelJornada vista={vista} dia={dia} area={area} recursos={recursos} busqueda={busqueda} pagina={pagina}
      servicios={servicios} naves={naves} choferes={choferes.map(({ id, label }) => ({ id, label }))} traslados={traslados}
      vencimientos={vencimientos} ausencias={ausencias} ahora={ahora} />

    <ResumenComercial operaciones={operaciones} rutas={rutas.length} reservas={reservas} />
  </AdminShell>;
}
