import { airportWindowCandidates } from "@/lib/airport/window-query";
import { dayRange, localDateKey, shiftDateKey } from "@/lib/operations/day-board";
import { airportServiceWindow } from "@/lib/airport/service-window";
import { schoolTripWindow } from "./school-trip-conflicts";
import { leerTurno } from "@/lib/school-runs/dia";
import { horarioVisibleDelVuelo } from "@/lib/airport/effective-time";
import { prisma } from "@/lib/db/prisma";
import type { ServicioDelDia } from "./tablero-choferes";

type ServicioDeCalendario = Omit<ServicioDelDia, "vehicleId"> & { vehicleId: string | null };

const hora = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Salta" });
const lugar = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim() === "san martin de los andes" ? "San Martín" : texto;

/**
 * Todos los servicios con nave de un día (YYYY-MM-DD, Argentina), uno por nave y servicio: salidas
 * (la nave principal y cada una sumada), combis de aeropuerto, naves de viajes especiales y turnos de
 * Chapelco. Cada uno con su chofer (o sin chofer) y el tramo en que la nave está ocupada.
 */
export async function cargarServiciosDelDia(dia: string): Promise<ServicioDelDia[]> {
  const servicios = (await cargarServiciosPorDia(dia, dia, false)).get(dia) ?? [];
  return servicios.filter((servicio): servicio is ServicioDelDia => servicio.vehicleId !== null);
}

