-- AlterTable
ALTER TABLE "ReferralAgency" ADD COLUMN     "commissionBps" INTEGER NOT NULL DEFAULT 2000;

-- CreateTable
CREATE TABLE "AgencyService" (
    "id" TEXT NOT NULL,
    "agencyName" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,

    CONSTRAINT "AgencyService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgencyMovement" (
    "id" TEXT NOT NULL,
    "agencyName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "reservationId" TEXT,
    "currency" TEXT NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "commissionBps" INTEGER NOT NULL,
    "collectedHereCents" INTEGER NOT NULL,
    "collectedThereCents" INTEGER NOT NULL,
    "passengerCount" INTEGER,
    "netUnitCents" INTEGER,
    "pendingWithAgency" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgencyMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AgencyService_agencyName_nameKey_key" ON "AgencyService"("agencyName", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyMovement_reservationId_key" ON "AgencyMovement"("reservationId");

-- CreateIndex
CREATE INDEX "AgencyMovement_agencyName_date_idx" ON "AgencyMovement"("agencyName", "date");

-- AddForeignKey
ALTER TABLE "AgencyService" ADD CONSTRAINT "AgencyService_agencyName_fkey" FOREIGN KEY ("agencyName") REFERENCES "ReferralAgency"("name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyMovement" ADD CONSTRAINT "AgencyMovement_agencyName_fkey" FOREIGN KEY ("agencyName") REFERENCES "ReferralAgency"("name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyMovement" ADD CONSTRAINT "AgencyMovement_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ReferralAgency" ADD CHECK ("commissionBps" BETWEEN 0 AND 10000);
ALTER TABLE "AgencyMovement" ADD CHECK (
    kind IN ('AIRPORT_TRANSFER', 'OUR_SERVICE', 'AGENCY_SERVICE', 'PAID_TO_AGENCY', 'RECEIVED_FROM_AGENCY')
    AND (CASE WHEN kind = 'AIRPORT_TRANSFER' THEN
             currency = 'ARS' AND "commissionBps" = 0 AND "passengerCount" IS NOT NULL AND "passengerCount" > 0
             AND "netUnitCents" IS NOT NULL AND "netUnitCents" > 0 AND "netUnitCents"::bigint * "passengerCount" <= "totalCents"
         ELSE "passengerCount" IS NULL AND "netUnitCents" IS NULL END)
    AND "totalCents" > 0 AND "commissionBps" BETWEEN 0 AND 10000
    AND "collectedHereCents" >= 0 AND "collectedThereCents" >= 0
    AND "collectedHereCents"::bigint + "collectedThereCents" <= "totalCents"
    AND (kind IN ('AIRPORT_TRANSFER', 'OUR_SERVICE', 'AGENCY_SERVICE')
         OR ("collectedHereCents" = 0 AND "collectedThereCents" = 0 AND "commissionBps" = 0))
);
