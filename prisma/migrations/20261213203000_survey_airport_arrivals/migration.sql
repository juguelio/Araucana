ALTER TABLE "AirportReservationDetails"
  ADD COLUMN "arrivalCompletedAt" TIMESTAMP(3),
  ADD COLUMN "arrivalCompletedById" TEXT;

ALTER TABLE "SurveyCampaign" ADD COLUMN "arrivalWaitMinutes" SMALLINT NOT NULL DEFAULT 30
  CHECK ("arrivalWaitMinutes" BETWEEN 0 AND 240);
