CREATE TABLE "BookingNotice" (
  "id" TEXT PRIMARY KEY,
  "reservationId" TEXT UNIQUE REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT,
  "email" TEXT,
  "message" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("reservationId" IS NOT NULL AND "name" IS NULL AND "email" IS NULL AND "message" IS NULL)
      OR ("reservationId" IS NULL AND "name" IS NOT NULL AND "email" IS NOT NULL AND "message" IS NOT NULL))
);
CREATE INDEX "BookingNotice_createdAt_id_idx" ON "BookingNotice"("createdAt", "id");

CREATE TABLE "BookingNoticeRead" (
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "noticeId" TEXT NOT NULL REFERENCES "BookingNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("userId", "noticeId")
);
CREATE INDEX "BookingNoticeRead_noticeId_idx" ON "BookingNoticeRead"("noticeId");
