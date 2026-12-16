/**
 * Cierre de mes (7-dic). Una vez cerrado un mes, nada con fecha de ese mes se puede cargar, corregir,
 * pagar ni anular: si se pudiera, el Excel que bajó el contador el día 5 dejaría de coincidir con lo
 * que dice la app el día 12, y el número que mandó a ARCA ya no sería el número.
 *
 * Reabrir no borra el cierre: deja quién y por qué. Y desde el 7-dic **vence solo**: la reapertura se
 * pide hasta una hora concreta (como la excepción de bloqueo de Odoo), y cuando llega esa hora el mes
 * vuelve a estar cerrado sin que nadie se acuerde de cerrarlo. Antes, un mes reabierto quedaba abierto
 * para siempre y el Excel que bajó el contador dejaba de coincidir con la app sin que nada avisara.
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
  reopenedUntil: Date | null;
};

/** `reopenedUntil` es opcional para que las filas viejas (y los tests) no tengan que inventarlo. */
type CierreParaEstado = { closedAt: Date; reopenedAt: Date | null; reopenedUntil?: Date | null };

/**
 * ¿Está reabierto ahora mismo?
 *
 * - Sin reapertura posterior al cierre: no.
 * - Reabierto con vencimiento: sí, hasta esa hora. Después vence solo y el mes vuelve a estar cerrado.
 * - Reabierto sin vencimiento: sí, es una fila de antes de este cambio (no se rompe lo que ya andaba).
 */
export function reabiertoAhora(cierre: CierreParaEstado | null | undefined, ahora: Date = new Date()) {
  if (!cierre?.reopenedAt) return false;
  if (cierre.closedAt.getTime() > cierre.reopenedAt.getTime()) return false;
  if (!cierre.reopenedUntil) return true;
  return ahora.getTime() < cierre.reopenedUntil.getTime();
}

/** `true` si el mes está cerrado ahora: se cerró y no hay una reapertura vigente. */
export function estaCerrado(cierre: CierreParaEstado | null | undefined, ahora: Date = new Date()) {
  if (!cierre) return false;
  return !reabiertoAhora(cierre, ahora);
}

/**
 * Hasta cuándo vale la excepción, si hay una vigente. Es lo que la pantalla muestra en el banner:
 * «reabierto hasta el 8/12 18:30, después vuelve a cerrarse solo».
 */
export function excepcionHasta(cierre: CierreParaEstado | null | undefined, ahora: Date = new Date()) {
  if (!reabiertoAhora(cierre, ahora)) return null;
  return cierre?.reopenedUntil ?? null;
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
    reopenedReason: fila.reopenedReason,
    reopenedUntil: fila.reopenedUntil
  };
}

/**
 * Corta la escritura si el mes está cerrado. Se llama desde cada camino que crea o mueve un egreso,
 * no desde la pantalla: así un POST directo tampoco lo saltea.
 */
export async function assertMesAbierto(fecha: Date, db: Pick<typeof prisma, "accountingPeriodClose"> = prisma) {
  const period = mesDeFecha(fecha);
  const cierre = await db.accountingPeriodClose.findUnique({ where: { period } });
  if (estaCerrado(cierre)) {
    const vencida = cierre?.reopenedUntil && cierre.reopenedUntil.getTime() <= Date.now();
    throw new Error(vencida
      ? `${nombreDelMes(period)} volvió a cerrarse: la reapertura venció. Pedí otra, o cargalo como ajuste del mes siguiente.`
      : `${nombreDelMes(period)} está cerrado: reabrilo para corregirlo, o cargalo como ajuste del mes siguiente.`);
  }
}

/** Serializa cierre/reapertura y edición aun si todavía no existe la fila de cierre. */
export async function bloquearPeriodo(tx: Pick<typeof prisma,"$executeRaw">, period: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(713281, hashtext(${period}))`;
}
export async function cerrarMes(period: string, note: string | null, actor?: AuditActor | null) {
  if (!/^\d{4}-\d{2}$/.test(period)) throw new Error("El mes tiene que venir como AAAA-MM.");
  return prisma.$transaction(async (tx) => {
    await bloquearPeriodo(tx,period);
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
            reopenedReason: null,
            reopenedUntil: null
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

/** Lo máximo que se puede dejar abierto de una: una semana. Más que eso es «cerralo de nuevo». */
export const MAX_HORAS_DE_REAPERTURA = 24 * 7;

/**
 * Reabrir un mes **hasta una hora concreta**. El vencimiento no es opcional: es lo que evita que un
 * mes quede abierto para siempre porque nadie se acordó de cerrarlo.
 */
export async function reabrirMes(period: string, reason: string, hasta: Date | string, actor?: AuditActor | null) {
  const motivo = reason.trim().slice(0, 120);
  if (motivo.length < 3) throw new Error("Contá por qué se reabre (al menos 3 letras).");

  const vence = typeof hasta === "string" ? new Date(hasta) : hasta;
  if (Number.isNaN(vence.getTime())) throw new Error("Elegí hasta cuándo se reabre.");
  const ahora = Date.now();
  if (vence.getTime() <= ahora) throw new Error("La reapertura tiene que vencer en el futuro.");
  if (vence.getTime() > ahora + MAX_HORAS_DE_REAPERTURA * 3600_000) {
    throw new Error("Una reapertura no puede durar más de una semana: volvé a reabrir si hace falta.");
  }

  return prisma.$transaction(async (tx) => {
    await bloquearPeriodo(tx,period);
    const antes = await tx.accountingPeriodClose.findUnique({ where: { period } });
    if (!estaCerrado(antes)) throw new Error(`${nombreDelMes(period)} no está cerrado.`);

    const fila = await tx.accountingPeriodClose.update({
      where: { period },
      data: {
        reopenedAt: new Date(),
        reopenedByName: actor?.name ?? actor?.email ?? null,
        reopenedReason: motivo,
        reopenedUntil: vence
      }
    });

    await recordAudit(tx, {
      actor,
      action: "CANCEL",
      entity: "ACCOUNTING_ENTRY",
      entityId: fila.id,
      entityLabel: `Cierre de ${nombreDelMes(period)}`,
      summary: `Mes reabierto hasta el ${fechaYHora(vence)}: ${motivo}`,
      changes: null
    });

    return fila;
  });
}

/** «8/12 a las 18:30», en hora de Argentina. Para el banner y la auditoría. */
export function fechaYHora(fecha: Date) {
  const partes = new Intl.DateTimeFormat("es-AR", {
    day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit",
    hour12: false, timeZone: "America/Argentina/Buenos_Aires"
  }).formatToParts(fecha);
  const d = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  return `${d("day")}/${d("month")} a las ${d("hour")}:${d("minute")}`;
}