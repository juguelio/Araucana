BEGIN;

CREATE TYPE "EmployeeDayStatus" AS ENUM ('WORK', 'OFF', 'HOLIDAY', 'VACATION', 'LEAVE', 'ABSENT', 'UNSET');

CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "jobTitle" TEXT,
    "userId" TEXT,
    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Employee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Employee_userId_key" ON "Employee"("userId");

CREATE TABLE "EmployeeDay" (
    "employeeId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "EmployeeDayStatus" NOT NULL,
    "note" TEXT,
    CONSTRAINT "EmployeeDay_pkey" PRIMARY KEY ("employeeId", "date"),
    CONSTRAINT "EmployeeDay_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "EmployeeDay_date_idx" ON "EmployeeDay"("date");

CREATE TABLE "EmployeeImportName" (
    "nameKey" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    CONSTRAINT "EmployeeImportName_pkey" PRIMARY KEY ("nameKey"),
    CONSTRAINT "EmployeeImportName_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "EmployeeImportName_employeeId_idx" ON "EmployeeImportName"("employeeId");

INSERT INTO "Employee" ("id", "name", "jobTitle", "userId")
SELECT 'cuenta-' || "id", COALESCE(NULLIF(BTRIM("name"), ''), "email"),
       CASE "role" WHEN 'DRIVER' THEN 'Chofer' WHEN 'SECRETARY' THEN 'Secretaría' END, "id"
FROM "User"
WHERE "role" IN ('DRIVER', 'SECRETARY');

COMMIT;
