import { createHash } from "node:crypto";
import { claveDeCobro, guardarArchivoDeContabilidad, MAX_ATTACHMENTS_PER_TARGET, storageKeyDeComprobante } from "@/lib/accounting/attachments";
import { recordAudit } from "@/lib/audit/record";
import { isAdminRole } from "@/lib/auth/roles";
import type { PublicUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { normalizeReceipt } from "@/lib/payments/receipt-normalization";
import { validateReceiptContent } from "@/lib/payments/receipt-validation";
import { politicaDeComprobante } from "@/lib/payments/receipt-policy";
import { storeManualPaymentReceipt } from "@/lib/payments/receipt-storage";
import type { OfflineResult } from "./contracts";
import { OfflineReview } from "./review";

export async function uploadOfflineAttachment(actor: PublicUser, operationId: string, file: File) {
  const invalid = await validateReceiptContent(file);
  if (invalid) throw new OfflineReview(invalid);
  const originalHash = createHash("sha256").update(Buffer.from(await file.arrayBuffer())).digest("hex");
  const prepared = await normalizeReceipt(file);
  const fileName = prepared.name.replace(/[\r\n"\\]/g, "_").slice(0, 120) || "comprobante";
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${operationId}, 0))`;
    const receipt = await tx.adminOfflineOperation.findFirst({ where: { id: operationId, actorId: actor.id } });
    const result = receipt?.result as OfflineResult | undefined;
    const record = result?.records?.[0];
    const target = result?.attachmentTarget;
    if (!receipt || !target || !record || !result) throw new OfflineReview("El movimiento tiene que estar sincronizado con esta cuenta antes de adjuntar.");
    if (target === "ENTRY" && !isAdminRole(actor.role)) throw new OfflineReview("Tu cuenta ya no admite adjuntar comprobantes de egreso.");
    if (result.attachmentHash) {
      if (result.attachmentHash === originalHash) return;
      throw new OfflineReview("El movimiento ya tiene un archivo de este equipo. Revisá los comprobantes.");
    }
    const key = `offline-${operationId}-${originalHash.slice(0, 12)}`;
    if (target === "RESERVATION") {
      const reservation = await tx.reservation.findUnique({ where: { id: record.id }, include: { payment: true } });
      const payment = reservation?.payment;
      if (!reservation || !payment || politicaDeComprobante(reservation.status, {
        provider: payment.provider, status: payment.status, hasReceipt: Boolean(payment.receiptBlobPathname)
      }) !== "adjuntar") throw new OfflineReview("La reserva ya tiene un comprobante o cambió de estado.");
      const stored = await storeManualPaymentReceipt(reservation.code, prepared, false, key);
      await tx.payment.update({ where: { id: payment.id }, data: {
        receiptBlobUrl: stored.blobUrl, receiptBlobPathname: stored.blobPathname, receiptFileName: fileName,
        receiptContentType: stored.contentType, receiptSize: stored.size, receiptUploadedAt: stored.uploadedAt
      } });
    } else {
      const targetId = target === "ENTRY" ? record.id : claveDeCobro(record.id, receipt.id);
      if (target === "ENTRY" && !await tx.accountingEntry.count({ where: { id: record.id } })) {
        throw new OfflineReview("El egreso ya no está en Caja.");
      }
      if (target === "TRIP_PAYMENT") {
        const trip = await tx.specialTrip.findUnique({ where: { id: record.id }, select: { payments: true } });
        if (!Array.isArray(trip?.payments) || !trip.payments.some(item =>
          item && typeof item === "object" && !Array.isArray(item) && item.id === receipt.id)) {
          throw new OfflineReview("El cobro ya no está en el viaje.");
        }
      }
      if (await tx.accountingAttachment.count({ where: { target, targetId } }) >= MAX_ATTACHMENTS_PER_TARGET) {
        throw new OfflineReview("El movimiento ya alcanzó el límite de comprobantes.");
      }
      if (!process.env.BLOB_READ_WRITE_TOKEN && process.env.NODE_ENV === "production") {
        throw new OfflineReview("El almacenamiento privado de comprobantes todavía no está disponible.");
      }
      const extension = storageKeyDeComprobante(target, targetId, fileName, prepared.type).split(".").at(-1);
      const storageKey = await guardarArchivoDeContabilidad(`contabilidad/offline/${key}.${extension}`, prepared, true);
      await tx.accountingAttachment.create({ data: {
        target, targetId, storageKey, fileName, contentType: prepared.type, size: prepared.size,
        uploadedById: actor.id, uploadedByName: actor.name ?? actor.email
      } });
    }
    await recordAudit(tx, { actor, action: "CREATE", entity: target === "RESERVATION" ? "RESERVATION" : target === "ENTRY" ? "ACCOUNTING_ENTRY" : "SPECIAL_TRIP",
      entityId: record.id, summary: "Comprobante guardado durante el corte y adjuntado al sincronizar." });
    await tx.adminOfflineOperation.update({ where: { id: receipt.id }, data: { result: { ...result, attachmentHash: originalHash } } });
  }, { isolationLevel: "Serializable", timeout: 20_000 });
}
