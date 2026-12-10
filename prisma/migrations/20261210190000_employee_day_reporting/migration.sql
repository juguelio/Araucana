BEGIN;

ALTER TABLE "EmployeeDay"
  ADD COLUMN "vehicleId" TEXT,
  ADD COLUMN "reportedByEmployee" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "EmployeeDay_vehicleId_idx" ON "EmployeeDay"("vehicleId");
ALTER TABLE "EmployeeDay" ADD CONSTRAINT "EmployeeDay_vehicleId_fkey"
  FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
