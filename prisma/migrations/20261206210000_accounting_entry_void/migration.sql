-- Anular un egreso sin borrarlo: el movimiento queda con fecha de anulación y motivo, y sale de los
-- totales. Borrar la fila perdería el rastro de una plata que sí salió de la cuenta.
ALTER TABLE "AccountingEntry" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "AccountingEntry" ADD COLUMN "voidedReason" TEXT;

CREATE INDEX "AccountingEntry_voidedAt_idx" ON "AccountingEntry"("voidedAt");
