ALTER TABLE "Payment" ADD COLUMN "appliedCents" INTEGER CHECK ("appliedCents" > 0);

ALTER TABLE "ExcursionBooking"
  ADD COLUMN "paidAmountCents" INTEGER CHECK ("paidAmountCents" > 0),
  ADD COLUMN "paidCurrency" TEXT CHECK ("paidCurrency" IN ('ARS', 'USD')),
  ADD COLUMN "paidAt" TIMESTAMP(3),
  ADD COLUMN "paymentMethod" TEXT,
  ADD CONSTRAINT "ExcursionBooking_payment_complete" CHECK (
    ("paidAmountCents" IS NULL AND "paidCurrency" IS NULL AND "paidAt" IS NULL)
    OR ("paidAmountCents" IS NOT NULL AND "paidCurrency" IS NOT NULL AND "paidAt" IS NOT NULL)
  );
CREATE INDEX "ExcursionBooking_paidAt_idx" ON "ExcursionBooking"("paidAt");
