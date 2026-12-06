-- CreateTable
CREATE TABLE "AgencyHistorySheet" (
    "sourceSheet" TEXT NOT NULL,
    "sourceFile" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "importHash" TEXT NOT NULL,
    "confirmation" TEXT,
    "heading" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "agencyName" TEXT,
    "calculatedCents" INTEGER,
    "savedCents" INTEGER,
    "issues" JSONB NOT NULL,
    "entryCount" INTEGER NOT NULL,

    CONSTRAINT "AgencyHistorySheet_pkey" PRIMARY KEY ("sourceSheet")
);

-- CreateTable
CREATE TABLE "AgencyHistoryRow" (
    "sourceSheet" TEXT NOT NULL,
    "sourceRow" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "dateText" TEXT,
    "concept" TEXT,
    "receivableCents" INTEGER,
    "receivedCents" INTEGER,
    "payableCents" INTEGER,
    "paidCents" INTEGER,
    "savedCents" INTEGER,
    "cells" JSONB NOT NULL,
    "notes" TEXT[],

    CONSTRAINT "AgencyHistoryRow_pkey" PRIMARY KEY ("sourceSheet","sourceRow")
);

-- CreateIndex
CREATE INDEX "AgencyHistorySheet_agencyName_idx" ON "AgencyHistorySheet"("agencyName");

-- AddForeignKey
ALTER TABLE "AgencyHistorySheet" ADD CONSTRAINT "AgencyHistorySheet_agencyName_fkey" FOREIGN KEY ("agencyName") REFERENCES "ReferralAgency"("name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyHistoryRow" ADD CONSTRAINT "AgencyHistoryRow_sourceSheet_fkey" FOREIGN KEY ("sourceSheet") REFERENCES "AgencyHistorySheet"("sourceSheet") ON DELETE CASCADE ON UPDATE CASCADE;
