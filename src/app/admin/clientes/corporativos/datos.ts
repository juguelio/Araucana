/**
 * Lo que leen las dos pantallas de clientes corporativos: los viajes especiales con su plata y las
 * fichas de Clientes. Los viajes se filtran por la fecha en que salen (`serviceDate`, una fecha sin hora).
 */
import { prisma } from "@/lib/db/prisma";
import { claveDeCliente, type ViajeContable } from "@/lib/clients/clientes-corporativos";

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

/** Viajes por fecha de salida en el mes o año seleccionado. */
export async function viajesDelPeriodo(anio: number, mes?: number): Promise<ViajeDeCliente[]> {
  const filas = await prisma.specialTrip.findMany({
    where: { serviceDate: { gte: new Date(Date.UTC(anio, mes ? mes - 1 : 0, 1)), lt: new Date(Date.UTC(anio, mes ?? 12, 1)) } },
    orderBy: { serviceDate: "desc" },
    select: seleccion
  });
  return filas.map(aViaje);
}

async function nombresDelCliente(nombre: string, periodo?: { gte: Date; lt: Date }) {
  const clave = claveDeCliente(nombre);
  const filas = await prisma.specialTrip.groupBy({
    by: ["client"], where: periodo ? { serviceDate: periodo } : undefined
  });
  return filas.filter((v) => claveDeCliente(v.client) === clave).map((v) => v.client);
}

export async function contactoDeViajes(nombre: string) {
  const variantes = await nombresDelCliente(nombre);
  if (!variantes.length) return null;
  return prisma.specialTrip.findFirst({
    where: {
      client: { in: variantes }, status: { not: "CANCELLED" },
      OR: [{ contactName: { not: "" } }, { contactPhone: { not: "" } }]
    },
    orderBy: [{ serviceDate: "desc" }, { id: "asc" }],
    select: { contactName: true, contactPhone: true }
  });
}

export async function cantidadEspecialesRealizados(nombre: string) {
  const variantes = await nombresDelCliente(nombre);
  return prisma.specialTrip.count({ where: { client: { in: variantes }, status: "COMPLETED" } });
}

export async function viajesDelCliente(nombre: string): Promise<ViajeDeCliente[]> {
  const variantes = await nombresDelCliente(nombre);
  if (!variantes.length) return [];
  const filas = await prisma.specialTrip.findMany({
    where: { client: { in: variantes } }, orderBy: { serviceDate: "desc" }, select: seleccion
  });
  return filas.map(aViaje);
}

/** Proyección operativa para el CRM, acotada al año que consulta la oficina. */
export async function viajesOperativosDelCliente(nombre: string, anio: number) {
  const periodo = { gte: new Date(Date.UTC(anio, 0)), lt: new Date(Date.UTC(anio + 1, 0)) };
  const variantes = await nombresDelCliente(nombre, periodo);
  if (!variantes.length) return [];
  return prisma.specialTrip.findMany({
    where: { serviceDate: periodo, client: { in: variantes } },
    select: { id: true, serviceDate: true, destinationSearch: true, passengers: true, status: true },
    orderBy: [{ serviceDate: "desc" }, { id: "asc" }]
  });
}

export async function fichasDeClientes() {
  return prisma.referralAgency.findMany({
    orderBy: { name: "asc" },
    select: { name: true, legalName: true, cuit: true, taxCondition: true, contactName: true, phone: true, email: true, fiscalAddress: true, notes: true }
  });
}
