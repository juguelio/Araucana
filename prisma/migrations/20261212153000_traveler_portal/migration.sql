CREATE TABLE "TravelerAccount" (
  "googleSub" TEXT PRIMARY KEY, "email" TEXT NOT NULL, "name" TEXT, "hostedEmail" BOOLEAN NOT NULL,
  "offersEmail" TEXT, "offersSince" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "TravelerSession" (
  "tokenHash" TEXT PRIMARY KEY, "googleSub" TEXT NOT NULL REFERENCES "TravelerAccount"("googleSub") ON DELETE CASCADE ON UPDATE CASCADE,
  "email" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "TravelerSession_googleSub_idx" ON "TravelerSession"("googleSub");
CREATE INDEX "TravelerSession_expiresAt_idx" ON "TravelerSession"("expiresAt");
CREATE INDEX "Passenger_portal_email_idx" ON "Passenger" (lower(btrim("email")));
ALTER TABLE "Reservation" ADD COLUMN "serviceRating" INTEGER CHECK ("serviceRating" BETWEEN 1 AND 5);
ALTER TABLE "ExcursionBooking" ADD COLUMN "serviceRating" INTEGER CHECK ("serviceRating" BETWEEN 1 AND 5);
CREATE TABLE "TravelerClaim" (
  "googleSub" TEXT NOT NULL REFERENCES "TravelerAccount"("googleSub") ON DELETE CASCADE ON UPDATE CASCADE,
  "reservationId" TEXT NOT NULL REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("googleSub", "reservationId")
);
