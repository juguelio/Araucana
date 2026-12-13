CREATE TABLE "SurveyCampaign" (
  "id" TEXT PRIMARY KEY CHECK ("id" = 'post-trip'),
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "percent" SMALLINT NOT NULL CHECK ("percent" BETWEEN 1 AND 99),
  "validDays" SMALLINT NOT NULL CHECK ("validDays" BETWEEN 1 AND 365),
  "updatedAt" TIMESTAMP(3) NOT NULL
);
