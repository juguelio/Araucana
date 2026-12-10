CREATE TABLE "AdminOfflineOperation" (
  "id" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "result" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminOfflineOperation_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Reservation" ADD COLUMN "offlineConfirmedAt" TIMESTAMP(3);
ALTER TABLE "AirportReservationDetails" ADD COLUMN "offlinePickupPending" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AirportReservationDetails" ADD COLUMN "offlineAgreedTotalCents" INTEGER;
