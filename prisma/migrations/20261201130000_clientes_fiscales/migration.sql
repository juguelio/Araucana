-- Datos fiscales de clientes recurrentes (#474).
-- Aditiva y nullable: las 10 agencias que ya existen conservan su nombre y quedan con los campos vacíos.
ALTER TABLE "ReferralAgency"
  ADD COLUMN "legalName" TEXT,
  ADD COLUMN "cuit" TEXT,
  ADD COLUMN "taxCondition" TEXT,
  ADD COLUMN "fiscalAddress" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "contactName" TEXT,
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "ReferralAgency_cuit_idx" ON "ReferralAgency"("cuit");
