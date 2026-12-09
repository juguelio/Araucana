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
import { ahoraEnArgentina, areasPorDefecto, diasDelMes, leerAreas, hrefPanel, mesVecino, type Agrupacion, type Vista } from "./panel-datos";
import { alertaDeChofer } from "@/lib/vehicles/alerta-de-chofer";
import { alertaDeNave } from "@/lib/vehicles/alerta-de-nave";
import { claveDeTramo } from "./panel-disponibilidad";
import { BuscadorDeRecursos, FiltrosDeServicio, PanelJornada, type Ausencia, type Vencimiento } from "./panel-jornada";
import { AlertasDelPanel, AlertasDeLaJornada } from "./alertas-del-panel";
import { AccesosRapidos, CifrasDelPanel } from "./resumen-comercial";
import { countAdminReservations, listPublicRoutes } from "@/lib/booking/repository";
import { getAdminOperationsSummary } from "@/lib/booking/operations";
import { plataPorMoneda } from "@/lib/clients/clientes-corporativos";
import { enPesos } from "@/app/admin/clientes/corporativos/formato";
import { wherePedidoWebPendiente } from "@/lib/special-trips/pedido-web";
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
  const area = params.area === undefined ? areasPorDefecto() : leerAreas(params.area);
  const recursos: Agrupacion = params.recursos === "choferes" || params.recursos === "servicios" ? params.recursos : "naves";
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

  const [servicios, { naves, choferes }, traslados, vencimientos, ausencias, alertas, rutas, reservas, operaciones, viajesEspeciales, pedidosWeb] = await Promise.all([
    cargarJornada(desde, hasta), opcionesParaAsignar(), vista === "dia" ? cargarTraslados() : {}, cargarVencimientos(desde, hasta),
    cargarAusencias(desde, hasta), prisma.panelAlert.findMany({
      where: { resolvedAt: null, fromDay: { lte: new Date((vista === "dia" ? dia : hasta) + "T00:00:00Z") } },
      select: { id: true, message: true, fromDay: true, vehicle: { select: { id: true, name: true } }, driver: { select: { id: true, name: true, email: true } } },
      orderBy: [{ fromDay: "desc" }, { createdAt: "desc" }, { id: "asc" }]
    }),
    listPublicRoutes(), countAdminReservations(), getAdminOperationsSummary(),
    // Lo que facturan los viajes especiales del mes, para los números del panel (5-dic).
    prisma.specialTrip.findMany({
      where: { serviceDate: { gte: new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1, 1)),
                              lt: new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)), 1)) } },
      select: { id: true, status: true, billingMode: true, currency: true, totalCents: true, payments: true, serviceDate: true, client: true, invoice: true }
    }),
    // Pedidos de viaje especial que entraron por la web y todavía esperan cotización (8-dic).
    prisma.specialTrip.count({ where: wherePedidoWebPendiente() })
  ]);

  const href = (en: string, tipo = vista, rubro = area) => hrefPanel(en, tipo, rubro, recursos, busqueda);
  const ocultos = { vista, area: area.join(",") || undefined, recursos: recursos === "naves" ? undefined : recursos, q: busqueda };
  const fechaDeControl = new Date(foco + "T00:00:00Z");
  const papeles = [
    ...naves.flatMap((n) => {
      const papel = alertaDeNave(n, fechaDeControl);
      return papel ? [{ recurso: n.id, tipo: "naves" as const, nombre: n.name, ...papel }] : [];
    }),
    ...choferes.flatMap((c) => {
      const papel = alertaDeChofer(c, fechaDeControl);
      return papel ? [{ recurso: c.id, tipo: "choferes" as const, nombre: c.label, ...papel }] : [];
    })
  ];
  // Lo que no puede salir el día que se mira: naves y choferes con papeles vencidos (#505). Lo próximo a vencer queda en las alertas.
  const restricciones = {
    naves: Object.fromEntries(papeles.filter((p) => p.tipo === "naves" && p.level === "vencido").map((p) => [p.recurso, p.label])),
    choferes: Object.fromEntries(papeles.filter((p) => p.tipo === "choferes" && p.level === "vencido").map((p) => [p.recurso, p.label]))
  };
  const alertasDelPanel = <AlertasDelPanel dia={foco} naves={naves} choferes={choferes}
    busqueda={busqueda} desde={vista === "dia" ? dia : desde} hasta={vista === "dia" ? dia : hasta}
    papeles={papeles} ausencias={ausencias}
    alertas={alertas.map((a) => ({ id: a.id, mensaje: a.message, fecha: a.fromDay.toISOString().slice(0, 10),
      tipo: a.vehicle ? "naves" : "choferes", recurso: a.vehicle?.id ?? a.driver!.id, nombre: a.vehicle?.name ?? a.driver?.name ?? a.driver!.email }))} />;
  const buscador = <BuscadorDeRecursos dia={foco} vista={vista} area={area} recursos={recursos} busqueda={busqueda} />;

  return <AdminShell role={user.role} title="Panel" eyebrow="Operaciones" action={<LogoutButton />} notice={params.notice}>
    <div className="panel-herramientas">
      <SelectorDeVista actual={vista} opciones={[
        { id: "dia", etiqueta: "Día", href: href(foco, "dia") },
        { id: "semana", etiqueta: "Semana", href: href(foco, "semana") },
        { id: "mes", etiqueta: "Mes", href: href(foco, "mes") }
      ]} />
      {/* Ver vuelos y Nueva reserva viven en los accesos rápidos de abajo: acá no se repiten (3-dic). */}
      <nav className="inline-actions" aria-label="Alertas de la jornada">
        <a className="table-link" href="#alertas">Alertas</a>
      </nav>
    </div>
    <AccesosRapidos operaciones={operaciones} pedidosWeb={pedidosWeb} flota={{
      navesRestringidas: Object.keys(restricciones.naves).length,
      choferesNoDisponibles: new Set([...Object.keys(restricciones.choferes),
        ...ausencias.filter((a) => a.aprobada && a.desde <= foco && foco <= a.hasta).map((a) => a.driverId)]).size
    }} />
    {vista === "dia" && <BarraDelDia key={dia} accion="/admin" fecha={dia} anterior={href(sumarDias(dia, -1))}
      siguiente={href(sumarDias(dia, 1))} ocultos={ocultos}>{buscador}</BarraDelDia>}
    {vista === "semana" && <BarraDeSemana key={lunes} accion="/admin" lunes={lunes} rango={etiquetaDeSemana(lunes)}
      anterior={href(sumarDias(lunes, -7))} siguiente={href(sumarDias(lunes, 7))} ocultos={ocultos}>{buscador}</BarraDeSemana>}
    {vista === "mes" && <BarraDelMes key={dia} accion="/admin" mes={dia.slice(0, 7)}
      anterior={href(mesVecino(dia, -1))} siguiente={href(mesVecino(dia, 1))} ocultos={ocultos}>{buscador}</BarraDelMes>}
    {vista !== "dia" && <FiltrosDeServicio dia={foco} vista={vista} area={area} recursos={recursos} busqueda={busqueda}/>}
    <AlertasDeLaJornada key={foco + recursos} recursos={recursos === "choferes" ? recursos : "naves"}>
    <PanelJornada vista={vista} dia={dia} area={area} recursos={recursos} busqueda={busqueda} pagina={pagina}
      servicios={servicios} naves={naves} choferes={choferes.map(({ id, label }) => ({ id, label }))} traslados={traslados}
      vencimientos={vencimientos} ausencias={ausencias} ahora={ahora}
      restricciones={restricciones} telefonos={Object.fromEntries(choferes.map((c) => [c.id, c.telefono]))}
      alertas={vista === "dia" ? alertasDelPanel : undefined} />
    {vista !== "dia" && alertasDelPanel}
    </AlertasDeLaJornada>
    <CifrasDelPanel operaciones={operaciones} rutas={rutas.length} reservas={reservas} viajesEspeciales={(() => {
      const pesos = enPesos(plataPorMoneda(viajesEspeciales));
      return { facturado: pesos?.facturado ?? 0, saldo: pesos?.saldo ?? 0, viajes: pesos?.viajes ?? 0 };
    })()} />
  </AdminShell>;
}
