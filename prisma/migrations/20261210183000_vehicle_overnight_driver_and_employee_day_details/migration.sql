BEGIN;

ALTER TABLE "Vehicle" ADD COLUMN "overnightDriverId" TEXT;
CREATE UNIQUE INDEX "Vehicle_overnightDriverId_key" ON "Vehicle"("overnightDriverId");
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_overnightDriverId_fkey"
  FOREIGN KEY ("overnightDriverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EmployeeDay" ADD COLUMN "sourceActivity" TEXT, ADD COLUMN "sourceVehicle" TEXT;

COMMIT;
