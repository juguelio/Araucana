-- Pago online (checkout alojado de Payway) y avisos al pasajero (email y WhatsApp).
-- Sólo agrega: una columna opcional en Payment y dos tablas nuevas. No toca datos existentes.
-- (El DROP INDEX de AccountingEntry que sugiere `migrate diff` es una diferencia previa del esquema y no va acá.)

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "onlineCheckoutId" TEXT;

-- CreateTable
CREATE TABLE "OnlineCheckout" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ARS',
    "reservationIds" TEXT[],
    "checkoutUrl" TEXT,
    "providerCheckoutId" TEXT,
    "providerPaymentId" TEXT,
    "lastProviderStatus" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineCheckout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "recipient" TEXT,
    "status" TEXT NOT NULL,
    "providerId" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlineCheckout_reference_key" ON "OnlineCheckout"("reference");

-- CreateIndex
CREATE INDEX "OnlineCheckout_status_expiresAt_idx" ON "OnlineCheckout"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationDelivery_key_key" ON "NotificationDelivery"("key");

-- CreateIndex
CREATE INDEX "NotificationDelivery_reservationId_idx" ON "NotificationDelivery"("reservationId");

-- CreateIndex
CREATE INDEX "Payment_onlineCheckoutId_idx" ON "Payment"("onlineCheckoutId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_onlineCheckoutId_fkey" FOREIGN KEY ("onlineCheckoutId") REFERENCES "OnlineCheckout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

