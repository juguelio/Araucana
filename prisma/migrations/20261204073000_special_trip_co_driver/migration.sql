-- AlterTable
ALTER TABLE "SpecialTripAssignment" ADD COLUMN     "coDriverId" TEXT;

-- CreateIndex
CREATE INDEX "SpecialTripAssignment_coDriverId_idx" ON "SpecialTripAssignment"("coDriverId");

-- AddForeignKey
ALTER TABLE "SpecialTripAssignment" ADD CONSTRAINT "SpecialTripAssignment_coDriverId_fkey" FOREIGN KEY ("coDriverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
