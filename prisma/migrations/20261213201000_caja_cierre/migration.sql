ALTER TABLE "CashHandover"
  ADD COLUMN "closingId" TEXT;
CREATE UNIQUE INDEX "CashHandover_closingId_currency_key" ON "CashHandover"("closingId", "currency");
