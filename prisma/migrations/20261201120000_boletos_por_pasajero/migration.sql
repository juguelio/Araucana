-- #472: un boleto por pasajero en el servicio público.
-- Las reservas existentes quedan con un solo boleto (passengerIndex 0) y sin acompañantes;
-- no se inventan datos ni se renumeran números ya emitidos.

ALTER TABLE "Reservation" ADD COLUMN "passengers" JSONB;

ALTER TABLE "ServiceTicket" ADD COLUMN "passengerIndex" INTEGER NOT NULL DEFAULT 0;

DROP INDEX "ServiceTicket_reservationId_key";

CREATE UNIQUE INDEX "ServiceTicket_reservationId_passengerIndex_key"
  ON "ServiceTicket"("reservationId", "passengerIndex");

CREATE INDEX "ServiceTicket_reservationId_idx" ON "ServiceTicket"("reservationId");
