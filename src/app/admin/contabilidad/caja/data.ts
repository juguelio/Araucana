import { prisma } from "@/lib/db/prisma";
import { cobradoresDeReservas, resumenDeCaja, type Cobrador, type ResumenCaja } from "@/lib/accounting/caja-detalle";
import { agruparPorVuelo } from "@/lib/accounting/caja-vuelos";
import { camposHorarioDeVuelo } from "@/lib/airport/effective-time";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { enHoraArgentina } from "@/lib/accounting/period";
import { getAccountingReport } from "@/lib/accounting/service";
import type { AccountingPeriod } from "@/lib/accounting/types";
import { rangoDePagina } from "@/lib/admin/list-order";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { etiquetaDeConcesion } from "@/lib/school-runs/kinds";

async function leerCobradores(reservas: string[]) {
  if (!reservas.length) return new Map<string, Cobrador>();
  const registros = await prisma.auditLog.findMany({
    where: { entity: "RESERVATION", entityId: { in: reservas },
      action: { in: ["PAYMENT_REGISTERED", "PAYMENT_APPROVED", "PAYMENT_REVERSED", "PAYMENT_REJECTED"] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { entityId: true, actorId: true, actorName: true, actorRole: true, action: true }
  });
  // Los enlaces de la orden firmada guardan el identificador del chofer, pero no su nombre.
  const ids = new Set(registros.flatMap(r => r.actorRole === "DRIVER" && r.actorId && !r.actorName?.trim() ? [r.actorId] : []));
  const personas = ids.size ? await prisma.user.findMany({
    where: { id: { in: [...ids] } }, select: { id: true, name: true, email: true }
  }) : [];
  return cobradoresDeReservas(registros, new Map(personas.map(p => [p.id, p.name?.trim() || p.email])));
}

function filtroExcursiones(periodo: AccountingPeriod) {
  const limite = enHoraArgentina(periodo);
  return { status: { not: "CANCELLED" }, departureAt: { gte: limite.from, lt: limite.to } };
}

export async function datosCaja(periodo: AccountingPeriod, solicitada: string, opciones: { detalle: boolean; conCobradores: boolean }) {
  const [report, concesiones, ventas] = await Promise.all([
    getAccountingReport({ period: periodo, cashView: opciones.detalle ? "detail" : "summary" }),
    prisma.schoolRun.count({ where: { serviceDate: { gte: periodo.from, lt: periodo.to } } }),
    prisma.excursionBooking.groupBy({
      by: ["currency"], where: filtroExcursiones(periodo), _sum: { totalCents: true }, _count: { _all: true }
    })
  ]);
  const disponibles = new Set([...report.incomes, ...report.expenses, ...ventas].map(f => f.currency || "ARS"));
  const monedas = [...disponibles].sort((a, b) => Number(b === "ARS") - Number(a === "ARS") || a.localeCompare(b));
  const moneda = disponibles.has(solicitada) ? solicitada : monedas[0] ?? "ARS";
  const cobradores = await leerCobradores(opciones.conCobradores ? report.incomes
    .filter(i => i.source === "reservation" && i.paymentStatus === "APPROVED" && (i.currency || "ARS") === moneda)
    .map(i => i.id) : []);
  const venta = ventas.find(v => v.currency === moneda);
  return {
    resumen: resumenDeCaja(report.incomes, report.expenses, moneda, cobradores), monedas, concesiones,
    excursiones: { cantidad: venta?._count._all ?? 0, importe: venta?._sum.totalCents ?? 0 }
  };
}

export type DatosCaja = Awaited<ReturnType<typeof datosCaja>>;

const camposVuelo = {
  id: true, number: true, direction: true, origin: true, destination: true, ...camposHorarioDeVuelo
} as const;

export async function vuelosCaja(periodo: AccountingPeriod, resumen: ResumenCaja, dia: string, medio: string) {
  const cobros = resumen.movimientos.filter(m => m.tipo === "cobro" && m.servicio === "aeropuerto");
  const { from, to } = enHoraArgentina(periodo);
  const rango = { gte: from, lt: to };
  const operativo = { status: { notIn: ["CANCELLED", "DIVERTED"] }, source: { not: "RETIRADO" } };
  // Como en la orden de servicio, también hay viajes con nave asignada y sin cobros.
  // Los traslados con pagos se resuelven por reserva, inclusive si se cancelaron.
  const [traslados, asignados] = await Promise.all([
    prisma.airportReservationDetails.findMany({
      where: { OR: [
        { reservationId: { in: cobros.map(c => c.id) } },
        { reservation: { status: { not: "CANCELLED" } }, OR: [
          { serviceDate: rango, OR: [{ flightId: null }, { flight: operativo }] },
          { flight: { ...operativo, OR: [{ scheduledAt: rango }, { estimatedAt: rango }] } }
        ] }
      ] },
      select: { reservationId: true, flightNumber: true, direction: true, serviceDate: true, flight: { select: camposVuelo } }
    }),
    prisma.flight.findMany({
      where: { OR: [{ scheduledAt: rango }, { estimatedAt: rango }], ...operativo, number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] },
        assignments: { some: { privateReservationId: null } } },
      select: camposVuelo
    })
  ]);
  return agruparPorVuelo(cobros, traslados, asignados, dia, medio);
}

export async function actividadCaja(tipo: "concesiones" | "excursiones", periodo: AccountingPeriod, datos: DatosCaja, pagina: number) {
  const rango = rangoDePagina(tipo === "concesiones" ? datos.concesiones : datos.excursiones.cantidad, pagina, 20);
  const paginado = { take: 20, skip: rango.skip };
  if (tipo === "concesiones") {
    const recorridos = await prisma.schoolRun.findMany({
      where: { serviceDate: { gte: periodo.from, lt: periodo.to } }, ...paginado,
      orderBy: [{ serviceDate: "desc" }, { routeName: "asc" }, { id: "asc" }],
      select: { id: true, serviceDate: true, kind: true, routeName: true, shift: true }
    });
    return { rango, filas: recorridos.map(r => ({ id: r.id, fecha: r.serviceDate.toISOString().slice(0, 10),
      titulo: r.routeName, detalle: etiquetaDeConcesion(r.kind), estado: r.shift, importe: null })) };
  }
  const ventas = await prisma.excursionBooking.findMany({
    where: { ...filtroExcursiones(periodo), currency: datos.resumen.moneda }, ...paginado,
    orderBy: [{ departureAt: "desc" }, { id: "asc" }],
    select: { id: true, departureAt: true, shortCode: true, excursion: { select: { name: true } }, totalCents: true, status: true }
  });
  return { rango, filas: ventas.map(v => ({ id: v.id, fecha: argentinaDateKey(v.departureAt), titulo: v.excursion.name,
    detalle: v.shortCode, estado: v.status === "CONFIRMED" ? "Confirmada" : v.status === "PENDING_PAYMENT" ? "Pago pendiente" : v.status,
    importe: v.totalCents })) };
}
