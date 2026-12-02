CREATE TABLE "DriverAbsence" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "approved" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "DriverAbsence_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DriverAbsence_valid_dates" CHECK ("fromDate" <= "toDate"),
    CONSTRAINT "DriverAbsence_valid_kind" CHECK ("kind" IN ('VACATION', 'MEDICAL', 'REQUEST'))
);

CREATE INDEX "DriverAbsence_driverId_fromDate_toDate_idx" ON "DriverAbsence"("driverId", "fromDate", "toDate");
ALTER TABLE "DriverAbsence" ADD CONSTRAINT "DriverAbsence_driverId_fkey"
    FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
