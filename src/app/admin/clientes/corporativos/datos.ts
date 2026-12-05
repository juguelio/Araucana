/**
 * Lo que leen las dos pantallas de clientes corporativos: los viajes especiales con su plata y las
 * fichas de Clientes. Los viajes se filtran por la fecha en que salen (`serviceDate`, una fecha sin hora).
 */
import { prisma } from "@/lib/db/prisma";
import type { ViajeContable } from "@/lib/clients/clientes-corporativos";

export type ViajeDeCliente = ViajeContable & { destino: string; pasajeros: number | null; paymentStatus: string | null };

const ZONA_AR = -3 * 3_600_000;
export const anioActual = () => new Date(Date.now() + ZONA_AR).getUTCFullYear();
export function leerAnio(valor: string | undefined): number {
  const anio = Number(valor);
  return Number.isInteger(anio) && anio >= 2000 && anio <= 2100 ? anio : anioActual();
}

const seleccion = {
  id: true, client: true, serviceDate: true, status: true, billingMode: true, currency: true, totalCents: true,
  payments: true, invoice: true, paymentStatus: true, destinationSearch: true, passengers: true
} as const;

type Fila = { id: string; client: string; serviceDate: Date; status: string; billingMode: string; currency: string; totalCents: number | null;
  payments: unknown; invoice: string | null; paymentStatus: string | null; destinationSearch: string; passengers: number | null };

const aViaje = (fila: Fila): ViajeDeCliente => ({
  ...fila, destino: fila.destinationSearch.split("\n").map((d) => d.trim()).filter(Boolean).join(" · ") || "Sin destino", pasajeros: fila.passengers
});

/** Los viajes de un año, de todos los clientes. */
export async function viajesDelAnio(anio: number): Promise<ViajeDeCliente[]> {
  const filas = await prisma.specialTrip.findMany({
    where: { serviceDate: { gte: new Date(Date.UTC(anio, 0, 1)), lt: new Date(Date.UTC(anio + 1, 0, 1)) } },
    orderBy: { serviceDate: "desc" },
    select: seleccion
  });
  return filas.map(aViaje);
}

/** Todos los viajes cuyo cliente escrito coincide con la clave (sin acentos ni mayúsculas). */
export async function viajesDelCliente(esElCliente: (escrito: string) => boolean): Promise<ViajeDeCliente[]> {
  // El nombre es texto libre: se trae sólo `client` de todos los viajes y se compara acá, porque la base
  // no compara sin acentos. Después se leen completos los que coinciden.
  const nombres = await prisma.specialTrip.findMany({ select: { id: true, client: true } });
  const ids = nombres.filter((v) => esElCliente(v.client)).map((v) => v.id);
  if (!ids.length) return [];
  const filas = await prisma.specialTrip.findMany({ where: { id: { in: ids } }, orderBy: { serviceDate: "desc" }, select: seleccion });
  return filas.map(aViaje);
}

export async function fichasDeClientes() {
  return prisma.referralAgency.findMany({
    orderBy: { name: "asc" },
    select: { name: true, legalName: true, cuit: true, taxCondition: true, contactName: true, phone: true, email: true }
  });
}
