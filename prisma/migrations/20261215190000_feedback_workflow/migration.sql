BEGIN;
ALTER TYPE "FeedbackTicketStatus" ADD VALUE 'VALIDATION';
ALTER TYPE "FeedbackTicketStatus" ADD VALUE 'REOPENED';
ALTER TABLE "FeedbackTicket"
  ADD COLUMN "number" INTEGER,
  ADD COLUMN "developerId" TEXT,
  ADD COLUMN "developerName" TEXT,
  ADD COLUMN "priority" TEXT NOT NULL DEFAULT 'Media',
  ADD COLUMN "category" TEXT NOT NULL DEFAULT 'Mejora',
  ADD COLUMN "module" TEXT NOT NULL DEFAULT 'General',
  ADD COLUMN "stateSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
WITH ranked AS (
  SELECT id, row_number() OVER (ORDER BY "createdAt", id) AS n FROM "FeedbackTicket"
)
UPDATE "FeedbackTicket" t SET "number" = ranked.n, "stateSince" = t."updatedAt",
  "module" = COALESCE(substring(t."sourcePath" from '^/admin/([a-z0-9-]+)'), 'General')
FROM ranked WHERE ranked.id = t.id;
CREATE SEQUENCE "FeedbackTicket_number_seq" OWNED BY "FeedbackTicket"."number";
SELECT setval('"FeedbackTicket_number_seq"', COALESCE(max("number"),0)+1, false) FROM "FeedbackTicket";
ALTER TABLE "FeedbackTicket" ALTER COLUMN "number" SET NOT NULL,
  ALTER COLUMN "number" SET DEFAULT nextval('"FeedbackTicket_number_seq"');
CREATE UNIQUE INDEX "FeedbackTicket_number_key" ON "FeedbackTicket"("number");
CREATE INDEX "FeedbackTicket_developerId_status_idx" ON "FeedbackTicket"("developerId","status");
DROP INDEX "BookingNotice_feedbackTicketId_key";
ALTER TABLE "BookingNotice" ADD COLUMN "recipientId" TEXT, ADD COLUMN "feedbackEvent" TEXT;
CREATE INDEX "BookingNotice_feedbackTicketId_idx" ON "BookingNotice"("feedbackTicketId");
CREATE INDEX "BookingNotice_recipientId_createdAt_idx" ON "BookingNotice"("recipientId","createdAt");
-- También se actualiza el ticket al comentar. Refrescar la bandeja de los
-- participantes, incluido quien deja de ser responsable tras una reasignación.
CREATE FUNCTION avisar_participantes_ticket() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('panel_avisos', 'ticket:' || NEW."authorId");
  IF NEW."developerId" IS NOT NULL THEN
    PERFORM pg_notify('panel_avisos', 'ticket:' || NEW."developerId");
  END IF;
  IF OLD."developerId" IS NOT NULL AND OLD."developerId" IS DISTINCT FROM NEW."developerId" THEN
    PERFORM pg_notify('panel_avisos', 'ticket:' || OLD."developerId");
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER participantes_ticket AFTER UPDATE ON "FeedbackTicket"
FOR EACH ROW EXECUTE FUNCTION avisar_participantes_ticket();
COMMIT;
