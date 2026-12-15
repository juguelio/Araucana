CREATE TABLE "PayrollBankBatch" (
    "id" TEXT PRIMARY KEY,
    "period" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "accreditationDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reference" TEXT NOT NULL,
    "file" BYTEA NOT NULL
);
CREATE TABLE "PayrollSettlement" (
    "id" TEXT PRIMARY KEY,
    "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "period" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "receiptCents" INTEGER NOT NULL,
    "extraCents" INTEGER NOT NULL,
    "manualAdvanceCents" INTEGER NOT NULL,
    "includedAdvanceCents" INTEGER NOT NULL,
    "recordedAdvanceCents" INTEGER NOT NULL,
    "recordedPaymentCents" INTEGER NOT NULL,
    "bpnCents" INTEGER NOT NULL,
    "patagoniaCents" INTEGER NOT NULL,
    "transferCents" INTEGER NOT NULL,
    "cashCents" INTEGER NOT NULL,
    "destinationName" TEXT NOT NULL,
    "cbu" TEXT NOT NULL,
    "cuit" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "batchId" TEXT REFERENCES "PayrollBankBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PayrollSettlement_period_currency_employeeId_key" ON "PayrollSettlement"("period","currency","employeeId");
CREATE INDEX "PayrollSettlement_batchId_idx" ON "PayrollSettlement"("batchId");
CREATE INDEX "PayrollBankBatch_period_currency_idx" ON "PayrollBankBatch"("period","currency");
