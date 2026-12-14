CREATE TYPE "CashRegister" AS ENUM ('OFFICE', 'ADMINISTRATION');
ALTER TABLE "CashMovement" ADD COLUMN "register" "CashRegister" NOT NULL DEFAULT 'OFFICE';
CREATE INDEX "CashMovement_register_currency_createdAt_idx" ON "CashMovement"("register", "currency", "createdAt");
