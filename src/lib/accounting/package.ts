import { prisma } from "@/lib/db/prisma";
import { categoria, date, money, text, type ExportSheet } from "./export-rows";
import { EXPENSE_METHOD_LABELS, type AccountingPeriod } from "./types";

/**
 * Hojas extra del **paquete del contador**: lo que el Excel común no muestra porque no suma —lo
 * anulado— y lo que el contador pide después del Excel —los adelantos de los choferes—.
 *
 * Un egreso anulado no desaparece: queda en la base con su motivo y hay que poder enseñarlo. Lo
 * mismo un adelanto anulado o ya descontado del sueldo.
 *
 * Las dos hojas van con `voidedAt`/`settledAt` explícitos para que el contador sepa qué fila cuenta
 * en el mes y qué fila está sólo para control.
 */

type EntryAnulada = {
  occurredAt: Date;
  category: string;
  vendor: string | null;
  amountCents: number;
  currency: string;
  voidedAt: Date | null;
  voidedReason: string | null;
  vehicle: { name: string } | null;
  user: { name: string | null; email: string } | null;
};

type Adelanto = {
  occurredAt: Date;
  amountCents: number;
  /** Lo que ya se aplicó a un pago de sueldo (#607): nunca es «todo o nada». */
  appliedCents: number;
  currency: string;
  method: string | null;
  notes: string | null;
  settledAt: Date | null;
  settledPeriod: string | null;
  voidedAt: Date | null;
  voidedReason: string | null;
  driver: { name: string | null; email: string } | null;
};

type ViajeSinPrecio = {
  serviceDate: Date;
  endDate: Date | null;
  client: string;
  destinationSearch: string;
  status: string;
  currency: string;
  totalCents: number | null;
};

function medioDePago(method: string | null) {
  if (!method) return "";
  return EXPENSE_METHOD_LABELS[method as keyof typeof EXPENSE_METHOD_LABELS] ?? method;
}

function persona(user: { name: string | null; email: string } | null) {
  return user?.name || user?.email || "";
}

export function buildPaqueteSheets(
  entries: EntryAnulada[],
  adelantos: Adelanto[],
  viajesSinPrecio: ViajeSinPrecio[] = []
): ExportSheet[] {
  const anulados = entries.map((entry) => [
    date(entry.occurredAt),
    text(categoria(entry.category)),
    text(entry.vendor ?? ""),
    text(entry.vehicle?.name ?? "Sin nave asignada"),
    text(persona(entry.user)),
    money(entry.amountCents),
    text(entry.currency || "ARS"),
    entry.voidedAt ? date(entry.voidedAt) : text(""),
    text(entry.voidedReason ?? "Sin motivo registrado")
  ]);

  const filasAdelantos = adelantos.map((adelanto) => [
    date(adelanto.occurredAt),
    text(persona(adelanto.driver)),
    money(adelanto.amountCents),
    text(adelanto.currency || "ARS"),
    text(medioDePago(adelanto.method)),
    text(
      adelanto.voidedAt
        ? "Anulado"
        : adelanto.settledAt
          ? "Descontado del sueldo"
          : adelanto.appliedCents > 0
            ? `Aplicado ${money(adelanto.appliedCents)} · pendiente ${money(adelanto.amountCents - adelanto.appliedCents)}`
            : "A descontar"
    ),
    text(adelanto.settledPeriod ?? ""),
    text(adelanto.voidedReason ?? adelanto.notes ?? "")
  ]);

  // Un viaje sin precio no suma en ningún total: si no se enseña, el contador nunca sabe que falta.
  const filasViajes = viajesSinPrecio.map((viaje) => [
    date(viaje.serviceDate),
    viaje.endDate ? date(viaje.endDate) : text(""),
    text(viaje.client),
    text(viaje.destinationSearch.split("\n").filter(Boolean).join(" · ") || "Sin destino"),
    text(viaje.status),
    text(viaje.currency || "ARS"),
    text("Falta el precio total: no suma en ingresos")
  ]);

  return [
    {
      name: "Anulados",
      header: ["Fecha", "Categoría", "Proveedor", "Nave", "Persona", "Importe", "Moneda", "Anulado el", "Motivo"],
      widths: [12, 22, 26, 26, 24, 14, 10, 12, 40],
      rows: anulados,
      rightColumns: [5]
    },
    {
      name: "Adelantos",
      header: ["Fecha", "Chofer", "Importe", "Moneda", "Medio", "Estado", "Período sueldo", "Motivo / nota"],
      widths: [12, 30, 14, 10, 14, 22, 16, 44],
      rows: filasAdelantos,
      rightColumns: [2]
    },
    {
      name: "Viajes sin precio",
      header: ["Salida", "Regreso", "Cliente", "Destino", "Estado", "Moneda", "Qué falta"],
      widths: [12, 12, 30, 46, 14, 10, 44],
      rows: filasViajes,
      rightColumns: []
    }
  ];
}

/** Trae los anulados del período y los adelantos (también los anulados y los ya descontados). */
export async function buildPaqueteDelContador(period: AccountingPeriod): Promise<ExportSheet[]> {
  const [entries, viajesSinPrecio, adelantos] = await Promise.all([
    prisma.accountingEntry.findMany({
      where: { occurredAt: { gte: period.from, lt: period.to }, voidedAt: { not: null } },
      select: {
        occurredAt: true, category: true, vendor: true, amountCents: true, currency: true,
        voidedAt: true, voidedReason: true,
        vehicle: { select: { name: true } },
        user: { select: { name: true, email: true } }
      },
      orderBy: { occurredAt: "asc" }
    }),
    // Sin precio, el viaje no genera ningún ingreso: es un faltante, no un dato faltante de adorno.
    prisma.specialTrip.findMany({
      where: {
        serviceDate: { gte: period.from, lt: period.to },
        totalCents: null,
        NOT: { status: "CANCELLED" }
      },
      select: {
        serviceDate: true, endDate: true, client: true, destinationSearch: true,
        status: true, currency: true, totalCents: true
      },
      orderBy: [{ serviceDate: "asc" }, { client: "asc" }]
    }),
    prisma.driverAdvance.findMany({
      where: { occurredAt: { gte: period.from, lt: period.to } },
      select: {
        occurredAt: true, amountCents: true, appliedCents: true, currency: true, method: true, notes: true,
        settledAt: true, settledPeriod: true, voidedAt: true, voidedReason: true,
        driver: { select: { name: true, email: true } }
      },
      orderBy: { occurredAt: "asc" }
    })
  ]);

  return buildPaqueteSheets(entries, adelantos, viajesSinPrecio);
}
