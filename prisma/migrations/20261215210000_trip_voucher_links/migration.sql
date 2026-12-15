CREATE TABLE "TripVoucherLink" (
  "id" TEXT PRIMARY KEY,
  "parentId" TEXT NOT NULL REFERENCES "SpecialTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "childId" TEXT UNIQUE REFERENCES "SpecialTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "airportId" TEXT UNIQUE REFERENCES "AirportReservationDetails"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (num_nonnulls("childId", "airportId") = 1 AND "parentId" IS DISTINCT FROM "childId")
);
CREATE INDEX "TripVoucherLink_parentId_idx" ON "TripVoucherLink"("parentId");
