CREATE TABLE "TripReview" (
  "id" TEXT PRIMARY KEY,
  "reservationId" TEXT UNIQUE REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "excursionBookingId" TEXT UNIQUE REFERENCES "ExcursionBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "driver" SMALLINT NOT NULL CHECK ("driver" BETWEEN 1 AND 5),
  "punctuality" SMALLINT NOT NULL CHECK ("punctuality" BETWEEN 1 AND 5),
  "vehicle" SMALLINT NOT NULL CHECK ("vehicle" BETWEEN 1 AND 5),
  "cleanliness" SMALLINT NOT NULL CHECK ("cleanliness" BETWEEN 1 AND 5),
  "valueForMoney" SMALLINT CHECK ("valueForMoney" BETWEEN 1 AND 5),
  "comment" VARCHAR(500),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TripReview_one_booking" CHECK (num_nonnulls("reservationId", "excursionBookingId") = 1)
);
CREATE INDEX "TripReview_updatedAt_id_idx" ON "TripReview"("updatedAt", "id");

CREATE TABLE "SurveyOffer" (
  "id" TEXT PRIMARY KEY,
  "reservationId" TEXT UNIQUE REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "excursionBookingId" TEXT UNIQUE REFERENCES "ExcursionBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "recipientEmail" TEXT NOT NULL,
  "authorizedPhone" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "percent" SMALLINT NOT NULL CHECK ("percent" BETWEEN 1 AND 99),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "coupon" TEXT UNIQUE,
  "redeemedBookingId" TEXT UNIQUE REFERENCES "ExcursionBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "discountCents" INTEGER,
  CHECK (num_nonnulls("reservationId", "excursionBookingId") = 1),
  CHECK (("redeemedBookingId" IS NULL) = ("discountCents" IS NULL))
);
