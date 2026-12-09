CREATE TABLE "AgencyWidgetSession" (
    "tokenHash" TEXT NOT NULL PRIMARY KEY,
    "integrationId" TEXT NOT NULL REFERENCES "AgencyIntegration"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "apiTokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL
);

CREATE INDEX "AgencyWidgetSession_integrationId_expiresAt_idx"
ON "AgencyWidgetSession" ("integrationId", "expiresAt");
