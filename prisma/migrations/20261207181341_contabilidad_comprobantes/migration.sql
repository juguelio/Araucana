-- Comprobantes de contabilidad (7-dic): factura de un egreso o comprobante de un cobro de viaje.
-- Aditivo: tabla nueva, no toca nada existente.

-- CreateTable
CREATE TABLE "AccountingAttachment" (
    "id" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploadedById" TEXT,
    "uploadedByName" TEXT,

    CONSTRAINT "AccountingAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccountingAttachment_target_targetId_idx" ON "AccountingAttachment"("target", "targetId");
