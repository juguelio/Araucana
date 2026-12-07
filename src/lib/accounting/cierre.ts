/**
 * Cierre de mes (7-dic). Una vez cerrado un mes, nada con fecha de ese mes se puede cargar, corregir,
 * pagar ni anular: si se pudiera, el Excel que bajó el contador el día 5 dejaría de coincidir con lo
 * que dice la app el día 12, y el número que mandó a ARCA ya no sería el número.
 *
 * Reabrir no borra el cierre: deja quién y por qué, y vuelve a quedar cerrado cuando se cierra otra vez.
 * Las correcciones de un mes cerrado entran como movimiento del mes siguiente (ajuste), no cambiando
 * el pasado.
 */

import { prisma } from "@/lib/db/prisma";
import { recordAudit, type AuditActor } from "@/lib/audit/record";

export type CierreDeMes = {
  period: string;
  closedAt: Date;
  closedByName: string | null;
  note: string | null;
  reopenedAt: Date | null;
  reopenedByName: string | null;
  reopenedReason: string | null;
};

/** `true` si el mes está cerrado ahora: se cerró y no se reabrió después de ese cierre. */
export function estaCerrado(cierre: Pick<CierreDeMes, "closedAt" | "reopenedAt"> | null | undefined) {
  if (!cierre) return false;
  if (!cierre.reopenedAt) return true;
  return cierre.closedAt.getTime() > cierre.reopenedAt.getTime();
}

/** El período "YYYY-MM" de una fecha, con el mismo criterio que el reporte (mes UTC). */
export function mesDeFecha(fecha: Date) {
  return fecha.toISOString().slice(0, 7);
}

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
] as const;

/** «diciembre de 2026», para los mensajes. */
export function nombreDelMes(period: string) {
  const [anio, numero] = period.split("-").map(Number);
  if (!anio || !numero || numero < 1 || numero > 12) return period;
  return `${MESES[numero - 1]} de ${anio}`;
}

export async function cierreDelMes(period: string): Promise<CierreDeMes | null> {
  const fila = await prisma.accountingPeriodClose.findUnique({ where: { period } });
  if (!fila) return null;
  return {
    period: fila.period,
    closedAt: fila.closedAt,
    closedByName: fila.closedByName,
    note: fila.note,
    reopenedAt: fila.reopenedAt,
    reopenedByName: fila.reopenedByName,
    reopenedReason: fila.reopenedReason
  };
}

/**
 * Corta la escritura si el mes está cerrado. Se llama desde cada camino que crea o mueve un egreso,
 * no desde la pantalla: así un POST directo tampoco lo saltea.
 */
export async function assertMesAbierto(fecha: Date) {
  const period = mesDeFecha(fecha);
  const cierre = await prisma.accountingPeriodClose.findUnique({ where: { period } });
  if (estaCerrado(cierre)) {
    throw new Error(`${nombreDelMes(period)} está cerrado: reabrilo para corregirlo, o cargalo como ajuste del mes siguiente.`);
  }
}

export async function cerrarMes(period: string, note: string | null, actor?: AuditActor | null) {
  if (!/^\d{4}-\d{2}$/.test(period)) throw new Error("El mes tiene que venir como AAAA-MM.");
  return prisma.$transaction(async (tx) => {
    const antes = await tx.accountingPeriodClose.findUnique({ where: { period } });
    if (estaCerrado(antes)) throw new Error(`${nombreDelMes(period)} ya estaba cerrado.`);

    const fila = antes
      ? await tx.accountingPeriodClose.update({
          where: { period },
          data: {
            closedAt: new Date(),
            closedById: actor?.id ?? null,
            closedByName: actor?.name ?? actor?.email ?? null,
            note: note?.trim() || null,
            reopenedAt: null,
            reopenedByName: null,
            reopenedReason: null
          }
        })
      : await tx.accountingPeriodClose.create({
          data: {
            period,
            closedAt: new Date(),
            closedById: actor?.id ?? null,
            closedByName: actor?.name ?? actor?.email ?? null,
            note: note?.trim() || null
          }
        });

    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "ACCOUNTING_ENTRY",
      entityId: fila.id,
      entityLabel: `Cierre de ${nombreDelMes(period)}`,
      summary: `Mes cerrado: ${nombreDelMes(period)}.`,
      changes: null
    });

    return fila;
  });
}

export async function reabrirMes(period: string, reason: string, actor?: AuditActor | null) {
  const motivo = reason.trim().slice(0, 120);
  if (motivo.length < 3) throw new Error("Contá por qué se reabre (al menos 3 letras).");

  return prisma.$transaction(async (tx) => {
    const antes = await tx.accountingPeriodClose.findUnique({ where: { period } });
    if (!estaCerrado(antes)) throw new Error(`${nombreDelMes(period)} no está cerrado.`);

    const fila = await tx.accountingPeriodClose.update({
      where: { period },
      data: { reopenedAt: new Date(), reopenedByName: actor?.name ?? actor?.email ?? null, reopenedReason: motivo }
    });

    await recordAudit(tx, {
      actor,
      action: "CANCEL",
      entity: "ACCOUNTING_ENTRY",
      entityId: fila.id,
      entityLabel: `Cierre de ${nombreDelMes(period)}`,
      summary: `Mes reabierto: ${motivo}`,
      changes: null
    });

    return fila;
  });
}
