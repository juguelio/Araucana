-- Mes cerrado: el número que bajó el contador no cambia después. Reabrir deja rastro.
CREATE TABLE "AccountingPeriodClose" (
    "id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL,
    "closedById" TEXT,
    "closedByName" TEXT,
    "note" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenedByName" TEXT,
    "reopenedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AccountingPeriodClose_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AccountingPeriodClose_period_key" ON "AccountingPeriodClose"("period");
