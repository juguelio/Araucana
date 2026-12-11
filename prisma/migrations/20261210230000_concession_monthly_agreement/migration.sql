CREATE TABLE "ConcessionAgreement" (
    "period" TEXT NOT NULL,
    "routeKey" TEXT NOT NULL,
    "routeName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "ConcessionAgreement_pkey" PRIMARY KEY ("period", "routeKey")
);
