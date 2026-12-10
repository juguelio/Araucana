import { canRegisterManualPayment } from "@/lib/booking/admin-price";
import { prisma } from "@/lib/db/prisma";
import { camposHorarioDeVuelo } from "@/lib/airport/effective-time";
import { horaConocida } from "@/lib/booking/admin-travel-order";
import { adminReservationWhere, argentinaDateKey, argentinaDayStart, travelDayKey } from "@/lib/booking/admin-filters";
import { DISABILITY_DOCUMENT_PROVIDER } from "@/lib/booking/disability-fare";
import { plataDelViaje } from "@/lib/clients/clientes-corporativos";
import { appliedPaymentCents } from "@/lib/payments/currency";
import type { AccountingPeriod } from "./types";

export const serviciosDeCobro = {
  especiales: "Viajes especiales", aeropuerto: "Aeropuerto", publico: "Servicio público",
  chapelco: "Cerro Chapelco", excursiones: "Excursiones"
} as const;
export type ServicioDeCobro = keyof typeof serviciosDeCobro;
export type Pendiente = { servicio: ServicioDeCobro; fecha: string; nombre: string; href: string; moneda: string; saldo: number | null; accionReserva?: "cobrar" | "revisar" | "editar" };

type Reserva = { totalCents: number; currency: string; status: string;
  payment: { status: string; provider: string; currency: string; amountCents: number; appliedCents?: number | null } | null };

export function saldoDeReserva({ totalCents, currency, payment, status }: Reserva): number | null {
  if (status === "CANCELLED" || status === "DOCUMENTATION_PENDING" || payment?.provider.toUpperCase() === DISABILITY_DOCUMENT_PROVIDER || totalCents === 0) return 0;
  if (payment?.status !== "APPROVED") return totalCents;
  const aplicado = appliedPaymentCents(currency, payment);
  return aplicado === null ? null : Math.max(0, totalCents - aplicado);
}

export function sumarPendientes(filas: readonly Pendiente[]) {
  const totales = new Map<string, number>();
  for (const fila of filas) {
    if (fila.saldo !== null && fila.saldo > 0) totales.set(fila.moneda, (totales.get(fila.moneda) ?? 0) + fila.saldo);
  }
  return [...totales].sort(([a], [b]) => a.localeCompare(b));
}

export async function pendientesDelMes(periodo: AccountingPeriod): Promise<Pendiente[]> {
  const desde = periodo.from.toISOString().slice(0, 10);
  const hasta = new Date(+periodo.to - 1).toISOString().slice(0, 10);
  const mes = desde.slice(0, 7);
  const [reservas, viajes, excursiones] = await Promise.all([
    prisma.reservation.findMany({
      where: { ...adminReservationWhere({ vista: "todas", date: desde, until: hasta }), status: { in: ["CONFIRMED", "PENDING_PAYMENT"] }, totalCents: { gt: 0 } },
      select: { code: true, shortCode: true, bookingMode: true, totalCents: true, currency: true, status: true,
        payment: { select: { status: true, provider: true, currency: true, amountCents: true, appliedCents: true, receiptBlobPathname: true } },
        passenger: { select: { firstName: true, lastName: true } }, airportDetails: { select: { serviceDate: true, flight: { select: camposHorarioDeVuelo } } },
        chapelcoDetails: { select: { serviceDate: true } }, schedule: { select: { departureAt: true } } }
    }),
    prisma.specialTrip.findMany({
      where: { serviceDate: { gte: periodo.from, lt: periodo.to }, status: { not: "CANCELLED" }, billingMode: { not: "INCLUDED" } },
      select: { id: true, client: true, serviceDate: true, destinationSearch: true, billingMode: true, status: true, totalCents: true, currency: true, payments: true }
    }),
    prisma.excursionBooking.findMany({
      where: { departureAt: { gte: argentinaDayStart(desde), lt: argentinaDayStart(periodo.to.toISOString().slice(0, 10)) }, status: "PENDING_PAYMENT", totalCents: { gt: 0 } },
      select: { excursionId: true, departureAt: true, shortCode: true, currency: true, totalCents: true, excursion: { select: { name: true } } }
    })
  ]);
  const filas: Pendiente[] = [];
  for (const r of reservas) {
    const saldo = saldoDeReserva(r);
    const fecha = travelDayKey(r.chapelcoDetails?.serviceDate, horaConocida(r) ?? r.airportDetails?.serviceDate);
    if (saldo === 0 || !fecha || !fecha.startsWith(mes)) continue;
    const servicio = r.airportDetails || r.bookingMode === "AIRPORT" ? "aeropuerto" : r.chapelcoDetails || r.bookingMode === "CHAPELCO" ? "chapelco" : "publico";
    const revisar = r.status === "PENDING_PAYMENT" && r.payment?.status === "PENDING" && Boolean(r.payment.receiptBlobPathname);
    const accionReserva = revisar ? "revisar" : canRegisterManualPayment(r.status, r.totalCents, r.payment) ? "cobrar" : "editar";
    filas.push({ accionReserva, servicio, fecha, nombre: `${r.passenger.firstName} ${r.passenger.lastName} · ${r.shortCode}`, moneda: r.currency, saldo, href: `/admin/reservas/${r.code}` });
  }
  for (const v of viajes) {
    const { saldo } = plataDelViaje(v);
    if (saldo !== null && saldo <= 0) continue;
    filas.push({ servicio: "especiales", fecha: v.serviceDate.toISOString().slice(0, 10), nombre: [v.client, v.destinationSearch.split("\n").filter(Boolean).join(" · ")].filter(Boolean).join(" · "),
      href: `/admin/contabilidad?${new URLSearchParams({ month: mes, seccion: "viajes", cliente: v.client })}#viaje-${v.id}`, moneda: v.currency, saldo });
  }
  for (const e of excursiones) {
    const fecha = argentinaDateKey(e.departureAt);
    filas.push({ servicio: "excursiones", fecha, nombre: `${e.excursion.name} · ${e.shortCode}`, moneda: e.currency, saldo: e.totalCents,
      href: `/admin/excursiones/planilla?${new URLSearchParams({ date: fecha, excursion: e.excursionId })}` });
  }
  return filas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre, "es") || a.href.localeCompare(b.href));
}
