ALTER TABLE "Excursion" ADD COLUMN "onlineCapacity" INTEGER CHECK ("onlineCapacity" BETWEEN 1 AND 200);
ALTER TABLE "ExcursionBooking" ADD COLUMN "onlineTravelerId" TEXT;
ALTER TABLE "ExcursionBooking" ADD CONSTRAINT "ExcursionBooking_onlineTravelerId_fkey"
  FOREIGN KEY ("onlineTravelerId") REFERENCES "TravelerAccount"("googleSub") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ExcursionBooking_onlineTravelerId_idx" ON "ExcursionBooking"("onlineTravelerId");