export async function cargarServiciosPorDia(primero: string, ultimo: string, incluirSalidasEnCurso = true) {
  const { from: inicio } = dayRange(primero);
  const { to: fin } = dayRange(ultimo);
  const fechas = { gte: new Date(primero), lte: new Date(ultimo) };
  const estadoActivo = { notIn: ["CANCELLED", "CANCELED", "CLOSED"] };

  const [salidas, vuelos, viajes, chapelco, concesiones] = await Promise.all([
    prisma.schedule.findMany({
      where: {
        departureAt: { lt: fin }, status: estadoActivo,
        ...(incluirSalidasEnCurso ? { OR: [{ departureAt: { gte: inicio } }, { arrivalAt: { gt: inicio } }] } : { departureAt: { gte: inicio } })
      },
      select: {
        id: true, routeId: true, departureAt: true, arrivalAt: true, vehicleId: true, driverId: true,
        route: { select: { from: true, to: true } },
        extraUnits: { select: { id: true, vehicleId: true, driverId: true } }
      }
    }),
    prisma.airportVehicleAssignment.findMany({
      where: { flight: airportWindowCandidates(inicio, fin) },
      select: {
        id: true, vehicleId: true, driverId: true, flightId: true,
        flight: { select: { number: true, direction: true, scheduledAt: true, estimatedAt: true, source: true, pickupStartInitialAt: true, pickupStartOverrideAt: true, status: true } }
      }
    }),
    prisma.specialTripAssignment.findMany({
      where: { startsAt: { lt: fin }, endsAt: { gt: inicio }, trip: { status: { not: "CANCELLED" } } },
      select: { id: true, tripId: true, vehicleId: true, driverId: true, startsAt: true, endsAt: true, trip: { select: { client: true } } }
    }),
    prisma.chapelcoVehicleDuty.findMany({
      where: { status: "ACTIVE", operationDay: { serviceDate: fechas, status: { not: "CANCELLED" } } },
      select: { id: true, vehicleId: true, driverId: true, operationDay: { select: { serviceDate: true } } }
    }),
    prisma.schoolRun.findMany({
      where: { serviceDate: fechas, OR: [{ vehicleId: { not: null } }, { driverId: { not: null } }, { extraUnits: { some: {} } }] },
      select: { id: true, vehicleId: true, driverId: true, serviceDate: true, routeName: true, shift: true, extraUnits: { select: { vehicleId: true, driverId: true } } }
    })
  ]);

  const servicios = new Map<string, ServicioDeCalendario[]>();
  function agregar(dia: string, servicio: ServicioDeCalendario) {
    const delDia = servicios.get(dia);
    if (delDia) delDia.push(servicio);
    else servicios.set(dia, [servicio]);
  }
  function agregarPorOcupacion(servicio: ServicioDeCalendario) {
    const inicioLocal = localDateKey(servicio.desde);
    for (let dia = inicioLocal < primero ? primero : inicioLocal; dia <= ultimo && dayRange(dia).from < servicio.hasta; dia = shiftDateKey(dia, 1)) {
      agregar(dia, servicio);
    }
  }
  for (const salida of salidas) {
    const dia = localDateKey(salida.departureAt);
    const titulo = `${lugar(salida.route.from)} → ${lugar(salida.route.to)}`;
    const href = `/admin/servicio-publico?vista=dia&fecha=${dia}`;
    const agregarSalida = (servicio: ServicioDeCalendario) => {
      if (incluirSalidasEnCurso && servicio.hasta > servicio.desde) agregarPorOcupacion(servicio);
      else if (dia >= primero) agregar(dia, servicio);
    };
    if (salida.vehicleId || salida.driverId) agregarSalida({
      clave: `salida:${salida.id}`, area: "SERVICIO_PUBLICO", vehicleId: salida.vehicleId, driverId: salida.driverId,
      desde: salida.departureAt, hasta: salida.arrivalAt, titulo, href, asignableDesdeChoferes: Boolean(salida.vehicleId)
    });
    for (const unidad of salida.extraUnits) {
      agregarSalida({
        clave: `unidad:${unidad.id}`, area: "SERVICIO_PUBLICO", vehicleId: unidad.vehicleId, driverId: unidad.driverId,
        desde: salida.departureAt, hasta: salida.arrivalAt, titulo: `${titulo} (nave sumada)`, href, asignableDesdeChoferes: true
      });
    }
  }
  for (const asignacion of vuelos) {
    const ventana = airportServiceWindow(asignacion.flight);
    if (ventana.startsAt >= fin || ventana.endsAt <= inicio) continue;
    agregarPorOcupacion({
      clave: `vuelo:${asignacion.id}`, area: "AEROPUERTO", vehicleId: asignacion.vehicleId, driverId: asignacion.driverId,
      desde: ventana.startsAt, hasta: ventana.endsAt,
      titulo: `${asignacion.flight.direction === "ARRIVAL" ? "Arribo" : "Partida"} ${asignacion.flight.number} (${horarioVisibleDelVuelo(asignacion.flight)})`,
      href: `/admin/aeropuerto?date=${localDateKey(asignacion.flight.scheduledAt)}#vuelo-${asignacion.flightId}`,
      asignableDesdeChoferes: true
    });
  }
  for (const viaje of viajes) {
    agregarPorOcupacion({
      clave: `viaje:${viaje.id}`, area: "VIAJE_ESPECIAL", vehicleId: viaje.vehicleId, driverId: viaje.driverId,
      desde: viaje.startsAt, hasta: viaje.endsAt, titulo: viaje.trip.client, href: `/admin/viajes-especiales/${viaje.tripId}`,
      asignableDesdeChoferes: true
    });
  }
  for (const turno of chapelco) {
    const dia = turno.operationDay.serviceDate.toISOString().slice(0, 10);
    agregar(dia, {
      clave: `chapelco:${turno.id}`, area: "CHAPELCO", vehicleId: turno.vehicleId, driverId: turno.driverId,
      desde: new Date(`${dia}T08:00:00-03:00`), hasta: new Date(`${dia}T18:00:00-03:00`), titulo: "Chapelco",
      href: `/admin/chapelco?date=${dia}`, asignableDesdeChoferes: false
    });
  }
  for (const run of concesiones) {
    const dia = run.serviceDate.toISOString().slice(0, 10);
    const { to: finDelDia } = dayRange(dia);
    const window = schoolTripWindow(dia, run.shift);
    for (const unit of [run, ...(run.extraUnits ?? [])]) {
      if (!unit.vehicleId && !unit.driverId) continue;
      agregar(dia, {
        clave: unit === run ? `concesion:${run.id}` : `concesion:${run.id}:${unit.vehicleId}`, area: "CONCESION", titulo: run.routeName, turno: leerTurno(run.shift).etiqueta,
        // Una concesión sin horario cuenta en la jornada sin sumar horas ni dibujar un bloque.
        desde: window?.startsAt ?? finDelDia, hasta: window?.endsAt ?? finDelDia,
        vehicleId: unit.vehicleId, driverId: unit.driverId, href: `/admin/escolares/${run.id}`, asignableDesdeChoferes: false
      });
    }
  }
  return servicios;
}
