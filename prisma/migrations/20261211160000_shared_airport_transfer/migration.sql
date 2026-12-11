ALTER TABLE "Payment" ADD COLUMN "transferGroupId" TEXT;

CREATE INDEX "Payment_transferGroupId_idx" ON "Payment"("transferGroupId");
