BEGIN;

ALTER TABLE "BookingNotice"
  ADD COLUMN "feedbackTicketId" TEXT,
  ADD CONSTRAINT "BookingNotice_feedbackTicketId_fkey"
    FOREIGN KEY ("feedbackTicketId") REFERENCES "FeedbackTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  DROP CONSTRAINT "BookingNotice_check",
  ADD CONSTRAINT "BookingNotice_check" CHECK (
    (
      (("reservationId" IS NOT NULL AND "feedbackTicketId" IS NULL)
        OR ("reservationId" IS NULL AND "feedbackTicketId" IS NOT NULL))
      AND "name" IS NULL AND "email" IS NULL AND "message" IS NULL
    )
    OR (
      "reservationId" IS NULL AND "feedbackTicketId" IS NULL
      AND "name" IS NOT NULL AND "email" IS NOT NULL AND "message" IS NOT NULL
    )
  );

CREATE UNIQUE INDEX "BookingNotice_feedbackTicketId_key" ON "BookingNotice"("feedbackTicketId");

COMMIT;
