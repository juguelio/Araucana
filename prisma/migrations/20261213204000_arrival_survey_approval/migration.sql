ALTER TABLE "AirportReservationDetails"
  ADD COLUMN "surveyApprovedById" TEXT,
  ADD COLUMN "surveyApprovedAt" TIMESTAMP(3),
  ADD COLUMN "surveyApprovedPhone" TEXT,
  ADD COLUMN "surveyApprovedEmail" TEXT,
  ADD COLUMN "surveyCampaignVersion" TIMESTAMP(3);
