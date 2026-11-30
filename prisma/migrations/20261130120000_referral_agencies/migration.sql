BEGIN;

CREATE TABLE "ReferralAgency" (
    "name" TEXT PRIMARY KEY,
    "nameKey" TEXT NOT NULL UNIQUE
);

LOCK TABLE "Reservation" IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO "ReferralAgency" ("name", "nameKey")
SELECT min(btrim("referredBy")), lower(btrim("referredBy"))
FROM "Reservation"
WHERE btrim("referredBy") <> ''
GROUP BY lower(btrim("referredBy"));

UPDATE "Reservation" SET "referredBy" = NULL WHERE btrim("referredBy") = '';
UPDATE "Reservation" r SET "referredBy" = a."name"
FROM "ReferralAgency" a
WHERE lower(btrim(r."referredBy")) = a."nameKey" AND r."referredBy" <> a."name";

ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_referredBy_fkey"
FOREIGN KEY ("referredBy") REFERENCES "ReferralAgency" ("name") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
