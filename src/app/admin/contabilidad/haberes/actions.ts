"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { assertMesAbierto } from "@/lib/accounting/cierre";
import { archivoBpn } from "@/lib/accounting/bpn-xls";
import { camposImporte, fechaAcreditable, importeOpcional, monedaValida, periodoValido, rutaHaberes, sinMovimientos, type ImportesHaberes } from "@/lib/accounting/haberes";
import { recordAudit } from "@/lib/audit/record";
import { prisma } from "@/lib/db/prisma";
import { errorState, type AdminFormState } from "../../form-state";
import { datosDelPeriodo } from "./datos";

const texto = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
class RevisionPendiente extends Error {}

function errorOperacion(error: unknown) {
  if (error instanceof RevisionPendiente) return errorState(error.message);
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
    return errorState("Alguien actualizó el período. Recargá la página y revisá los importes.");
  return errorState("No se pudo guardar el cambio. Recargá el período e intentá de nuevo.");
}

async function validarPeriodoAbierto(period: string, tx: Prisma.TransactionClient) {
  try { await assertMesAbierto(new Date(period + "-01T00:00:00Z"), tx); }
  catch (error) {
    if (error instanceof Error && /cerrado|cerrarse/.test(error.message)) throw new RevisionPendiente(error.message);
    throw error;
  }
}

export async function guardarRecibo(_: AdminFormState, form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const period = texto(form, "month"), currency = texto(form, "currency"), employeeId = texto(form, "employeeId");
  if (!employeeId || !periodoValido(period) || !monedaValida(currency)) return errorState("Elegí una persona, un mes y una moneda.");
  const revision = Number(texto(form, "revision"));
  const campos = {} as ImportesHaberes;
  for (const key of Object.keys(camposImporte) as (keyof ImportesHaberes)[]) {
    const cents = importeOpcional(texto(form, key));
    if (cents === null) return errorState("Revisá el importe de «" + camposImporte[key] + "». Usá coma para los centavos.");
    campos[key] = cents;
  }
  if (!texto(form, "receiptCents")) return errorState("Ingresá el neto del recibo. Puede ser cero.");
  const destinationName = texto(form, "destinationName"), cbu = texto(form, "cbu"), cuit = texto(form, "cuit");
  if (destinationName.length > 120 || cbu.length > 22 || cuit.length > 11) return errorState("Revisá los datos bancarios.");
  try {
    await prisma.$transaction(async tx => {
      await validarPeriodoAbierto(period, tx);
      const persona = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { userId: true } });
      const { movimientos } = await datosDelPeriodo(tx, period, currency);
      const actual = movimientos.get(persona.userId ?? "") ?? sinMovimientos;
      if (String(actual.recordedAdvanceCents) !== texto(form, "advances") || String(actual.recordedPaymentCents) !== texto(form, "payments"))
        throw new RevisionPendiente("Cambiaron los movimientos de esta persona. Recargá el recibo antes de guardar.");
      const data = { ...campos, ...actual, destinationName, cbu, cuit };
      const where = { period_currency_employeeId: { period, currency, employeeId } };
      const row = revision === 0
        ? await tx.payrollSettlement.create({ data: { ...data, employeeId, period, currency } })
        : await tx.payrollSettlement.update({ where: { ...where, revision, batchId: null }, data: { ...data, revision: { increment: 1 } } });
      await recordAudit(tx, { actor, entity: "EMPLOYEE", entityId: employeeId, action: revision ? "UPDATE" : "CREATE",
        summary: "Recibo de haberes " + period + " · " + currency + " · revisión " + row.revision });
    }, { isolationLevel: "Serializable" });
  } catch (error) { return errorOperacion(error); }
  revalidatePath(rutaHaberes);
  redirect(rutaHaberes + "?" + new URLSearchParams({ month: period, currency, guardado: employeeId }) + "#distribucion");
}

export async function prepararLote(_: AdminFormState, form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const period = texto(form, "month"), currency = texto(form, "currency");
  const fecha = texto(form, "fecha"), reference = texto(form, "reference");
  if (!periodoValido(period) || !monedaValida(currency) || !reference || reference.length > 60) return errorState("Revisá el período, la moneda y la referencia.");
  if (!fechaAcreditable(fecha, argentinaDateKey()) || texto(form, "habil") !== "si")
    return errorState("Elegí un día hábil bancario posterior a hoy y confirmá la fecha.");
  try {
    await prisma.$transaction(async tx => {
      await validarPeriodoAbierto(period, tx);
      const { borradores, version } = await datosDelPeriodo(tx, period, currency);
      if (version !== texto(form, "version")) throw new RevisionPendiente("Cambió la distribución. Recargá el período y revisá el lote.");
      const conError = borradores.find(f => f.problema);
      if (conError) throw new RevisionPendiente(conError.employee.name + " · " + conError.problema);
      const filas = borradores.filter(f => f.bpnCents > 0);
      if (!filas.length) throw new RevisionPendiente("No hay nuevas acreditaciones BPN para exportar.");
      const file = archivoBpn(filas, currency, reference, fecha);
      const lote = await tx.payrollBankBatch.create({ data: { period, currency, reference, accreditationDate: new Date(fecha), file }, select: { id: true } });
      const marcadas = await tx.payrollSettlement.updateMany({ where: { id: { in: filas.map(f => f.id) }, batchId: null }, data: { batchId: lote.id } });
      if (marcadas.count !== filas.length) throw new RevisionPendiente("El lote cambió. Volvé a revisar la distribución.");
      await recordAudit(tx, { actor, action: "EXPORT", entity: "ACCOUNTING_ENTRY", entityId: lote.id,
        summary: "Lote de haberes BPN " + period + " · " + filas.length + " acreditaciones · " + currency });
    }, { isolationLevel: "Serializable" });
  } catch (error) { return errorOperacion(error); }
  revalidatePath(rutaHaberes);
  redirect(rutaHaberes + "?" + new URLSearchParams({ month: period, currency }) + "#archivos");
}
