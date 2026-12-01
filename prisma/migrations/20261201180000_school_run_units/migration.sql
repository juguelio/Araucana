CREATE TABLE "SchoolRunUnit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL REFERENCES "SchoolRun"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "vehicleId" TEXT NOT NULL REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "driverId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SchoolRunUnit_runId_vehicleId_key" ON "SchoolRunUnit"("runId", "vehicleId");
CREATE INDEX "SchoolRunUnit_driverId_idx" ON "SchoolRunUnit"("driverId");
