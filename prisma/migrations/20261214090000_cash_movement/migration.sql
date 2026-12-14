CREATE TABLE "CashMovement" (
  "id" TEXT PRIMARY KEY,
  "currency" TEXT NOT NULL CHECK ("currency" IN ('ARS','USD')),
  "amountCents" INTEGER NOT NULL CHECK ("amountCents" <> 0),
  "reason" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CashMovement_createdAt_idx" ON "CashMovement"("createdAt");
