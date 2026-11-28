BEGIN;

ALTER TABLE "Passenger" ADD COLUMN "crmProfileId" TEXT;
ALTER TABLE "Passenger" ADD CONSTRAINT "Passenger_crmProfileId_fkey"
  FOREIGN KEY ("crmProfileId") REFERENCES "Passenger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Passenger" ADD CONSTRAINT "Passenger_crmProfileId_not_self"
  CHECK ("crmProfileId" <> "id");
CREATE INDEX "Passenger_crmProfileId_idx" ON "Passenger"("crmProfileId");

COMMIT;
