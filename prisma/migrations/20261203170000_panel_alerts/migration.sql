CREATE TABLE "PanelAlert" (
  "id" TEXT PRIMARY KEY,
  "vehicleId" TEXT REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "driverId" TEXT REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "message" TEXT NOT NULL,
  "fromDay" DATE NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" TEXT NOT NULL,
  "resolvedAt" TIMESTAMP(3),
  "resolvedById" TEXT,
  CONSTRAINT "PanelAlert_one_resource" CHECK (num_nonnulls("vehicleId", "driverId") = 1)
);
CREATE INDEX "PanelAlert_resolvedAt_fromDay_idx" ON "PanelAlert" ("resolvedAt", "fromDay");
