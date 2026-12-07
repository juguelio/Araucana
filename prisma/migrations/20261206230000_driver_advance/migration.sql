-- Adelantos a choferes: plata que sale antes de la liquidación. Tabla propia para poder descontarla
-- del sueldo sin tener que adivinar por el importe ni por la nota.
CREATE TABLE "DriverAdvance" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ARS',
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "method" TEXT,
    "notes" TEXT,
    "entryId" TEXT NOT NULL,
    "settledAt" TIMESTAMP(3),
    "settledPeriod" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DriverAdvance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DriverAdvance_entryId_key" ON "DriverAdvance"("entryId");
CREATE INDEX "DriverAdvance_driverId_occurredAt_idx" ON "DriverAdvance"("driverId", "occurredAt");
CREATE INDEX "DriverAdvance_settledAt_idx" ON "DriverAdvance"("settledAt");

ALTER TABLE "DriverAdvance" ADD CONSTRAINT "DriverAdvance_driverId_fkey"
  FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverAdvance" ADD CONSTRAINT "DriverAdvance_entryId_fkey"
  FOREIGN KEY ("entryId") REFERENCES "AccountingEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
