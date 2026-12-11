CREATE TABLE "CashHandover" (
  "id" TEXT PRIMARY KEY,
  "currency" TEXT NOT NULL CHECK ("currency" IN ('ARS','USD')),
  "senderId" TEXT NOT NULL,
  "senderName" TEXT NOT NULL,
  "recipientId" TEXT NOT NULL,
  "recipientName" TEXT NOT NULL,
  "sentCents" INTEGER NOT NULL CHECK ("sentCents" >= 0),
  "receivedCents" INTEGER CHECK ("receivedCents" >= 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "note" TEXT NOT NULL DEFAULT '',
  "receivingNote" TEXT NOT NULL DEFAULT '',
  CHECK ("senderId" <> "recipientId"),
  CHECK (("receivedAt" IS NULL) = ("receivedCents" IS NULL)),
  CHECK ("cancelledAt" IS NULL OR "receivedAt" IS NULL)
);
CREATE INDEX "CashHandover_createdAt_idx" ON "CashHandover"("createdAt");
CREATE UNIQUE INDEX "CashHandover_pending_currency" ON "CashHandover"("currency")
  WHERE "receivedAt" IS NULL AND "cancelledAt" IS NULL;
