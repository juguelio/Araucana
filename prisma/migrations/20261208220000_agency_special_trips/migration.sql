-- CreateEnum
CREATE TYPE "AgencyChangeStatus" AS ENUM ('PENDING', 'APPLIED', 'SUPERSEDED', 'REJECTED');

-- AlterTable
ALTER TABLE "SpecialTrip" ADD COLUMN     "firstVehicleAssignedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AgencyIntegration" (
    "id" TEXT NOT NULL,
    "agencyName" TEXT NOT NULL,
    "tokenHash" TEXT,
    "tokenIssuedAt" TIMESTAMP(3),

    CONSTRAINT "AgencyIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgencyWidgetMember" (
    "id" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "AgencyWidgetMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgencyWidgetGrant" (
    "tokenHash" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgencyWidgetGrant_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "AgencyTripLink" (
    "tripId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,

    CONSTRAINT "AgencyTripLink_pkey" PRIMARY KEY ("tripId")
);

-- CreateTable
CREATE TABLE "AgencyPassengerChange" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "passengers" INTEGER NOT NULL,
    "status" "AgencyChangeStatus" NOT NULL,
    "requestedBy" TEXT,
    "resolvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "AgencyPassengerChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AgencyIntegration_agencyName_key" ON "AgencyIntegration"("agencyName");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyIntegration_tokenHash_key" ON "AgencyIntegration"("tokenHash");

-- CreateIndex
CREATE INDEX "AgencyWidgetMember_userId_idx" ON "AgencyWidgetMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyWidgetMember_integrationId_userId_key" ON "AgencyWidgetMember"("integrationId", "userId");

-- CreateIndex
CREATE INDEX "AgencyWidgetGrant_memberId_idx" ON "AgencyWidgetGrant"("memberId");

-- CreateIndex
CREATE INDEX "AgencyWidgetGrant_sessionId_idx" ON "AgencyWidgetGrant"("sessionId");

-- CreateIndex
CREATE INDEX "AgencyWidgetGrant_expiresAt_idx" ON "AgencyWidgetGrant"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyTripLink_integrationId_reference_key" ON "AgencyTripLink"("integrationId", "reference");

-- CreateIndex
CREATE INDEX "AgencyPassengerChange_tripId_createdAt_idx" ON "AgencyPassengerChange"("tripId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyPassengerChange_tripId_requestKey_key" ON "AgencyPassengerChange"("tripId", "requestKey");

-- AddForeignKey
ALTER TABLE "AgencyIntegration" ADD CONSTRAINT "AgencyIntegration_agencyName_fkey" FOREIGN KEY ("agencyName") REFERENCES "ReferralAgency"("name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyWidgetMember" ADD CONSTRAINT "AgencyWidgetMember_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "AgencyIntegration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyWidgetMember" ADD CONSTRAINT "AgencyWidgetMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyWidgetGrant" ADD CONSTRAINT "AgencyWidgetGrant_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "AgencyWidgetMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyWidgetGrant" ADD CONSTRAINT "AgencyWidgetGrant_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyTripLink" ADD CONSTRAINT "AgencyTripLink_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "SpecialTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyTripLink" ADD CONSTRAINT "AgencyTripLink_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "AgencyIntegration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyPassengerChange" ADD CONSTRAINT "AgencyPassengerChange_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "AgencyTripLink"("tripId") ON DELETE CASCADE ON UPDATE CASCADE;

-- La base impone un único pedido pendiente incluso con varios procesos de aplicación.
CREATE UNIQUE INDEX "AgencyPassengerChange_one_pending" ON "AgencyPassengerChange" ("tripId")
WHERE "status" = 'PENDING';

-- La marca representa la primera asignación observada, independientemente de qué pantalla la guardó.
CREATE FUNCTION record_first_special_trip_vehicle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "SpecialTrip" SET "firstVehicleAssignedAt" = clock_timestamp()
    WHERE "id" = NEW."tripId" AND "firstVehicleAssignedAt" IS NULL;
    RETURN NEW;
END;
$$;

CREATE TRIGGER special_trip_first_vehicle
AFTER INSERT OR UPDATE OF "tripId" ON "SpecialTripAssignment"
FOR EACH ROW EXECUTE FUNCTION record_first_special_trip_vehicle();

UPDATE "SpecialTrip" AS trip SET "firstVehicleAssignedAt" = CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "SpecialTripAssignment" AS assignment WHERE assignment."tripId" = trip."id");
