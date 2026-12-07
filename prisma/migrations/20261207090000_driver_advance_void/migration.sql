-- Anular un adelanto: su egreso deja de sumar y deja de descontarse del sueldo, pero la fila queda
-- con el motivo para que el contador pueda explicarla.
ALTER TABLE "DriverAdvance" ADD COLUMN "voidedAt" TIMESTAMP(3),
                          ADD COLUMN "voidedReason" TEXT;

CREATE INDEX "DriverAdvance_voidedAt_idx" ON "DriverAdvance"("voidedAt");
